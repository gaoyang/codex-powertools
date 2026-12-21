// Bundled into the renderer, so preset and custom dates can use historical totals without a new scan.
export function presetDateRange(period, generatedAt, dailyUsage = []) {
  const localDate = d => [
    String(d.getFullYear()).padStart(4, '0'),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0')
  ].join('-');
  const endDay = new Date(generatedAt);
  const end = localDate(endDay);
  if (period === 'last7' || period === 'last30') {
    const startDay = new Date(endDay);
    startDay.setDate(startDay.getDate() - (period === 'last7' ? 6 : 29));
    return [localDate(startDay), end];
  }
  if (period === 'last6m' || period === 'last1y') {
    const months = period === 'last6m' ? 6 : 12;
    const totalMonths = endDay.getFullYear() * 12 + endDay.getMonth() - months;
    const year = Math.floor(totalMonths / 12);
    const month = ((totalMonths % 12) + 12) % 12;
    const lastDay = new Date(year, month + 1, 0).getDate();
    const startDay = new Date(year, month, Math.min(endDay.getDate(), lastDay));
    startDay.setDate(startDay.getDate() + 1);
    return [localDate(startDay), end];
  }
  if (period === 'all') {
    let earliest = Infinity;
    for (const day of dailyUsage) {
      if (Number.isFinite(day?.start) && day.start < earliest) earliest = day.start;
    }
    const start = Number.isFinite(earliest) ? localDate(new Date(earliest)) : end;
    return [start <= end ? start : end, end];
  }
  return null;
}

export function customPeriod(dailyUsage, from, to) {
  const start = new Date(from + 'T00:00:00');
  const count = (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000 + 1;
  const stepDays = Math.ceil(count / 84);
  const blank = () => ({ tokens:0, responses:0, input:0, output:0, cached:0 });
  function add(target, summary) {
    for (const field of Object.keys(summary)) target[field] += summary[field];
  }
  function merge(target, rows) {
    for (const [name, { modelTokens, ...stats }] of rows) {
      if (!target.has(name)) target.set(name, blank());
      const counts = target.get(name);
      add(counts, stats);
      if (modelTokens) {
        counts.modelTokens ??= new Map();
        for (const [model, tokens] of modelTokens) {
          counts.modelTokens.set(model, (counts.modelTokens.get(model) ?? 0) + tokens);
        }
      }
    }
  }
  const cells = [];
  function boundary(offset) {
    const day = new Date(start);
    day.setDate(start.getDate() + offset);
    return day.setHours(0, 0, 0, 0);
  }
  for (let i = 0; i < count; i += stepDays) {
    cells.push({ start:boundary(i), end:boundary(Math.min(i + stepDays, count)), ...blank() });
  }
  const totals = blank();
  const models = new Map();
  const projects = new Map();
  const end = cells.at(-1).end;
  let index = 0;
  for (const summary of dailyUsage.filter(d => d.start >= +start && d.start < end).sort((a,b) => a.start - b.start)) {
    while (summary.start >= cells[index].end) index++;
    add(cells[index], summary.totals);
    add(totals, summary.totals);
    merge(models, summary.modelStats);
    merge(projects, summary.projects);
  }
  const ranked = map => [...map].sort((a,b) => b[1].tokens - a[1].tokens);
  const modelStats = ranked(models);
  return { stepDays, cells, totals, modelStats, models:modelStats.map(([name,s]) => [name,s.tokens]),
    projects:ranked(projects).map(([name, { modelTokens, ...stats }]) => [name, { ...stats, modelTokens:[...(modelTokens ?? [])] }]) };
}
