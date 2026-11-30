#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { scan } from './history.mjs';
import { render } from './dashboard.mjs';

const help = `Codex Powertools
  stats [--days N] [--json]              汇总本地用量
  sessions [--days N] [--json]           列出会话和 ID
  search "关键词" [--json]               搜索标题、目录和用户/助手消息
  dashboard [--days N] [--output FILE] [--no-open]
                                        生成独立 HTML 面板
  --home DIR                            指定 Codex 数据目录
  时间范围默认为全部记录，按本机当地自然日计算。`;

async function main() {
  const { values, positionals: [cmd = 'stats', ...rest] } = parseArgs({
    allowPositionals: true, options: { help: { type: 'boolean', short: 'h' }, json: { type: 'boolean' },
      home: { type: 'string' }, days: { type: 'string' }, output: { type: 'string' }, 'no-open': { type: 'boolean' } }
  });
  if (values.help) return console.log(help);
  if (!['dashboard', 'stats', 'search', 'sessions'].includes(cmd)) throw Error(help);
  if (cmd === 'search' ? rest.length !== 1 || !rest[0].trim() : rest.length !== 0) throw Error(help);
  if (values.days !== undefined && (!/^\d+$/.test(values.days) || +values.days < 1 || +values.days > 3650))
    throw Error('--days 取值范围为 1–3650');
  const r = await scan({ home: values.home, days: Number(values.days || 0), query: rest[0] || '' });
  if (cmd === 'dashboard') {
    const file = values.output ? path.resolve(values.output) : path.join(await mkdtemp(path.join(tmpdir(), 'codex-powertools-')), 'dashboard.html');
    await writeFile(file, render(r), { flag: 'wx', mode: 0o600 });
    console.log(file);
    if (!values['no-open']) {
      const command = { darwin: 'open', linux: 'xdg-open', win32: 'explorer.exe' }[process.platform];
      if (command) {
        const opener = spawn(command, [file], { stdio: 'ignore' });
        opener.on('error', () => console.error('请在浏览器中打开上面的文件。'));
        opener.on('exit', code => { if (code) console.error('请在浏览器中打开上面的文件。'); });
      }
    }
    return;
  }
  const { sessions, ...summary } = r;
  if (cmd === 'stats') {
    const result = { ...summary, sessionCount: sessions.length };
    if (values.json) return console.log(JSON.stringify(result, null, 2));
    const t = r.totals;
    console.log('会话 %d　总 Tokens %d　输入 %d　缓存输入 %d　输出 %d', sessions.length, t.total_tokens, t.input_tokens, t.cached_input_tokens, t.output_tokens);
    if (r.quota) console.log('额度采样时间 %s　主窗口已用 %s　次窗口已用 %s', r.quota.at,
      r.quota.primary ? r.quota.primary.used + '%' : '—', r.quota.secondary ? r.quota.secondary.used + '%' : '—');
  } else if (values.json) return console.log(JSON.stringify({ sessions, issues: r.issues }, null, 2));
  else console.table(sessions.map(s => ({ ID: s.id, 会话: s.title.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').slice(0, 70), Tokens: s.usage.total_tokens })));
  if (Object.values(r.issues).some(Boolean)) console.error('读取提示', r.issues);
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
