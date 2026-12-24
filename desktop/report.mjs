import { basename } from 'node:path';
import { scan } from './history.mjs';
import { activityReport, dailyActivity } from './periods.mjs';

// Compare completed turns, even when a turn made several model requests.
function summarizeTurns(entries, usage, requests) {
  const completed = [...entries].filter(e => e.timing.completed)
    .sort((a, b) => a.timing.completed - b.timing.completed);
  const timed = completed.filter(e => e.timing.duration > 0 && e.timing.speed != null);
  let output = 0, duration = 0, peak = 0;
  for (const entry of timed) {
    output += entry.output;
    duration += entry.timing.duration;
    peak = Math.max(peak, entry.timing.speed);
  }
  return {
    turns: completed.length, requests, tokens: usage.total_tokens,
    cache: usage.input_tokens ? usage.cached_input_tokens / usage.input_tokens : null,
    average: duration ? output * 1000 / duration : null, peak: duration ? peak : null,
    recent: timed.slice(-14).map(entry => ({
      number: completed.indexOf(entry) + 1,
      speed: entry.timing.speed, cache: entry.input ? entry.cached / entry.input : null, output: entry.output,
      first: entry.timing.first, duration: entry.timing.duration
    }))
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
      // Only the request table has a 31-day cutoff. Thread statistics cover the full rollout.
      let latest = -Infinity;
      for (const [id, turn] of events) {
        const at = turn.completed ?? turn.aborted ?? turn.started;
        if (at > +now) continue;
        // Never accumulate into the cached scan, which survives report refreshes.
        const timing = { ...turn };
        turns.set(id, { timing, output: 0, input: 0, cached: 0 });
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
      if (turn) {
        entry.output += record.u.output_tokens;
        entry.input += record.u.input_tokens;
        entry.cached += record.u.cached_input_tokens;
        const elapsed = turn.completed ? turn.duration : record.time - turn.started;
        if (elapsed > 0) turn.speed = entry.output * 1000 / elapsed;
      }
      if (record.time < +recent) return;
      usage.push([record, session.project]);
      if (record.legacy) return;
      threads.set(session.id, { id: session.id, title: session.title, project: basename(session.project) });
      const { time, responseId, model, u } = record;
      requests.push({ time, ...(turn?.completed ? { turn } : {}), id: responseId, thread: session.id, model: model || '未知模型',
        input: u.input_tokens, cached: u.cached_input_tokens, output: u.output_tokens, total: u.total_tokens });
    },
    onSession(session) {
      if (latestTurns[session.id] || session.usage.total_tokens) {
        turnStats[session.id] = summarizeTurns(turns.values(), session.usage, session.responses);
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
