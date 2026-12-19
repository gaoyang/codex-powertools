import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { antigravityTargets, createAntigravityBridge } from '../desktop/antigravity-cdp.mjs';
import { codexReference } from '../desktop/codex-references.mjs';

async function temp(t) {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-ref-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

test('Antigravity discovery requires a matching browser, local page and local debugger URL', async t => {
  const file = path.join(await temp(t), 'DevToolsActivePort');
  const host = '127.0.0.1:61234';
  const browser = '/devtools/browser/1234-5678';
  const version = { 'User-Agent': 'Antigravity/2.42.0 Electron/44', webSocketDebuggerUrl: 'ws://' + host + browser };
  const page = { id: 'ABC', type: 'page', url: 'http://127.0.0.1:62000/c/demo',
    webSocketDebuggerUrl: 'ws://' + host + '/devtools/page/ABC' };
  const pages = [page, { ...page, url: 'https://example.org/' }, { ...page, type: 'worker' },
    { ...page, url: 'data:text/html,test' }, { ...page, webSocketDebuggerUrl: 'ws://example.org/devtools/page/ABC' }];
  const fetchImpl = async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.ok(url.startsWith('http://' + host + '/json/'));
    return { ok: true, json: () => url.endsWith('version') ? version : pages };
  };
  await writeFile(file, '61234\r\n' + browser);
  assert.deepEqual(await antigravityTargets(file, fetchImpl), [page]);
  version['User-Agent'] = 'Chrome/152';
  assert.deepEqual(await antigravityTargets(file, fetchImpl), []);
  version['User-Agent'] = 'Antigravity/2';
  version.webSocketDebuggerUrl += '-old';
  assert.deepEqual(await antigravityTargets(file, fetchImpl), []);
  await writeFile(file, '65536\n' + browser);
  assert.deepEqual(await antigravityTargets(file, () => assert.fail()), []);
});

test('Codex references expose metadata on demand, filter private events and reject unrelated rollouts', async t => {
  const sqlite = await import('node:sqlite').catch(() => null);
  if (!sqlite) return t.skip('node:sqlite unavailable');
  const home = await temp(t);
  const id = '12345678-1234-1234-1234-123456789abc';
  const child = id.replace('abc', 'def');
  const file = path.join(home, 'sessions', 'rollout-test-' + id + '.jsonl');
  await mkdir(path.dirname(file));
  const db = new sqlite.DatabaseSync(path.join(home, 'state_5.sqlite'));
  t.after(() => db.close());
  db.exec('CREATE TABLE threads(id, name, title, cwd, updated_at, archived, source, rollout_path)');
  const add = db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, 10, ?, ?, ?)');
  add.run(id, 'Demo / 任务', 'Original', '/tmp/demo', 0, 'vscode', file);
  add.run(child, 'private', '', '', 0, '{"subagent":{}}', file);
  add.run(id.replace('abc', '000'), 'archived', '', '', 1, 'cli', file);
  const { items } = await codexReference(null, home);
  assert.deepEqual(items, [{ id, title: 'Demo / 任务', project: 'demo', folder: '/tmp/demo', modified: '1970-01-01 00:00:10' }]);
  await assert.rejects(stat(path.join(home, 'codex-references')), { code: 'ENOENT' });
  for (const invalid of [child, '../../secret', 'garbage', id.replace('abc', '000')]) {
    assert.deepEqual(await codexReference(invalid, home), { error: true });
  }
  const meta = { type: 'session_meta', payload: { id } };
  const msg = (role, text) => ({ type: 'response_item', payload: { type: 'message', role,
    content: [{ type: role === 'assistant' ? 'output_text' : 'input_text', text }] } });
  const save = rows => writeFile(file, rows.map(row => JSON.stringify(row)).join('\n'));
  await save([meta, msg('developer', 'private'), msg('user', '# AGENTS.md instructions for private'),
    msg('user', '<environment_context>private'), msg('user', 'start'), msg('assistant', 'done'),
    { type: 'response_item', payload: { type: 'function_call_output', output: 'private' } }]);
  const ref = await codexReference(id, home);
  const target = fileURLToPath(ref.uri);
  assert.equal(path.basename(target), 'Codex-Demo-任务.md');
  const text = await readFile(target, 'utf8');
  assert.match(text, /> user: start\n> agent: done/);
  assert.doesNotMatch(text, /private/);
  await save([meta, msg('user', 'start'), { type: 'event_msg', payload: { type: 'user_message', message: 'start' } },
    { type: 'event_msg', payload: { type: 'agent_message', message: 'finish' } }]);
  const next = await codexReference(id, home);
  assert.notEqual(next.uri, ref.uri);
  assert.equal((await readFile(new URL(next.uri), 'utf8')).match(/user: start/g).length, 1);
  await save([{ type: 'session_meta', payload: { id: child } }, msg('user', 'wrong')]);
  assert.deepEqual(await codexReference(id, home), { error: true });
  const outside = path.join(home, path.basename(file));
  await writeFile(outside, JSON.stringify(meta) + '\n' + JSON.stringify(msg('user', 'private')));
  db.prepare('UPDATE threads SET rollout_path=?').run(outside);
  assert.deepEqual(await codexReference(id, home), { error: true });
});

test('reverse mentions require live CDP and remember manual choices without Codex running', async t => {
  const home = await temp(t);
  let connected = false, time = 0, mounts = 0, removals = 0;
  const deps = {
    now: () => time += 5000,
    discover: async () => {
      if (!connected) throw Error('port closed');
      return [{ webSocketDebuggerUrl: 'ws://example' }];
    },
    evaluate: async (url, expression) => {
      assert.equal(url, 'ws://example');
      if (expression.endsWith('?.dispose()')) removals++;
      return true;
    },
    createListener: () => Object.assign(() => { mounts++; }, { close() {} })
  };
  let bridge = createAntigravityBridge(home, deps);
  await bridge.tick();
  assert.deepEqual(bridge.snapshot(), { available: false, enabled: false });
  await bridge.setEnabled(true);
  assert.equal(mounts, 0);
  connected = true;
  await bridge.tick();
  assert.deepEqual(bridge.snapshot(), { available: true, enabled: true });
  assert.equal(mounts, 1);
  assert.deepEqual(await bridge.setEnabled(false), { available: true, enabled: false });
  assert.equal(removals, 1);
  bridge.close();
  bridge = createAntigravityBridge(home, deps);
  await bridge.tick();
  assert.deepEqual(bridge.snapshot(), { available: true, enabled: false });
  assert.equal(mounts, 1);
  await bridge.setEnabled(true);
  assert.equal(mounts, 2);
  connected = false;
  await bridge.tick();
  assert.deepEqual(bridge.snapshot(), { available: false, enabled: false });
  connected = true;
  await bridge.tick();
  assert.deepEqual(bridge.snapshot(), { available: true, enabled: true });
  bridge.close();
});
