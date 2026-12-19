import { stat } from 'node:fs/promises';
import { conversationExcerpt, saveReference } from './conversation-reference.mjs';
import { homedir } from 'node:os';
import path from 'node:path';

export async function hasAntigravityClient({ platform = process.platform, home = homedir(), env = process.env } = {}) {
  let candidates = [];
  if (platform === 'darwin') {
    candidates = ['/Applications', path.join(home, 'Applications')].map(dir =>
      path.join(dir, 'Antigravity.app', 'Contents', 'MacOS', 'Antigravity'));
  } else if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    candidates = [path.join(local, 'Programs'), env.ProgramFiles, env['ProgramFiles(x86)']]
      .filter(Boolean).map(dir => path.join(dir, 'Antigravity', 'Antigravity.exe'));
  } else {
    candidates = ['/usr/bin/antigravity', '/opt/Antigravity/antigravity', path.join(home, '.local/bin/antigravity')];
  }
  for (const file of candidates) {
    if (await stat(file).then(info => info.isFile(), () => false)) return true;
  }
  return false;
}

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
  return conversationExcerpt(turns);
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

// A draft must keep pointing at the exact excerpt the user chose, even after
// the source conversation changes. Never use a title or renderer input as a path.
export async function antigravityReference(id, home, file) {
  if (typeof id !== 'string' || !id || id.length > 128) return { error: true };
  const { items } = await readAntigravity(null, file);
  const item = items?.find(row => row.id === id);
  if (!item) return { error: true };
  const { text, preview } = await readAntigravity(id, file);
  if (!text) return { error: true };
  return saveReference(home, 'Antigravity', item, text, preview);
}
