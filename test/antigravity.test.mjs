import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { installAgyMentions } from '../desktop/agy-mentions.mjs';
import { readAntigravity } from '../desktop/antigravity.mjs';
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
    assert.ok(text.includes('user: 继续'));
    assert.ok(text.length < 6200);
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

test('installAgyMentions is self-contained, filters threads, inserts only over @agy-, and cleans up', async () => {
  const listeners = new Map();
  const dispatched = [];
  const selection = {
    isCollapsed: true,
    anchorNode: null,
    anchorOffset: 0,
    setBaseAndExtent(node, start, _endNode, end) {
      this.range = { node, start, end };
    }
  };
  const makeNode = (tag = 'div') => {
    const node = {
      tag,
      attrs: new Map(),
      children: [],
      style: {},
      isConnected: false,
      offsetWidth: 400,
      offsetHeight: 160,
      textContent: '',
      setAttribute(k, v) { this.attrs.set(k, v); },
      getAttribute(k) { return this.attrs.get(k); },
      replaceChildren(...items) { this.children = items; },
      append(...items) { for (const item of items) { item.isConnected = true; this.children.push(item); } },
      remove() { this.isConnected = false; },
      showPopover() { this.popoverOpen = true; },
      scrollIntoView() {},
      attachShadow() {
        const list = makeNode('main');
        const note = makeNode('footer');
        const counter = makeNode('small');
        return {
          set innerHTML(_) {},
          querySelector(sel) {
            if (sel === 'main') return list;
            if (sel === 'footer') return note;
            if (sel === 'small') return counter;
            return null;
          }
        };
      }
    };
    return node;
  };
  const editor = {
    closest: sel => sel.includes('contenteditable') || sel.includes('composer') ? editor : null,
    contains: el => el === editor,
    getBoundingClientRect: () => ({ left: 40, top: 400, bottom: 440 }),
    dispatchEvent(event) { dispatched.push(event); return false; }
  };
  const textNode = { nodeType: 3, data: '继续 @agy-demo 后面', parentElement: editor };
  selection.anchorNode = textNode;
  selection.anchorOffset = '继续 @agy-demo'.length;

  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    innerWidth: globalThis.innerWidth,
    innerHeight: globalThis.innerHeight,
    DataTransfer: globalThis.DataTransfer,
    ClipboardEvent: globalThis.ClipboardEvent
  };
  try {
    globalThis.innerWidth = 1000;
    globalThis.innerHeight = 800;
    globalThis.DataTransfer = class {
      constructor() { this.map = new Map(); }
      setData(k, v) { this.map.set(k, v); }
      getData(k) { return this.map.get(k); }
    };
    globalThis.ClipboardEvent = class {
      constructor(type, init) { this.type = type; this.clipboardData = init.clipboardData; }
    };
    globalThis.document = {
      activeElement: editor,
      body: makeNode('body'),
      createElement: tag => makeNode(tag),
      dispatchEvent(ev) { dispatched.push(ev); }
    };
    globalThis.window = {
      getSelection: () => selection,
      addEventListener(name, fn, opts) {
        listeners.set(name, fn);
        opts?.signal?.addEventListener('abort', () => listeners.delete(name));
      }
    };

    const install = new Function('return (' + installAgyMentions.toString() + ')')();
    const agy = install({ locale: 'zh-CN' });

    const firstReqPromise = agy.exchange(null);
    listeners.get('input')();
    const listReq = await firstReqPromise;
    assert.equal(listReq.id, null);

    const secondReqPromise = agy.exchange({
      token: listReq.token,
      items: [
        { id: 'c1', title: 'Other task', project: 'misc', folder: '/tmp/misc', modified: '2026-12-19' },
        { id: 'c2', title: 'Fix mention', project: 'demo-app', folder: '/tmp/demo', modified: '2026-12-20' }
      ]
    });

    let prevented = false;
    listeners.get('keydown')({
      key: 'Tab',
      isComposing: false,
      preventDefault() { prevented = true; },
      stopImmediatePropagation() {}
    });
    assert.equal(prevented, true);

    const detailReq = await secondReqPromise;
    assert.equal(detailReq.id, 'c2');

    const idlePromise = agy.exchange({ token: detailReq.token, text: 'user: hi\nagent: hello', preview: false });
    assert.deepEqual(selection.range, { node: textNode, start: 3, end: 12 });
    const paste = dispatched.find(ev => ev.type === 'paste');
    assert.ok(paste);
    assert.match(paste.clipboardData.getData('text/plain'), /demo-app · Fix mention · \/tmp\/demo/);
    assert.match(paste.clipboardData.getData('text/plain'), /user: hi\nagent: hello/);

    agy.dispose();
    assert.equal(await idlePromise, null);
    assert.equal(listeners.size, 0);
  } finally {
    Object.assign(globalThis, prev);
  }
});
