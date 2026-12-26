import { basename } from 'node:path';
import { scan } from './history.mjs';
import { activityReport, dailyActivity } from './periods.mjs';

// Usage is written once per response. The gap before the last tool result
// belongs to tool execution, not to the next model request.
function requestSample(record, entry, number) {
  const { time, generationStarted, toolEnded, u, model } = record;
  const start = Math.max(entry.previous ?? entry.timing.started ?? 0, toolEnded ?? 0);
  const firstRequest = entry.previous == null;
  entry.previous = time;
  const output = u.output_tokens;
  if (!start || time <= start) return;
  const whole = time - start;
  entry.modelMs += whole;
  const stream = time - generationStarted;
  const buffered = stream < 1500 && stream < whole * 0.06 && output >= 500;
  const streamed = stream >= 500 && stream <= whole && output >= 20 && !buffered;
  const duration = streamed ? stream : whole;
  if (!output || duration < 250) return;
  return {
    number, model, output, duration, time, streamed,
    first: firstRequest && entry.timing.first != null && entry.timing.first <= whole ? entry.timing.first :
      streamed ? generationStarted - start : null,
    speed: output * 1000 / duration,
    cache: u.input_tokens ? u.cached_input_tokens / u.input_tokens : null
  };
}

// Compare bursts only with requests timed the same way on the same model.
function filterBursts(samples) {
  if (samples.length < 5) return samples;
  const rates = samples.map(s => s.speed).sort((a,b) => a - b);
  const q1 = rates[Math.floor((rates.length - 1) / 4)];
  const q3 = rates[Math.ceil((rates.length - 1) * 0.75)];
  const limit = Math.max(q3 * 1.25, q3 + 1.5 * (q3 - q1));
  return samples.filter(s => s.speed <= limit);
}

// Parallel calls share wall time. Work on a copy because scans are cached.
function toolDuration(intervals = []) {
  let total = 0, end = 0;
  for (const [from, to] of intervals.toSorted((a,b) => a[0] - b[0])) {
    total += Math.max(0, to - Math.max(from, end));
    end = Math.max(end, to);
  }
  return total;
}

function summarizeRequests(samples, turns, usage, requests) {
  const accepted = [];
  let output = 0, duration = 0, peak = 0;
  const groups = Map.groupBy(samples, sample => sample.model);
  for (const group of groups.values()) {
    const streams = filterBursts(group.filter(s => s.streamed));
    const whole = filterBursts(group.filter(s => !s.streamed));
    for (const point of streams) accepted.push(point);
    for (const point of whole) accepted.push(point);
    const sustained = streams.filter(s => s.duration >= 3000 && s.output >= 100);
    const selected = sustained.length ? sustained : streams.length ? streams : whole;
    for (const sample of selected) {
      output += sample.output;
      duration += sample.duration;
      peak = Math.max(peak, sample.speed);
    }
  }
  accepted.sort((a,b) => a.number - b.number);
  let count = 0, model = 0, tool = 0, total = 0;
  for (const entry of turns.values()) {
    if (!entry.timing.aborted) count++;
    model += entry.modelMs;
    tool += entry.toolMs;
    total += entry.timing.duration ?? (entry.modelMs + entry.toolMs);
  }
  return {
    turns:count, requests, tokens: usage.total_tokens, totalMs:total || null, modelMs:model || null, toolMs:tool || null,
    cache: usage.input_tokens ? usage.cached_input_tokens / usage.input_tokens : null,
    average: duration ? output * 1000 / duration : null, peak: duration ? peak : null,
    recent: accepted.slice(-14).map(({ model, ...point }) => point)
  };
}

export function emptyReport(now = new Date()) {
  return {
    quota: null,
    limits: [],
    generatedAt: now.toISOString(),
    periods: activityReport(now).serialize(),
    days: [],
    activityEvents: [],
    requests: [],
    latestTurns: {},
    turnStats: {},
    threads: {},
    partial: false
  };
}

