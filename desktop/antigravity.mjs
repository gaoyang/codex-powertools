import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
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
  let remaining = 6000;
  const lines = [];
  // Short follow-ups like “commit” need the preceding requests for context.
  // Reserve at most 4,000 characters, leaving room for the latest agent update.
  const requests = turns.filter(turn => turn.role === 'user').slice(-3).reverse();
  const reserved = new Map(requests.map((turn, i) => [turn, Math.min(turn.text.length, i ? 1000 : 2000)]));
  let reserve = [...reserved.values()].reduce((sum, size) => sum + size, 0);
  for (const turn of turns.reverse()) {
    const { role, text } = turn;
    if (reserved.has(turn)) {
      reserve -= reserved.get(turn);
      reserved.delete(turn);
    } else if (lines.length + reserved.size >= 10 || remaining <= reserve) continue;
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

// A draft must keep pointing at the exact excerpt the user chose, even after
// the source conversation changes. Never use a title or renderer input as a path.
export async function antigravityReference(id, home, file) {
  if (typeof id !== 'string' || !id || id.length > 128) return { error: true };
  const { items } = await readAntigravity(null, file);
  const item = items?.find(row => row.id === id);
  if (!item) return { error: true };
  const { text, preview } = await readAntigravity(id, file);
  if (!text) return { error: true };
  const content = [
    '# Antigravity · ' + (item.title || id), '',
    'Project: ' + (item.project || '—'),
    'Workspace: ' + (item.folder || '—'),
    'Conversation: ' + id,
    'Updated: ' + item.modified, '',
    'Historical context only. Check the current workspace and user request before continuing.',
    '', preview ? '## Preview only' : '## Recent messages (excerpt)', '',
    ...text.split(/\r?\n/).map(line => '> ' + line), ''
  ].join('\n');
  const hash = createHash('sha256').update(content).digest('hex');
  const dir = path.resolve(home, 'agy-references');
  const target = path.join(dir, hash + '.md');
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    try {
      await writeFile(target, content, { flag: 'wx', mode: 0o600 });
    } catch (err) {
      if (err.code !== 'EEXIST' || await readFile(target, 'utf8') !== content) return { error: true };
    }
    return { path: target, preview };
  } catch { return { error: true }; }
}
