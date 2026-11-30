import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildReport } from '../desktop/report.mjs';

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
