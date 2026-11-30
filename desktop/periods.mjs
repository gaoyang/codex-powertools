// Cells are chronological here; the renderer places them on the appropriate axes.
const minute = 60_000;
const counts = () => ({ tokens: 0, responses: 0, input: 0, output: 0, cached: 0 });

export function activityReport(now) {
  const snapshot = now.getTime();
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const boundary = (day, hour = 0) => new Date(now.getFullYear(), now.getMonth(), day, hour).getTime();
  const date = now.getDate();
  const monday = date - (now.getDay() + 6) % 7;
  const monthDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  function period(edges) {
    return { cells: edges.slice(1).map((end, i) => ({ start: edges[i], end, ...counts() })),
      totals: counts(), models: new Map() };
  }
  function tenMinutes(start, end) {
    const edges = [];
    for (let time = start; time < end; time += 10 * minute) edges.push(time);
    return period([...edges, end]);
  }
  const periods = {
    today: tenMinutes(+midnight, boundary(date + 1)),
    rolling: tenMinutes(snapshot - 1440 * minute, snapshot),
    week: period(Array.from({ length: 169 }, (_, i) => boundary(monday + Math.floor(i / 24), i % 24))),
    month: period(Array.from({ length: monthDays * 6 + 1 }, (_, i) => boundary(1 + Math.floor(i / 6), i % 6 * 4)))
  };
  function addRecord({ time, u, model, legacy }) {
    if (time > snapshot) return;
    for (const [id, range] of Object.entries(periods)) {
      const { cells, totals, models } = range;
      if (time < cells[0].start || time > cells.at(-1).end) continue;
      // Half-open bins, with the exact snapshot included in the last rolling bin.
      let lo = 0, hi = cells.length - 1;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (time < cells[mid].end) hi = mid;
        else lo = mid + 1;
      }
      const cell = cells[lo];
      if (time >= cell.end && id !== 'rolling') continue;
      for (const target of [cell, totals]) {
        target.tokens += u.total_tokens;
        target.responses += legacy ? 0 : 1;
        target.input += u.input_tokens;
        target.output += u.output_tokens;
        target.cached += u.cached_input_tokens;
      }
      const name = model || '未知模型';
      models.set(name, (models.get(name) || 0) + u.total_tokens);
    }
  }
  function serialize() {
    return Object.fromEntries(Object.entries(periods).map(([id, range]) =>
      [id, { ...range, models: [...range.models].sort((a, b) => b[1] - a[1]) }]));
  }
  return { addRecord, serialize };
}
