import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defaultHome, lines, uuid } from './history.mjs';
import { conversationExcerpt, saveReference } from './conversation-reference.mjs';

function index(db, id) {
  const hasName = db.prepare('PRAGMA table_info(threads)').all().some(column => column.name === 'name');
  const sql = `SELECT id, cwd AS folder, ${hasName ? "coalesce(nullif(name,''),title)" : 'title'} AS title,
    datetime(updated_at, 'unixepoch') AS modified ${id ? ', rollout_path AS file' : ''}
    FROM threads WHERE archived = 0 AND source NOT LIKE '%subagent%'`;
  if (id) return db.prepare(sql + ' AND id = ?').get(id);
  return db.prepare(sql + ' ORDER BY updated_at DESC').all().filter(row => uuid.test(row.id)).map(row => ({
    ...row, title: (row.title || row.id).trim().slice(0, 160), project: (row.folder || '').split(/[\\/]/).filter(Boolean).at(-1) || ''
  }));
}

async function readMessages(home, item) {
  const root = await realpath(path.join(home, 'sessions'));
  const file = await realpath(item.file).catch(() => realpath(item.file + '.zst'));
  const relative = path.relative(root, file);
  if (relative.startsWith('..') || path.isAbsolute(relative) ||
      !path.basename(file).replace(/\.zst$/, '').endsWith('-' + item.id + '.jsonl')) return '';
  const events = [], messages = [];
  let valid = false;
  const issues = { unreadable: 0, invalidLines: 0 };
  await lines(file, row => {
    const p = row.payload;
    if (!p) return;
    if (row.type === 'session_meta') valid = p.id === item.id;
    if (!valid) return;
    let role, text, turns;
    if (row.type === 'event_msg' && ['user_message', 'agent_message'].includes(p.type)) {
      role = p.type === 'user_message' ? 'user' : 'agent';
      text = p.message;
      turns = events;
    } else if (row.type === 'response_item' && p.type === 'message' && ['user','assistant'].includes(p.role)
        && Array.isArray(p.content)) {
      role = p.role === 'user' ? 'user' : 'agent';
      text = p.content.filter(c => c?.type === (role === 'user' ? 'input_text' : 'output_text'))
        .map(c => c.text).join('\n');
      turns = messages;
    }
    if (typeof text !== 'string' || !text.trim() ||
        /^\s*(?:# AGENTS\.md instructions|<(?:environment_context|permissions instructions|turn_aborted|subagent_notification|collaboration_mode)\b)/i.test(text)) return;
    turns.push({ role, text: text.trim().slice(-6000) });
    if (turns.length > 64) turns.shift();
  }, issues);
  if (!valid || issues.unreadable) return '';
  // Modern rollouts may only contain response_item messages. Never include both copies.
  return conversationExcerpt(events.some(t => t.role === 'user') ? events : messages);
}

// The renderer can request a thread ID, never a filesystem path or SQL query.
export async function codexReference(id, home = defaultHome()) {
  if (id !== null && (typeof id !== 'string' || !uuid.test(id))) return { error: true };
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(path.join(home, 'state_5.sqlite'), { readOnly: true });
    let row;
    try { row = index(db, id); } finally { db.close(); }
    if (id === null) return { items: row };
    if (!row) return { error: true };
    const text = await readMessages(home, row);
    if (!text) return { error: true };
    const result = await saveReference(home, 'Codex', { ...row, project: path.basename(row.folder) }, text);
    return result.path ? { uri: pathToFileURL(result.path).href } : { error: true };
  } catch { return { error: true }; }
}
