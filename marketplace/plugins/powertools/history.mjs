import { createReadStream } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { homedir } from 'node:os';
import path from 'node:path';

export const defaultHome = () => process.env.CODEX_HOME || path.join(homedir(), '.codex');
export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const fields = ['input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens', 'total_tokens'];
const zero = () => Object.fromEntries(fields.map(k => [k, 0]));
function usage(value) {
  if (!value || !Number.isSafeInteger(value.total_tokens) || value.total_tokens < 0) return null;
  return Object.fromEntries(fields.map(k => [k, Number.isSafeInteger(value[k]) && value[k] >= 0 ? value[k] : 0]));
}
function add(target, value) {
  for (const k of fields) target[k] += value[k];
}
export function localDay(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

async function* files(dir, issues) {
  let entries;
  try {
    if (!(await lstat(dir)).isDirectory()) return;
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code !== 'ENOENT') issues.unreadable++;
    return;
  }
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(file, issues);
    if (entry.isFile() && entry.name.startsWith('rollout-') && entry.name.endsWith('.jsonl')) yield file;
  }
}

async function lines(file, visit, issues, optional = false) {
  const stream = createReadStream(file, { encoding: 'utf8' });
  const reader = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of reader) {
      if (!line.trim()) continue;
      let row;
      try { row = JSON.parse(line); }
      catch { issues.invalidLines++; continue; }
      if (row && typeof row === 'object') visit(row);
    }
  } catch (err) {
    if (!optional || err.code !== 'ENOENT') issues.unreadable++;
  } finally {
    reader.close();
    stream.destroy();
  }
}

function windowInfo(window) {
  if (!window || !Number.isFinite(window.used_percent)) return null;
  return { used: window.used_percent, minutes: window.window_minutes ?? null, resetsAt: window.resets_at ?? null };
}

// Search only visible user/assistant messages. Tool output and instructions can be large and private.
function messageText(row) {
  const p = row.payload;
  if (row.type === 'response_item' && p.type === 'message' && ['user', 'assistant'].includes(p.role))
    return Array.isArray(p.content) ? p.content.map(c => typeof c?.text === 'string' ? c.text : '').join(' ') : '';
  if (row.type === 'event_msg' && ['user_message', 'agent_message'].includes(p.type))
    return typeof p.message === 'string' ? p.message : '';
  return '';
}

async function readUsageFile(file, fileId, needle, now) {
  const s = { model:'', project:'', updatedAt:null, lastContext:null };
  const issues = { invalidLines:0, unreadable:0 };
  let meta = false, fork = false, match = false, modern = false, legacyForkSkipped = false;
  const previous = zero();
  const records = [];
  const samples = new Map();
  await lines(file, row => {
    const p = row.payload;
    if (!p || typeof p !== 'object') return;
    if (row.type === 'session_meta' && p.id === fileId) {
      meta = true;
      fork = Boolean(p.forked_from_id || p.forked_from_thread_id);
      s.project = typeof p.cwd === 'string' ? p.cwd : '';
    }
    if (!meta) return;
    const time = Date.parse(row.timestamp);
    if (!Number.isFinite(time)) return;
    if (!s.updatedAt || time > Date.parse(s.updatedAt)) s.updatedAt = row.timestamp;
    if (needle && !match) match = messageText(row).toLocaleLowerCase().includes(needle);
    if (row.type === 'turn_context' && typeof p.model === 'string') s.model = p.model;
    if (row.type === 'token_usage_record') {
      const u = usage(p.usage);
      if (!u || p.thread_id !== fileId || typeof p.response_id !== 'string' || !p.response_id) return;
      modern = true;
      records.push({ time, u, responseId: p.response_id, model: typeof p.model === 'string' ? p.model : s.model });
      return;
    }
    if (row.type !== 'event_msg' || p.type !== 'token_count') return;
    const lim = p.rate_limits;
    if (lim && time <= now.getTime() && (windowInfo(lim.primary) || windowInfo(lim.secondary))) {
      const sample = { at: row.timestamp, limitId: lim.limit_id ?? null,
        primary: windowInfo(lim.primary), secondary: windowInfo(lim.secondary) };
      const key = sample.limitId || 'codex';
      if (!samples.has(key) || time > Date.parse(samples.get(key).at)) samples.set(key, sample);
    }
    const last = usage(p.info?.last_token_usage);
    if (last) s.lastContext = { lastTokens: last.total_tokens, window: p.info.model_context_window ?? null };
    const cumulative = usage(p.info?.total_token_usage);
    if (!cumulative || modern) return;
    if (fork) { legacyForkSkipped = true; return; }
    // Replayed cumulative snapshots and counter regressions must not create extra usage.
    const delta = zero();
    for (const k of fields) {
      delta[k] = Math.max(0, cumulative[k] - previous[k]);
      previous[k] = Math.max(previous[k], cumulative[k]);
    }
    if (delta.total_tokens > 0) records.push({ time, u: delta, model: s.model, legacy: true });
  }, issues);
  return { session:s, records, samples, meta, match, legacyForkSkipped, issues };
}

