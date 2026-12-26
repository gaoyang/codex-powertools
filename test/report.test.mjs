import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildReport } from '../desktop/report.mjs';
import { customPeriod } from '../desktop/custom-period.mjs';

test('request rows, model-specific cache drops and independent quota windows', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-report-'));
  t.after(() => rm(home, { recursive:true, force:true }));
  await mkdir(path.join(home, 'sessions'));
  const id = '00000000-0000-4000-8000-000000000001';
  const now = new Date('2026-12-01T02:30Z');
  const row = (type, payload, offset = 0) => JSON.stringify({ type, payload, timestamp: new Date(+now + offset) });
  const usage = (rid, cached, offset) => row('token_usage_record', { thread_id:id, response_id:rid, model:'codex',
    usage:{ total_tokens:10500, input_tokens:10000, cached_input_tokens:cached, output_tokens:500 } }, offset);
  const limit = (limit_id, used_percent, offset) => row('event_msg', { type:'token_count',
    rate_limits:{ limit_id, primary:{ used_percent, window_minutes:300 } } }, offset);
  await writeFile(path.join(home, 'sessions', 'rollout-' + id + '.jsonl'), [
    row('session_meta', { id, cwd:'/private/project' }), usage('first', 9000, -120000),
    usage('second', 100, -60000), usage('second', 100, 0), usage('future', 0, 1000),
    limit('codex', 50, -1000), limit('codex', 80, -5000), limit('extra', 0, 0)
  ].join('\n'));
  const r = await buildReport({ home, now });
  assert.deepEqual(r.requests.map(row => [row.id, !!row.cacheDrop]), [['second',true],['first',false]]);
  assert.equal(r.periods.today.totals.responses, 2);
  assert.equal(r.threads[id].project, 'project');
  assert.deepEqual(r.limits.map(s => [s.limitId, s.primary.used]), [['extra',0],['codex',50]]);
});

test('combined desktop reports include separate Codex homes without recounting copies', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codex-report-'));
  t.after(() => rm(root, { recursive:true, force:true }));
  const now = new Date('2026-12-01T02:30Z');
  const online = path.join(root, 'online');
  const offline = path.join(root, 'offline');
  const row = (type, payload) => JSON.stringify({ type, payload, timestamp:now });
  async function session(home, suffix, response, tokens, folder = 'sessions') {
    const id = '00000000-0000-4000-8000-' + suffix.padStart(12, '0');
    await mkdir(path.join(home, folder), { recursive:true });
    await writeFile(path.join(home, folder, 'rollout-' + id + '.jsonl'), [
      row('session_meta', { id, cwd:home }),
      row('token_usage_record', { thread_id:id, response_id:response, usage:{ total_tokens:tokens } })
    ].join('\n'));
  }
  await Promise.all([
    session(online, '1', 'online', 25),
    session(offline, '1', 'online', 25, 'archived_sessions'),
    session(offline, '2', 'offline', 10)
  ]);
  const report = await buildReport({ homes:[online, offline, online], now });
  assert.equal(report.periods.today.totals.tokens, 35);
  assert.deepEqual(report.requests.map(row => row.id), ['online', 'offline']);
  assert.equal((await buildReport({ home:offline, now })).threads[report.requests[0].thread].project, 'offline');
});

test('custom dates include both local days and can reach beyond recent request history', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-report-'));
  t.after(() => rm(home, { recursive:true, force:true }));
  await mkdir(path.join(home, 'archived_sessions'));
  const id = '00000000-0000-4000-8000-000000000001';
  const row = (type, payload, timestamp) => JSON.stringify({ type, payload, timestamp });
  const dates = [
    new Date(2026, 0, 9, 23, 59, 59),
    new Date(2026, 0, 10),
    new Date(2026, 0, 11, 23, 59, 59),
    new Date(2026, 0, 12)
  ];
  await writeFile(path.join(home, 'archived_sessions', 'rollout-' + id + '.jsonl'), [
    row('session_meta', { id, cwd:'/demo/project' }, dates[0]),
    ...dates.map((time, i) => row('token_usage_record', {
      thread_id:id, response_id:String(i), model:'sample', usage:{ total_tokens:10 }
    }, time)),
    row('token_usage_record', {
      thread_id:id, response_id:'mixed', model:'other', usage:{ total_tokens:7 }
    }, dates[2])
  ].join('\n'));
  const report = await buildReport({ home, now:new Date(2026, 3, 1) });
  const selected = customPeriod(report.days, '2026-01-10', '2026-01-11');
  assert.equal(report.requests.length, 0);
  assert.deepEqual(report.activityEvents, [
    [+dates[0],10], [+dates[1],10], [+dates[2],10], [+dates[2],7], [+dates[3],10]
  ]);
  assert.deepEqual(selected.cells.map(cell => cell.tokens), [10, 17]);
  assert.equal(selected.totals.responses, 3);
  assert.deepEqual(selected.models, [['sample', 20], ['other', 7]]);
  assert.deepEqual(selected.projects, [['project', { ...selected.totals, modelTokens:selected.models }]]);
  const year = customPeriod(report.days, '2025-04-01', '2026-03-31');
  assert.ok(year.cells.length <= 84);
  assert.equal(year.totals.tokens, 47);
});

