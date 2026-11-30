import test from 'node:test';
import assert from 'node:assert/strict';
import { activityReport } from '../desktop/periods.mjs';

test('rolling interval respects the exact cutoff and snapshot; full calendar periods include empty future cells', () => {
  const now = new Date(2024, 1, 29, 13, 27, 12, 345);
  const start = +now - 86400000;
  const report = activityReport(now);
  for (const time of [start - 1, start, start + 600000, +now, +now + 1]) {
    report.addRecord({ time, model: 'sample', u: { total_tokens: 3, input_tokens: 2, output_tokens: 1, cached_input_tokens: 1 } });
  }
  const p = report.serialize();
  assert.deepEqual(Object.values(p).map(r => r.cells.length), [144, 144, 168, 174]);
  assert.equal(p.rolling.cells[0].start, start);
  assert.equal(p.rolling.cells[0].tokens, 3);
  assert.equal(p.rolling.cells[1].tokens, 3);
  assert.equal(p.rolling.cells.at(-1).tokens, 3);
  assert.equal(p.rolling.totals.tokens, 9);
  assert.equal(p.today.totals.tokens, 3);
  assert.equal(p.week.totals.tokens, 12);
  assert.equal(p.month.totals.tokens, 12);
  assert.equal(p.month.cells.at(-1).end, +new Date(2024, 2, 1));
  assert.equal(p.week.cells[0].start, +new Date(2024, 1, 26));
  for (const range of Object.values(p)) {
    assert.equal(range.totals.tokens, range.cells.reduce((sum, c) => sum + c.tokens, 0));
    assert.equal(range.totals.tokens, range.models[0][1]);
    assert.ok(range.cells.filter(c => c.start > +now).every(c => !c.tokens));
  }
});