export async function scan({ home = defaultHome(), query = '', days = 0, now = new Date(), onUsage, onQuota, cache } = {}) {
  const issues = { invalidLines: 0, unreadable: 0, unsupported: 0, legacyForks: 0 };
  const titles = new Map();
  await lines(path.join(home, 'session_index.jsonl'), e => {
    if (uuid.test(e.id) && typeof e.thread_name === 'string') titles.set(e.id, e.thread_name);
  }, issues, true);
  const sessions = new Map();
  const daily = new Map();
  const totals = zero();
  const cutoff = new Date(now);
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - Math.max(0, days - 1));
  const visited = new Set();
  const seenResponses = new Set();
  const needle = query.toLocaleLowerCase();
  let quota = null;
  for (const folder of ['sessions', 'archived_sessions']) {
    for await (const file of files(path.join(home, folder), issues)) {
      const fileId = path.basename(file, '.jsonl').slice(-36);
      if (!uuid.test(fileId)) { issues.unsupported++; continue; }
      if (sessions.has(fileId)) continue;
      let parsed;
      let signature;
      if (cache && !needle) {
        try {
          const stat = await lstat(file);
          signature = [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('/');
          visited.add(file);
          const entry = cache.get(file);
          if (entry?.signature === signature) parsed = entry.parsed;
        } catch { issues.unreadable++; continue; }
      }
      if (!parsed) {
        parsed = await readUsageFile(file,fileId,needle,now);
        if (signature && !parsed.issues.unreadable) cache.set(file,{ signature, parsed });
      }
      const { meta, match, records, legacyForkSkipped } = parsed;
      issues.invalidLines += parsed.issues.invalidLines;
      issues.unreadable += parsed.issues.unreadable;
      const s = { ...parsed.session, id:fileId, title:titles.get(fileId) || '',
        archive:folder === 'archived_sessions', responses:0, usage:zero() };
      for (const sample of parsed.samples.values()) {
        onQuota?.(sample);
        if (!quota || Date.parse(sample.at) > Date.parse(quota.at)) quota = sample;
      }
      if (!meta) { issues.unsupported++; continue; }
      if (legacyForkSkipped) issues.legacyForks++;
      if (!s.title) s.title = path.basename(s.project) || s.id;
      s.match = !needle || match || [s.id, s.title, s.project, s.model].some(v => v.toLocaleLowerCase().includes(needle));
      for (const record of records) {
        if (record.responseId) {
          if (seenResponses.has(record.responseId)) continue;
          seenResponses.add(record.responseId);
        }
        if (days && record.time < cutoff.getTime()) continue;
        onUsage?.(record, s);
        add(s.usage, record.u);
        if (!record.legacy) s.responses++;
        add(totals, record.u);
        const day = localDay(new Date(record.time));
        daily.set(day, (daily.get(day) ?? 0) + record.u.total_tokens);
      }
      sessions.set(fileId, s);
    }
  }
  if (cache && !needle) for (const file of cache.keys()) if (!visited.has(file)) cache.delete(file);
  const listed = [...sessions.values()].filter(s => s.match && (!days || Date.parse(s.updatedAt) >= cutoff.getTime()))
    .sort((a,b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return { generatedAt: now.toISOString(), days, totals, daily: Object.fromEntries([...daily].sort()),
    sessions: listed.map(({ match, ...s }) => s), quota, issues };
}