test('request speeds survive cache reuse, deduplicate usage and include requests from active turns', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-turn-'));
  t.after(() => rm(home, { recursive:true, force:true }));
  await mkdir(path.join(home, 'sessions'));
  const id = '00000000-0000-4000-8000-000000000001';
  const now = new Date('2026-12-01T02:30Z');
  const row = (type, payload, age) => JSON.stringify({ type, payload, timestamp: new Date(+now - age) });
  const usage = (turn_id, response_id, age) => row('token_usage_record', { thread_id:id, turn_id, response_id,
    usage:{ total_tokens:100, input_tokens:40, cached_input_tokens:30, output_tokens:60 } }, age);
  await writeFile(path.join(home, 'sessions', 'rollout-' + id + '.jsonl'), [
    row('session_meta', { id }, 10000),
    row('event_msg', { type:'task_started', turn_id:'a' }, 9000),
    usage('a', 'first', 8000), usage('a', 'first', 7000), usage('a', 'last', 5000),
    row('event_msg', { type:'task_complete', turn_id:'a', duration_ms:4000, time_to_first_token_ms:250 }, 5000),
    usage('b', 'partial', 3000),
    row('event_msg', { type:'task_complete', turn_id:'b', duration_ms:0 }, 2500),
    row('event_msg', { type:'task_started', turn_id:'c' }, 2000),
    usage('c', 'running', 1000)
  ].join('\n'));
  const cache = new Map();
  for (let i = 0; i < 2; ++i) {
    const { requests, latestTurns, turnStats } = await buildReport({ home, now, cache });
    assert.deepEqual(turnStats[id], {
      turns:3, active:true, totalMs:5000, modelMs:5000, toolMs:null, requests:4, tokens:400, cache:0.75, average:36, peak:60,
      lastTurn:{ duration:0, first:null },
      recent:[
        { number:1, time:+now-8000, first:250, streamed:false, speed:60, cache:0.75, output:60, duration:1000 },
        { number:2, time:+now-5000, first:null, streamed:false, speed:20, cache:0.75, output:60, duration:3000 },
        { number:4, time:+now-1000, first:null, streamed:false, speed:60, cache:0.75, output:60, duration:1000 }
      ]
    });
    assert.equal(requests.length, 4);
    assert.equal(requests[0].turn, undefined);
    assert.deepEqual(requests.map(r => r.speed), [60, undefined, 20, 60]);
    assert.equal(requests[1].turn.first, null);
    assert.deepEqual(requests[2].turn, { started:+now-9000, completed:+now-5000, first:250, duration:4000 });
    assert.deepEqual(requests[3].turn, requests[2].turn);
    assert.deepEqual(latestTurns[id], { started:+now-2000, speed:60 });
  }
});

test('archived legacy turns keep their trend beyond the request window', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-archived-timing-'));
  t.after(() => rm(home, { recursive:true, force:true }));
  const folder = path.join(home, 'archived_sessions');
  await mkdir(folder);
  const id = '00000000-0000-4000-8000-000000000002';
  const start = Date.parse('2026-02-01T00:00Z');
  const row = (age, payload, type = 'event_msg') =>
    JSON.stringify({ type, timestamp:new Date(start + age), payload });
  const usage = amount => ({ type:'token_count', info:{ total_token_usage:{
    total_tokens:amount * 2, output_tokens:amount, input_tokens:amount, cached_input_tokens:amount / 2
  } } });
  await writeFile(path.join(folder, 'rollout-' + id + '.jsonl'), [
    row(0, { id }, 'session_meta'),
    row(0, { type:'task_started', turn_id:'a' }),
    row(1000, usage(60)), row(1500, usage(60)),
    row(2000, { type:'task_complete', turn_id:'a' }),
    row(3000, { type:'task_started', turn_id:'b' }),
    row(4000, usage(110)),
    row(5000, { type:'task_complete', turn_id:'b', duration_ms:1000 }),
    row(6000, { type:'task_started', turn_id:'c' }),
    row(7000, { type:'turn_aborted', turn_id:'c' })
  ].join('\n'));
  const report = await buildReport({ home, now:new Date('2026-12-01T00:00Z') });
  assert.deepEqual(report.requests, []);
  const stats = report.turnStats[id];
  assert.equal(stats.tokens, 220);
  assert.equal(stats.requests, 2);
  assert.deepEqual(stats.recent.map(p => [p.speed, p.cache]), [[60, .5], [50, .5]]);
  assert.equal(stats.turns, 2);
  assert.equal(stats.totalMs, 3000);
  assert.equal(stats.average, 55);
});

