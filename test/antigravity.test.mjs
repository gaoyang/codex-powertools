import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { installAgyMentions } from '../desktop/agy-mentions.mjs';
import { antigravityReference, hasAntigravityClient, readAntigravity } from '../desktop/antigravity.mjs';
import { createPageListener } from '../desktop/cdp.mjs';

test('Antigravity lookup never creates a missing index', async () => {
  const file = path.join(tmpdir(), 'agy-missing-' + process.pid + '.db');
  assert.deepEqual(await readAntigravity(null, file), { error: true });
  await assert.rejects(stat(file), { code: 'ENOENT' });
});

test('Antigravity reads metadata first, then merges only the chosen thread by step', async t => {
  const sqlite = await import('node:sqlite').catch(() => null);
  if (!sqlite) return t.skip('node:sqlite unavailable');
  const dir = await mkdtemp(path.join(tmpdir(), 'agy-index-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'index.db');
  const db = new sqlite.DatabaseSync(file);
  db.exec(`
    CREATE TABLE conversation_summaries(conversation_id, title, workspace_uris, last_modified_time, parent_conversation_id, preview);
    INSERT INTO conversation_summaries VALUES
      ('a', '', '["file:///tmp/a%20b"]', '2026-12-18', '', 'private'),
      ('b', 'Task', '["file:///C:/Users/dev/demo"]', null, '', 'fallback'),
      ('child', 'Nested', '[]', '2026-12-20', 'a', 'hidden');
    CREATE TABLE conversations_fts(conversation_id, chunk_index, title, project, workspace,
      user_body, agent_body, user_step_byte_offsets, agent_step_byte_offsets);
    INSERT INTO conversations_fts VALUES
      ('a', -1, 'Title', 'Demo', '', '', '', null, null),
      ('a', 1, '', '', '', '', 'Done', null, '[[9,0]]'),
      ('a', 0, '', '', '', '开始继续', 'OK', cast('[[0,0],[5,6]]' as blob), '[[2,0]]');
  `);
  try {
    const { items } = await readAntigravity(null, file);
    assert.deepEqual(items.map(i => i.id), ['a', 'b']);
    assert.deepEqual(items[0], { id: 'a', title: 'Title', folder: '/tmp/a b', modified: '2026-12-18', project: 'Demo' });
    assert.deepEqual(items[1], { id: 'b', title: 'Task', folder: 'C:/Users/dev/demo', modified: '', project: 'demo' });
    assert.deepEqual(await readAntigravity('a', file), {
      text: 'user: 开始\nagent: OK\nuser: 继续\nagent: Done', preview: false
    });
    assert.deepEqual(await readAntigravity('child', file), { error: true });
    assert.deepEqual(await readAntigravity("' OR 1=1 --", file), { error: true });
    db.prepare('INSERT INTO conversations_fts VALUES (?,2,?,?,?,?,?,?,?)')
      .run('a', '', '', '', '', 'x'.repeat(10000), null, '[[10,0],[11,2500],[12,5000],[13,7500]]');
    const { text } = await readAntigravity('a', file);
    assert.match(text, /^user: 开始[\s\S]*user: 继续[\s\S]*agent: …x+$/);
    assert.ok(text.length < 6200);
    assert.deepEqual(await antigravityReference('child', dir, file), { error: true });
    const ref = await antigravityReference('a', dir, file);
    assert.equal(path.dirname(ref.path), path.join(dir, 'agy-references'));
    assert.match(path.basename(ref.path), /^[0-9a-f]{64}\.md$/);
    assert.equal(ref.text, undefined);
    assert.match(await readFile(ref.path, 'utf8'), /Title[\s\S]*Workspace: \/tmp\/a b[\s\S]*> user: 继续/);
    if (process.platform !== 'win32') assert.equal((await stat(ref.path)).mode & 0o077, 0);
    assert.deepEqual(await antigravityReference('a', dir, file), ref);
    await writeFile(ref.path, 'edited');
    assert.deepEqual(await antigravityReference('a', dir, file), { error: true });
    assert.equal(await readFile(ref.path, 'utf8'), 'edited');
    const updates = Array.from({ length: 15 }, (_, i) => 'update ' + String(i).padStart(2, '0'));
    db.prepare('INSERT INTO conversations_fts VALUES (?,3,?,?,?,?,?,?,?)')
      .run('a', '', '', '', '提交', updates.join('\n'), '[[29,0]]', JSON.stringify(updates.map((_, i) => [14+i, i*10])));
    const next = await readAntigravity('a', file);
    assert.equal(next.text.split('\n').length, 10);
    assert.match(next.text, /^user: 开始\nuser: 继续\nagent: update 08[\s\S]*agent: update 14\nuser: 提交$/);
    db.exec('DROP TABLE conversations_fts');
    assert.deepEqual(await readAntigravity('b', file), { text: 'fallback', preview: true });
  } finally { db.close(); }
});

test('createPageListener deduplicates per page, relays requests, and closes sockets cleanly', async () => {
  const created = [];
  class FakeSocket {
    static OPEN = 1;
    static CLOSED = 3;
    constructor(url) {
      this.url = url;
      this.readyState = FakeSocket.OPEN;
      this.sent = [];
      this.closed = false;
      created.push(this);
    }
    send(payload) { this.sent.push(JSON.parse(payload)); }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.readyState = FakeSocket.CLOSED;
      this.onclose?.();
    }
  }
  const seen = [];
  const listen = createPageListener(function exchange(reply) { return reply; }, async req => {
    seen.push(req);
    return { token: req.token, ok: true };
  }, FakeSocket);

  listen('ws://127.0.0.1:9222/devtools/page/1');
  listen('ws://127.0.0.1:9222/devtools/page/1');
  assert.equal(created.length, 1);

  const socket = created[0];
  socket.onopen();
  assert.equal(socket.sent.length, 1);
  assert.equal(socket.sent[0].id, 1);

  await socket.onmessage({ data: JSON.stringify({ id: 1, result: { result: { value: { token: 't1', id: null } } } }) });
  assert.deepEqual(seen, [{ token: 't1', id: null }]);
  assert.equal(socket.sent.length, 2);
  assert.match(socket.sent[1].params.expression, /"token":"t1","ok":true/);

  listen.close();
  assert.equal(socket.closed, true);
  listen('ws://127.0.0.1:9222/devtools/page/2');
  assert.equal(created.length, 1);
});

for (const reverse of [true, false]) test(`native ${reverse ? 'Antigravity' : 'Codex'} menu inserts a file, preserves other entries and discards stale responses`, async () => {
  const listeners = new Map();
  const makeNode = () => ({
    children: [], attrs: new Map(),
    setAttribute(k, v) { this.attrs.set(k, v); },
    removeAttribute(k) { this.attrs.delete(k); },
    append(...items) { this.children.push(...items); },
    prepend(item) { item.parentElement = this; item.isConnected = true; this.children.unshift(item); },
    remove() {
      if (this.parentElement) this.parentElement.children.shift();
      this.parentElement = null;
      this.isConnected = false;
    },
    get firstElementChild() { return this.children[0]; },
    replaceChildren() { this.children = []; },
    scrollIntoView() {},
    click() { this.onclick(); }
  });
  const inserted = [];
  const menu = makeNode();
  const native = makeNode();
  menu.append(native);
  menu.querySelectorAll = () => [...menu.firstElementChild.children[1].children, native];
  menu.__reactFiber$test = { alternate: { memoizedProps: {
    query: 'agy-demo',
    onAddContext(entry) {
      assert.equal(entry.type, 'mention');
      entry.insertMention({
        composerController: { insertAtMention: (...args) => inserted.push(args) },
        mentionState: 'native range'
      });
    }
  } } };
  const editor = { closest: () => editor, contains: el => el === editor };
  const prefix = reverse ? '继续 @Codex-demo' : '继续 @agy-demo';
  const node = { nodeType: 3, data: prefix + ' 后面', parentElement: editor };
  const selection = { isCollapsed: true, anchorNode: node, anchorOffset: prefix.length };
  if (reverse) {
    const text = {
      getTextContent: () => node.data,
      select(start, end) {
        return { insertNodes: ([file, space]) => inserted.push([start, end, JSON.parse(file.data), space.text]) };
      }
    };
    editor.__lexicalEditor = {
      _nodes: new Map([
        ['contextScopeItemMention', { klass: class { constructor({ data }) { this.data = data; } } }],
        ['text', { klass: class { constructor(value) { this.text = value; } } }]
      ]),
      getEditorState: () => ({
        _selection: { anchor: { key: 'message', offset: prefix.length } },
        _nodeMap: new Map([['message', text]])
      }),
      update: fn => fn()
    };
  }
  const window = {
    getSelection: () => selection,
    addEventListener(name, fn, opts) {
      listeners.set(name, fn);
      opts.signal.addEventListener('abort', () => listeners.delete(name));
    }
  };
  const document = {
    activeElement: editor, body: {}, createElement: makeNode,
    querySelector(selector) {
      assert.equal(selector, reverse ? '[data-mention-menu][role=listbox] > div:first-child' : '[data-mention-list-scroll-area]');
      return menu;
    }
  };
  const timers = [];
  const install = new Function('window', 'document', 'MutationObserver', 'setTimeout', 'clearTimeout',
    'return (' + installAgyMentions.toString() + ')')(
      window, document, class { observe() {} disconnect() {} }, fn => timers.push(fn), () => {}
    );
  const agy = install({ locale: 'zh-CN' }, reverse);
  const items = [
    { id: 'c1', title: 'Other task', project: null, folder: null, modified: '2026-12-19' },
    { id: 'c2', title: 'Fix mention', project: 'demo-app', folder: '/tmp/demo', modified: null }
  ];
  assert.equal(listeners.size, 0);
  let idle = agy.exchange(null);
  if (!reverse) {
    // Turning off @agy- must not disable the other direction's settings.
    let saved;
    agy.setCodexMentions(false, status => { saved = status; });
    const request = await idle;
    assert.equal(request.codexMentions, false);
    idle = agy.exchange({ token: request.token, codexMentions: { available: true, enabled: false } });
    assert.deepEqual(saved, { available: true, enabled: false });
    assert.equal(listeners.size, 0);
  }
  agy.setEnabled(true);
  if (reverse) {
    const type = value => {
      node.data = value + ' 后面';
      selection.anchorOffset = value.length;
      listeners.get('input')();
    };
    type('继续 @codex');
    assert.equal(timers.length, 0);
    assert.deepEqual(menu.children, [native]);
    listeners.get('keydown')({ key: 'Tab', preventDefault: () => assert.fail('native Tab was intercepted') });
    type('继续 @codex-');
    const req = await idle;
    assert.equal(req.id, null);
    idle = agy.exchange({ token: req.token, items });
    assert.equal(menu.querySelectorAll().length, 3);
    type('继续 @codex');
    assert.deepEqual(menu.children, [native]);
    node.data = prefix + ' 后面';
    selection.anchorOffset = prefix.length;
  }
  for (const stale of [true, false]) {
    listeners.get('input')();
    const req = await idle;
    assert.equal(req.id, null);
    const detail = agy.exchange({ token: req.token, items });
    assert.equal(menu.children.length, 2);
    assert.equal(menu.firstElementChild.attrs.get('data-mention-section-id'), reverse ? 'codex' : 'antigravity');
    assert.equal(menu.querySelectorAll().length, 2);
    assert.equal(menu.querySelectorAll()[0].children[1].textContent, 'demo-app');
    let prevented = false;
    listeners.get('keydown')({ key: 'Tab', preventDefault() { prevented = true; }, stopImmediatePropagation() {} });
    assert.ok(prevented);
    const chosen = await detail;
    assert.equal(chosen.id, 'c2');
    // An already queued list timeout must not cancel the newer file request.
    timers.at(-2)();
    if (stale) {
      agy.setEnabled(false);
      assert.equal(listeners.size, 0);
      agy.setEnabled(true);
    }
    idle = agy.exchange({ token: chosen.token, path: '/private/ref.md', uri: 'file:///private/ref.md' });
    assert.equal(inserted.length, stale ? 0 : 1);
    assert.deepEqual(menu.children, [native]);
  }
  if (reverse) assert.deepEqual(inserted[0], [3, prefix.length, { file: { absoluteUri: 'file:///private/ref.md' } }, ' ']);
  else assert.deepEqual(inserted[0], [{
    label: 'AGY · demo-app · Fix mention', path: '/private/ref.md', fsPath: '/private/ref.md', matchType: 'file'
  }, 'native range']);
  agy.dispose();
  assert.equal(await idle, null);
  assert.equal(listeners.size, 0);
});

test('Antigravity detection requires an installed client, not just leftover local data', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'agy-client-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const options = { platform: 'win32', home, env: {} };
  await mkdir(path.join(home, '.gemini/antigravity'), { recursive: true });
  assert.equal(await hasAntigravityClient(options), false);
  const dir = path.join(home, 'AppData/Local/Programs/Antigravity');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'Antigravity.exe'), '');
  assert.equal(await hasAntigravityClient(options), true);
});
