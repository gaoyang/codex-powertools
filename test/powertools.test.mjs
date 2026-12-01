import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as zlib from 'node:zlib';
import { scan } from '../marketplace/plugins/powertools/history.mjs';
import { render } from '../marketplace/plugins/powertools/dashboard.mjs';

const id = '00000000-0000-4000-8000-000000000001';
const child = '00000000-0000-4000-8000-000000000002';
const timestamp = '2026-11-30T12:00:00Z';
const row = (type, payload) => JSON.stringify({ type, timestamp, payload });
const meta = (id, extra = {}) => row('session_meta', { id, cwd: '/demo', ...extra });
const usage = n => ({ input_tokens: n - 2, cached_input_tokens: 2, output_tokens: 2, total_tokens: n });
const record = (thread_id, response_id, n) => row('token_usage_record', { thread_id, response_id, usage: usage(n) });
const snapshot = n => row('event_msg', { type: 'token_count', info: { total_token_usage: usage(n) },
  rate_limits: { primary: { window_minutes: 300, used_percent: 40 } } });

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'powertools-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const folder of ['sessions', 'archived_sessions']) await mkdir(path.join(dir, folder));
  return dir;
}
async function session(dir, id, rows) {
  const file = path.join(dir, 'sessions', 'rollout-' + id + '.jsonl');
  await writeFile(file, rows.join('\n'));
  return file;
}

test('new responses, archive duplicates, inherited usage and broken lines', async t => {
  const home = await fixture(t);
  const original = await session(home, id, [meta(id), record(id, 'a', 12), snapshot(12), record(id, 'a', 12), '{']);
  await copyFile(original, path.join(home, 'archived_sessions', path.basename(original)));
  await session(home, child, [meta(child, { forked_from_id: id }), record(id, 'a', 12), snapshot(12), record(child, 'b', 5)]);
  const r = await scan({ home });
  assert.equal(r.totals.total_tokens, 17);
  assert.equal(r.sessions.length, 2);
  assert.equal(r.issues.invalidLines, 1);
  assert.equal(r.quota.primary.used, 40);
});

test('legacy cumulative records use deltas across local midnight', async t => {
  const home = await fixture(t);
  const today = new Date(2026, 11, 1, 12);
  const yesterday = new Date(2026, 10, 30, 12);
  await session(home, id, [meta(id), snapshot(10).replace(timestamp, yesterday.toISOString()),
    ...[25, 25, 24].map(n => snapshot(n).replace(timestamp, today.toISOString()))]);
  const r = await scan({ home, days: 1, now: today });
  assert.equal(r.totals.total_tokens, 15);
  assert.deepEqual(r.daily, { '2026-12-01': 15 });
});

test('compressed rollouts count once and corrupt archives do not stop the scan', {
  skip: !zlib.zstdCompressSync
}, async t => {
  const home = await fixture(t);
  const plain = await session(home, id, [meta(id), record(id, 'plain', 12)]);
  const archived = path.join(home, 'archived_sessions', 'rollout-' + child + '.jsonl.zst');
  await Promise.all([
    writeFile(plain + '.zst', zlib.zstdCompressSync([meta(id), record(id, 'plain', 99)].join('\n'))),
    writeFile(archived, zlib.zstdCompressSync([meta(child), snapshot(8)].join('\n'))),
    writeFile(path.join(home, 'archived_sessions', 'rollout-00000000-0000-4000-8000-000000000003.jsonl.zst'), 'corrupt')
  ]);
  const report = await scan({ home, now:new Date('2026-12-01T00:00Z') });
  assert.equal(report.totals.total_tokens, 20);
  assert.equal(report.sessions.find(s => s.id === child).archive, true);
  assert.equal(report.issues.unreadable, 1);
});

test('visible message search, escaped titles and MCP handshake and tools', async t => {
  const home = await fixture(t);
  await writeFile(path.join(home, 'session_index.jsonl'), JSON.stringify({ id, thread_name: '<img onerror=bad>' }));
  await session(home, id, [meta(id), row('event_msg', { type: 'user_message', message: 'Lost Needle' }),
    row('response_item', { type: 'function_call_output', output: 'internal-only' }), record(id, 'a', 9)]);
  assert.equal((await scan({ home, query: 'internal-only' })).sessions.length, 0);
  const html = render(await scan({ home }));
  assert.ok(html.includes('&lt;img onerror=bad&gt;'));
  assert.ok(!html.includes('<img onerror=bad>'));
  const requests = [['initialize', { protocolVersion: '2025-03-26' }], ['tools/list', {}],
    ['tools/call', { name: 'codex_usage' }], ['tools/call', { name: 'codex_search_sessions', arguments: { query: 'needle' } }],
    ['resources/read', { uri: 'ui://powertools/usage.html' }], ['tools/call', { name: 'codex_usage', arguments: { days: -1 } }]];
  const script = fileURLToPath(new URL('../marketplace/plugins/powertools/mcp.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [script], { env: { ...process.env, CODEX_HOME: home }, encoding: 'utf8',
    input: requests.map(([method, params], id) => JSON.stringify({ id, jsonrpc: '2.0', method, params })).join('\n') });
  assert.equal(run.status, 0, run.stderr);
  const replies = run.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(replies[0].result.protocolVersion, '2025-03-26');
  assert.equal(replies[1].result.tools.length, 2);
  assert.equal(replies[2].result.structuredContent.totals.total_tokens, 9);
  assert.ok(!JSON.stringify(replies[2]).includes('onerror'));
  assert.equal(JSON.parse(replies[3].result.content[0].text).sessions[0].id, id);
  assert.match(replies[4].result.contents[0].text, /ui\/initialize/);
  assert.equal(replies[5].error.code, -32602);
});

test('watch cache follows edits, index renames and file removal between snapshots', async t => {
  const home = await fixture(t);
  const cache = new Map();
  const file = await session(home,id,[meta(id),record(id,'a',12)]);
  const read = () => scan({ home, cache });
  assert.equal((await read()).totals.total_tokens,12);
  const original = cache.get(file);
  await writeFile(path.join(home,'session_index.jsonl'),JSON.stringify({ id, thread_name:'Renamed' }));
  assert.equal((await read()).sessions[0].title,'Renamed');
  assert.equal(cache.get(file),original);
  await session(home,id,[meta(id),record(id,'b',99)]);
  assert.equal((await read()).totals.total_tokens,99);
  await rm(file);
  assert.equal((await read()).sessions.length,0);
  assert.equal(cache.size,0);
});
