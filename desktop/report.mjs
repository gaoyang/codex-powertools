import { basename } from 'node:path';
import { scan } from './history.mjs';
import { activityReport, dailyActivity } from './periods.mjs';

// Usage is written once per response. The gap before the last tool result
// belongs to tool execution, not to the next model request.
function requestSample(record, entry, number) {
  const { time, generationStarted, toolEnded, u, model } = record;
  const start = Math.max(entry.previous ?? entry.timing.started ?? 0, toolEnded ?? 0);
  entry.previous = time;
  const output = u.output_tokens;
  if (!start || time <= start || !output) return;
  const whole = time - start;
  const stream = time - generationStarted;
  const buffered = stream < 1500 && stream < whole * 0.06 && output >= 500;
  const streamed = stream >= 500 && stream <= whole && output >= 20 && !buffered;
  const duration = streamed ? stream : whole;
  if (duration < 250) return;
  return {
    number, model, output, duration,
    speed: output * 1000 / duration,
    cache: u.input_tokens ? u.cached_input_tokens / u.input_tokens : null
  };
}

// Reject isolated bursts within a model, not a sustained switch to a faster model.
function filterBursts(samples) {
  const groups = new Map();
  for (const sample of samples) {
    if (!groups.has(sample.model)) groups.set(sample.model, []);
    groups.get(sample.model).push(sample.speed);
  }
  const limits = new Map();
  for (const [model, rates] of groups) {
    if (rates.length < 5) continue;
    rates.sort((a,b) => a - b);
    const q1 = rates[Math.floor((rates.length - 1) / 4)];
    const q3 = rates[Math.ceil((rates.length - 1) * 0.75)];
    limits.set(model, Math.max(q3 * 1.25, q3 + 1.5 * (q3 - q1)));
  }
  return samples.filter(s => s.speed <= (limits.get(s.model) ?? Infinity));
}

function summarizeRequests(samples, turns, usage, requests) {
  const accepted = filterBursts(samples);
  let output = 0, duration = 0, peak = 0;
  for (const sample of accepted) {
    output += sample.output;
    duration += sample.duration;
    peak = Math.max(peak, sample.speed);
  }
  return {
    turns, requests, tokens: usage.total_tokens,
    cache: usage.input_tokens ? usage.cached_input_tokens / usage.input_tokens : null,
    average: duration ? output * 1000 / duration : null, peak: duration ? peak : null,
    recent: accepted.slice(-14).map(({ number, speed, cache, output, duration }) =>
      ({ number, speed, cache, output, duration }))
  };
}

export async function buildReport({ home, homes, now = new Date(), cache } = {}) {
  const usage = [];
  const daily = dailyActivity();
  const pathsSeen = new Set();
  const requests = [];
  const turnStats = Object.create(null);
  const latestTurns = Object.create(null);
  // Each file emits its turns before its deduplicated response records.
  const turns = new Map();
  const samples = [];
  let completed, requestNumber, lastCompleted;
  const activityEvents = [];
  const threads = new Map();
  const limits = new Map();
  const recent = new Date(now);
  recent.setHours(0, 0, 0, 0);
  recent.setDate(recent.getDate() - 30);
  const result = await scan({
    home, homes, now, cache,
    onTurns(events, session) {
      turns.clear();
      samples.length = 0;
      completed = requestNumber = 0;
      lastCompleted = null;
      // Only the request table has a 31-day cutoff. Thread statistics cover the full rollout.
      let latest = -Infinity;
      for (const [id, turn] of events) {
        const at = turn.completed ?? turn.aborted ?? turn.started;
        if (at > +now) continue;
        // Never accumulate into the cached scan, which survives report refreshes.
        const timing = { ...turn };
        if (turn.completed) {
          completed++;
          if (!lastCompleted || turn.completed > lastCompleted.completed) lastCompleted = timing;
        }
        turns.set(id, { timing });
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
        const stats = summarizeRequests(samples, completed, session.usage, session.responses);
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
