import { homedir } from 'node:os';
import path from 'node:path';

function workspacePaths(value) {
  try {
    return JSON.parse(value).map(uri => {
      if (!uri.startsWith('file:')) return uri;
      const url = new URL(uri);
      return (url.host ? '//' + url.host : '') + decodeURIComponent(url.pathname).replace(/^\/(?=[A-Za-z]:)/, '');
    }).join(', ');
  } catch { return ''; }
}

// The search index stores user and agent messages separately. Offsets are UTF-8
// byte positions, paired with the original step number within the conversation.
function messages(chunk, role) {
  const bytes = Buffer.from(chunk[role + '_body'] || '');
  if (!bytes.length) return [];
  try {
    const offsets = JSON.parse(Buffer.from(chunk[role + '_step_byte_offsets']).toString());
    if (offsets.length) return offsets.map(([step, start], i) => ({
      role, step, text: bytes.subarray(start, offsets[i + 1]?.[1]).toString().trim()
    }));
  } catch {}
  return [{ role, step: 0, text: bytes.toString().trim() }];
}

function excerpt(db, id) {
  const chunks = db.prepare(`SELECT user_body, agent_body, user_step_byte_offsets, agent_step_byte_offsets
    FROM conversations_fts WHERE conversation_id = ? AND chunk_index >= 0
    ORDER BY chunk_index DESC LIMIT 4`).all(id);
  const turns = chunks.reverse().flatMap(chunk =>
    [...messages(chunk, 'user'), ...messages(chunk, 'agent')].sort((a,b) => a.step - b.step)
  ).filter(turn => turn.text);
  let remaining = 6000;
  const lines = [];
  const lastUser = turns.findLast(turn => turn.role === 'user');
  for (const turn of turns.reverse()) {
    const { role, text } = turn;
    // Keep room for the latest request even after a long run of agent updates.
    const reserve = lastUser && turn.step > lastUser.step ? Math.min(2000, lastUser.text.length) : 0;
    if (reserve && (lines.length >= 9 || remaining <= reserve)) continue;
    const size = Math.min(remaining - reserve, 2000);
    lines.unshift(role + ': ' + (text.length > size ? '…' + text.slice(-size) : text));
    remaining -= Math.min(size, text.length);
    if (remaining <= 0 || lines.length >= 10) break;
  }
  return lines.join('\n');
}

export async function readAntigravity(id = null, file = path.join(homedir(), '.gemini', 'antigravity', 'conversation_summaries.db')) {
  let db;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    db = new DatabaseSync(file, { readOnly: true });
    const summary = `SELECT conversation_id AS id, title, workspace_uris, last_modified_time AS modified
      FROM conversation_summaries WHERE parent_conversation_id = ''`;
    if (id !== null) {
      if (typeof id !== 'string' || id.length > 128) return { error: true };
      const row = db.prepare(summary + ' AND conversation_id = ?').get(id);
      if (!row) return { error: true };
      let text;
      try { text = excerpt(db, id); } catch {}
      if (text) return { text, preview: false };
      const preview = db.prepare('SELECT preview FROM conversation_summaries WHERE conversation_id = ?').get(id)?.preview;
      return { text: preview?.slice(-6000) || '', preview: true };
    }
    const labels = new Map();
    try {
      for (const row of db.prepare('SELECT conversation_id, title, project, workspace FROM conversations_fts WHERE chunk_index = -1').all()) {
        labels.set(row.conversation_id, row);
      }
    } catch {} // Older summary databases can still provide titles and previews.
    const items = db.prepare(summary + ' ORDER BY last_modified_time DESC').all().map(row => {
      const folder = workspacePaths(row.workspace_uris);
      const label = labels.get(row.id);
      return { id: row.id, title: row.title || label?.title || '', folder,
        modified: typeof row.modified === 'string' ? row.modified : String(row.modified ?? ''),
        project: label?.project || label?.workspace || folder.split(/[\\/]/).filter(Boolean).at(-1) || '' };
    });
    return { items };
  } catch {
    return { error: true };
  } finally {
    db?.close();
  }
}
