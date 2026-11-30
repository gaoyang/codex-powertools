import { basename } from 'node:path';
import { scan } from '../marketplace/plugins/powertools/history.mjs';
import { activityReport } from './periods.mjs';

export async function buildReport({ home, now = new Date() } = {}) {
  const activity = activityReport(now);
  const requests = [];
  const threads = new Map();
  const limits = new Map();
  const result = await scan({
    home, days: 31, now,
    onUsage(record, session) {
      activity.addRecord(record);
      if (record.legacy || record.time > +now) return;
      threads.set(session.id, { id: session.id, title: session.title, project: basename(session.project) });
      const { time, responseId, model, u } = record;
      requests.push({ time, id: responseId, thread: session.id, model: model || '未知模型',
        input: u.input_tokens, cached: u.cached_input_tokens, output: u.output_tokens, total: u.total_tokens });
    },
    onQuota(sample) {
      const key = sample.limitId || 'codex';
      if (!limits.has(key) || Date.parse(sample.at) > Date.parse(limits.get(key).at)) limits.set(key, sample);
    }
  });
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
  return { quota: result.quota, limits: [...limits.values()].sort((a,b) => Date.parse(b.at) - Date.parse(a.at)),
    generatedAt: result.generatedAt, periods: activity.serialize(), requests: requests.reverse(),
    threads: Object.fromEntries(threads), partial: Object.values(result.issues).some(Boolean) };
}
