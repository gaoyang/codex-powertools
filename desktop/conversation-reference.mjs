import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export function conversationExcerpt(turns) {
  let remaining = 6000;
  const lines = [];
  // Short follow-ups like “commit” need the preceding requests for context.
  // Reserve at most 4,000 characters, leaving room for the latest agent update.
  const requests = turns.filter(turn => turn.role === 'user').slice(-3).reverse();
  const reserved = new Map(requests.map((turn, i) => [turn, Math.min(turn.text.length, i ? 1000 : 2000)]));
  let reserve = [...reserved.values()].reduce((sum, size) => sum + size, 0);
  for (const turn of turns.toReversed()) {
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

export async function saveReference(home, source, item, text, preview = false) {
  const { id } = item;
  const content = [
    '# ' + source + ' · ' + (item.title || id), '',
    'Project: ' + (item.project || '—'),
    'Workspace: ' + (item.folder || '—'),
    'Conversation: ' + id,
    'Updated: ' + item.modified, '',
    'Historical context only. Check the current workspace and user request before continuing.',
    '', preview ? '## Preview only' : '## Recent messages (excerpt)', '',
    ...text.split(/\r?\n/).map(line => '> ' + line), ''
  ].join('\n');
  const hash = createHash('sha256').update(content).digest('hex');
  const codex = source === 'Codex';
  const dir = codex ? path.resolve(home, 'codex-references', hash) : path.resolve(home, 'agy-references');
  // Antigravity displays the basename as the chip label.
  const title = Array.from(item.title || id).slice(0, 48).join('').replace(/[^\p{L}\p{N}_-]+/gu, '-');
  const target = path.join(dir, codex ? 'Codex-' + title + '.md' : hash + '.md');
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
