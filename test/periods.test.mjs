import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { activityReport } from '../desktop/periods.mjs';
import { customPeriod, presetDateRange } from '../desktop/custom-period.mjs';

test('rolling interval respects the exact cutoff and snapshot; today includes empty future cells', () => {
  const now = new Date(2024, 1, 29, 13, 27, 12, 345);
  const start = +now - 86400000;
  const report = activityReport(now);
  for (const time of [start - 1, start, start + 600000, +now, +now + 1]) {
    report.addRecord({ time, model: 'sample', u: { total_tokens: 3, input_tokens: 2, output_tokens: 1, cached_input_tokens: 1 } });
  }
  const p = report.serialize();
  assert.deepEqual(Object.keys(p), ['today', 'rolling']);
  assert.deepEqual(Object.values(p).map(r => r.cells.length), [144, 144]);
  assert.equal(p.rolling.cells[0].start, start);
  assert.equal(p.rolling.cells[0].tokens, 3);
  assert.equal(p.rolling.cells[1].tokens, 3);
  assert.equal(p.rolling.cells.at(-1).tokens, 3);
  assert.equal(p.rolling.totals.tokens, 9);
  assert.equal(p.today.totals.tokens, 3);
  for (const range of Object.values(p)) {
    assert.equal(range.totals.tokens, range.cells.reduce((sum, c) => sum + c.tokens, 0));
    assert.equal(range.totals.tokens, range.models[0][1]);
    assert.ok(range.cells.filter(c => c.start > +now).every(c => !c.tokens));
  }
});

test('weekly quota uses the sampled reset hour and includes model and project totals', () => {
  const now = new Date('2026-12-01T10:31:00Z');
  const reset = +now + 86400000;
  const report = activityReport(now,reset);
  for (const time of [reset-7*86400000-1,reset-7*86400000,+now]) {
    report.addRecord({ time, model:'test', u:{ total_tokens:12,input_tokens:10,cached_input_tokens:4,output_tokens:2 } },'demo');
  }
  const p = report.serialize().quotaWeek;
  assert.equal(p.cells.at(-1).end,reset);
  assert.equal(p.totals.tokens,24);
  assert.deepEqual(p.projects,[['demo',{ ...p.totals, modelTokens:[['test',24]] }]]);
  assert.deepEqual(p.modelStats,[['test',p.totals]]);
  assert.equal(activityReport(now,+now-1).serialize().quotaWeek,undefined);
});

test('presetDateRange is self-contained and resolves last7, last30, last6m, last1y, and all', async () => {
  const resolve = new Function('return (' + presetDateRange.toString() + ')')();
  const now = new Date(2026, 11, 21, 11, 7, 32);
  const days = [
    { start: +new Date(2026, 2, 10), totals: { tokens: 10, responses: 1, input: 8, output: 2, cached: 0 }, modelStats: [], projects: [] },
    { start: +new Date(2025, 4, 1), totals: { tokens: 20, responses: 2, input: 16, output: 4, cached: 0 }, modelStats: [], projects: [] }
  ];

  assert.deepEqual(resolve('last7', now, days), ['2026-12-15', '2026-12-21']);
  assert.deepEqual(resolve('last30', now, days), ['2026-11-22', '2026-12-21']);
  assert.deepEqual(resolve('last6m', now, days), ['2026-06-22', '2026-12-21']);
  assert.deepEqual(resolve('last1y', now, days), ['2025-12-22', '2026-12-21']);
  assert.deepEqual(resolve('all', now, days), ['2025-05-01', '2026-12-21']);
  assert.deepEqual(resolve('all', now, []), ['2026-12-21', '2026-12-21']);
  assert.equal(resolve('today', now, days), null);
  assert.equal(resolve('rolling', now, days), null);
  assert.equal(resolve('quotaWeek', now, days), null);
  assert.equal(resolve('custom', now, days), null);
  assert.equal(resolve('week', now, days), null);

  // Month-end and leap-day clamping should stay on exact calendar boundaries.
  assert.deepEqual(resolve('last6m', new Date(2026, 7, 31, 9, 0), []), ['2026-03-01', '2026-08-31']);
  assert.deepEqual(resolve('last6m', new Date(2026, 11, 31, 9, 0), []), ['2026-07-01', '2026-12-31']);
  assert.deepEqual(resolve('last1y', new Date(2024, 1, 29, 9, 0), []), ['2023-03-01', '2024-02-29']);

  const allRange = customPeriod(days, ...resolve('all', now, days));
  assert.equal(allRange.totals.tokens, 30);

  const html = await readFile(new URL('../desktop/overview.html', import.meta.url), 'utf8');
  const select = html.match(/<select id="period"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? '';
  const options = [...select.matchAll(/<option value="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(options, ['quotaWeek', 'today', 'rolling', 'last7', 'last30', 'last6m', 'last1y', 'all', 'custom']);
  assert.match(select, /<option value="last30" selected\b/);
});