test('request trend excludes tool waits, falls back on buffered bursts and filters isolated peaks', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-speed-'));
  t.after(() => rm(home, { recursive:true, force:true }));
  await mkdir(path.join(home, 'sessions'));
  const id = '00000000-0000-4000-8000-000000000003';
  const start = Date.parse('2026-02-01T00:00Z');
  const rows = [];
  function add(offset, type, payload) {
    rows.push(JSON.stringify({ type, timestamp:new Date(start + offset), payload }));
  }
  function usage(offset, output) {
    add(offset, 'token_usage_record', { thread_id:id, turn_id:'a', response_id:String(offset),
      usage:{ output_tokens:output, total_tokens:output } });
  }
  add(0, 'session_meta', { id });
  add(0, 'event_msg', { type:'task_started', turn_id:'a' });
  add(4500, 'event_msg', { type:'item_completed', turn_id:'a', item:{ type:'AgentMessage' }, started_at_ms:start+3000 });
  usage(5000, 100);
  add(35000, 'response_item', { type:'custom_tool_call_output' });
  usage(36000, 50);
  add(55900, 'event_msg', { type:'item_completed', turn_id:'a', item:{ type:'AgentMessage' }, started_at_ms:start+55000 });
  usage(56000, 1000);
  for (let i = 1; i <= 13; i++) usage(56000 + 1000*i, 50);
  usage(70000, 2000);
  add(70010, 'event_msg', { type:'task_complete', turn_id:'a', duration_ms:70010, time_to_first_token_ms:3000 });
  await writeFile(path.join(home, 'sessions', 'rollout-' + id + '.jsonl'), rows.join('\n'));
  const report = await buildReport({ home, now:new Date(start+80000) });
  const stats = report.turnStats[id];
  assert.deepEqual(report.requests.slice(-3).map(r => r.speed), [50,50,50]);
  assert.equal(stats.average, 50);
  assert.equal(stats.peak, 50);
  assert.equal(stats.recent.length, 14);
  assert.equal(stats.recent.at(-1).number, 16);
  assert.equal(report.latestTurns[id].speed, 50);
  assert.equal(report.latestTurns[id].duration, 70010);
  assert.equal(report.latestTurns[id].first, 3000);
});

test('session speed prefers sustained streams while the chart tracks individual requests and overlapping tools', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-session-rate-'));
  t.after(() => rm(home, { recursive:true, force:true }));
  await mkdir(path.join(home, 'sessions'));
  const id = '00000000-0000-4000-8000-000000000004';
  const start = Date.parse('2026-12-01T02:00Z');
  const row = (ms, type, payload) => JSON.stringify({ timestamp:new Date(start + ms), type, payload });
  const usage = (ms, output) => row(ms, 'token_usage_record', {
    thread_id:id, turn_id:'a', response_id:String(ms), usage:{ output_tokens:output, total_tokens:output }
  });
  const stream = (ms, from) => row(ms, 'event_msg', {
    type:'item_completed', turn_id:'a', item:{ type:'AgentMessage' }, started_at_ms:start + from
  });
  await writeFile(path.join(home, 'sessions', 'rollout-' + id + '.jsonl'), [
    row(0, 'session_meta', { id }),
    row(0, 'event_msg', { type:'task_started', turn_id:'a' }),
    usage(1000, 30),
    row(1000, 'response_item', { type:'function_call', call_id:'x' }),
    row(1200, 'response_item', { type:'custom_tool_call', call_id:'y' }),
    row(3000, 'response_item', { type:'custom_tool_call_output', call_id:'y' }),
    row(4000, 'response_item', { type:'function_call_output', call_id:'x' }),
    stream(8900, 5000), usage(9000, 320),
    stream(10900, 10000), usage(11000, 120),
    row(11000, 'event_msg', { type:'task_complete', turn_id:'a', time_to_first_token_ms:200 })
  ].join('\n'));
  const report = await buildReport({ home, now:new Date(start + 12000) });
  const stats = report.turnStats[id];
  assert.equal(stats.turns, 1);
  assert.equal(stats.requests, 3);
  assert.equal(stats.totalMs, 11000);
  assert.equal(stats.toolMs, 3000);
  assert.equal(stats.modelMs, 8000);
  assert.equal(stats.average, 80);
  assert.equal(stats.peak, 80);
  assert.equal(report.latestTurns[id].speed, 120);
  assert.deepEqual(stats.recent.map(p => [p.speed, p.streamed, p.first, p.time - start]), [
    [30, false, 200, 1000], [80, true, 1000, 9000], [120, true, 1000, 11000]
  ]);
});