export async function buildReport({ home, homes, now = new Date(), cache, signal } = {}) {
  const usage = [];
  const daily = dailyActivity();
  const pathsSeen = new Set();
  const requests = [];
  const turnStats = Object.create(null);
  const latestTurns = Object.create(null);
  // Each file emits its turns before its deduplicated response records.
  const turns = new Map();
  const samples = [];
  let requestNumber, lastCompleted;
  const activityEvents = [];
  const threads = new Map();
  const limits = new Map();
  const recent = new Date(now);
  recent.setHours(0, 0, 0, 0);
  recent.setDate(recent.getDate() - 30);
  const result = await scan({
    home, homes, now, cache, signal,
    onTurns(events, session) {
      turns.clear();
      samples.length = 0;
      requestNumber = 0;
      lastCompleted = null;
      // Only the request table has a 31-day cutoff. Thread statistics cover the full rollout.
      let latest = -Infinity;
      for (const [id, turn] of events) {
        const at = turn.completed ?? turn.aborted ?? turn.started;
        if (at > +now) continue;
        // Never accumulate into the cached scan, which survives report refreshes.
        const { toolIntervals, ...timing } = turn;
        if (turn.completed) {
          if (!lastCompleted || turn.completed > lastCompleted.completed) lastCompleted = timing;
        }
        turns.set(id, { timing, modelMs:0, toolMs:toolDuration(toolIntervals) });
        if (at >= latest) {
          latest = at;
          latestTurns[session.id] = timing;
        }
      }
    },
    onUsage(record, session) {
      if (record.time > +now) return;
      daily.addRecord(record, session.project);
      activityEvents.push([record.time, record.u.total_tokens]);
      if (session.project) pathsSeen.add(session.project);
      const entry = turns.get(record.turnId);
      const turn = entry?.timing;
      requestNumber++;
      const sample = entry && requestSample(record, entry, requestNumber);
      if (sample) samples.push(sample);
      if (record.time < +recent) return;
      usage.push([record, session.project]);
      if (record.legacy) return;
      threads.set(session.id, { id: session.id, title: session.title, project: basename(session.project) });
      const { time, responseId, model, u } = record;
      requests.push({ time, speed:sample?.speed, ...(turn?.completed ? { turn } : {}), id: responseId, thread: session.id, model: model || '未知模型',
        input: u.input_tokens, cached: u.cached_input_tokens, output: u.output_tokens, total: u.total_tokens });
    },
    onSession(session) {
      if (latestTurns[session.id] || session.usage.total_tokens) {
        const stats = summarizeRequests(samples, turns, session.usage, requestNumber);
        stats.active = Boolean(latestTurns[session.id]?.started && !latestTurns[session.id].completed);
        if (lastCompleted) stats.lastTurn = { duration:lastCompleted.duration, first:lastCompleted.first };
        turnStats[session.id] = stats;
        const last = stats.recent.at(-1);
        if (last && latestTurns[session.id]) {
          latestTurns[session.id] = { ...latestTurns[session.id], speed:last.speed };
        }
      }
    },
    onQuota(sample) {
      const key = sample.limitId || 'codex';
      if (!limits.has(key) || Date.parse(sample.at) > Date.parse(limits.get(key).at)) limits.set(key, sample);
    }
  });
  const quota = limits.get('codex') || result.quota;
  const weekly = [quota?.primary, quota?.secondary].find(w => w?.minutes === 10080);
  const activity = activityReport(now, weekly?.resetsAt * 1000);
  for (const [record,project] of usage) activity.addRecord(record, project);
  requests.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
  // Compare consecutive samples from the same chat and model, using cache-inclusive Codex input.
  const previous = new Map();
  for (const row of requests) {
    const key = JSON.stringify([row.thread, row.model]);
    const last = previous.get(key);
    if (last && row.time - last.time <= 180000 && row.input >= Math.max(4000, last.input * 0.6)
      && last.cached >= 4000 && last.cached / last.input >= 0.5 && row.cached / row.input < 0.2
      && last.cached / last.input - row.cached / row.input >= 0.4 && row.cached < last.cached / 2) {
      row.cacheDrop = true;
    }
    if (row.input >= 2000) previous.set(key, row);
  }
  const periods = activity.serialize();
  const paths = [...pathsSeen];
  const names = new Map(paths.map(path => {
    const parts = path.split(/[\\/]/).filter(Boolean);
    let label = parts.pop() || path;
    while (parts.length && paths.some(other => other !== path && (other === label || other.endsWith('/'+label) || other.endsWith('\\'+label)))) label = parts.pop() + '/' + label;
    return [path,label];
  }));
  const days = daily.serialize();
  for (const range of [...Object.values(periods), ...days]) {
    range.projects = range.projects.map(([path,stats]) => [names.get(path) || '未知项目',stats]);
  }
  return { quota, limits: [...limits.values()].sort((a,b) => Date.parse(b.at) - Date.parse(a.at)),
    generatedAt: result.generatedAt, periods, days, activityEvents:activityEvents.sort((a,b) => a[0] - b[0]), requests: requests.reverse(),
    latestTurns, turnStats, threads: Object.fromEntries(threads), partial: Object.values(result.issues).some(Boolean) };
}
