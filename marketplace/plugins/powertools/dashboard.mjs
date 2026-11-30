import { localDay } from './history.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const num = value => value.toLocaleString('zh-CN');
const date = value => value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';

export function render(report) {
  const { totals: t, quota, sessions, issues } = report;
  const rate = t.input_tokens ? (100 * t.cached_input_tokens / t.input_tokens).toFixed(1) + '%' : '—';
  const card = (label, value) => '<div class="metric"><span>' + label + '</span><strong>' + value + '</strong></div>';
  const bars = [];
  const end = new Date(report.generatedAt);
  const length = Math.min(report.days || 14, 14);
  const entries = Array.from({length}, (_, i) => {
    const d = new Date(end);
    d.setDate(d.getDate() - length + 1 + i);
    const key = localDay(d);
    return [key, report.daily[key] || 0];
  });
  const peak = Math.max(1, ...entries.map(e => e[1]));
  for (const [day, value] of entries) {
    const label = day + ' · ' + num(value) + ' Tokens';
    bars.push('<div class="bar" tabindex="0" aria-label="' + label + '" title="' + label + '"><i style="height:' + (value / peak * 100) + '%"></i></div>');
  }
  const heatmapDays = Math.min(report.days || 140, 140);
  const heatmap = Array.from({ length: heatmapDays }, (_, index) => {
    const day = new Date(end);
    day.setDate(day.getDate() - heatmapDays + 1 + index);
    const key = localDay(day);
    return { key, tokens: report.daily[key] || 0 };
  });
  const maxDay = Math.max(1, ...heatmap.map(day => day.tokens));
  const cells = heatmap.map(({ key, tokens }) => {
    const label = key + ' · ' + num(tokens) + ' Tokens';
    const intensity = tokens ? 25 + Math.round(75 * Math.sqrt(tokens / maxDay)) : 0;
    return '<span role="img" aria-label="' + label + '" title="' + label + '" style="--strength:' + intensity + '%"></span>';
  }).join('');
  function quotaRow(w) {
    const minutes = w.minutes;
    const period = minutes === 10080 ? '每周' : minutes === 300 ? '5 小时' : Number.isFinite(minutes) ? minutes + ' 分钟' : '额度窗口';
    return '<div class="q"><b>' + period + '</b><span>已用 ' + esc(w.used) + '%</span></div><progress max="100" value="' + esc(w.used) + '"></progress><small>重置时间 ' + esc(date(w.resetsAt * 1000)) + '</small>';
  }
  const rows = sessions.map(s => '<tr><td><details><summary>' + esc(s.title) + '</summary><p>' + esc(s.project) + '</p><code>codex resume ' + esc(s.id) + '</code><br><code>codex fork ' + esc(s.id) + '</code><p>最近一次请求 / 上下文窗口　' + (s.lastContext ? num(s.lastContext.lastTokens) + ' / ' + esc(s.lastContext.window ?? '—') : '—') + '</p></details><small>' + esc(s.model || '模型未知') + (s.archive ? ' · 已归档' : '') + '</small></td><td>' + num(s.usage.total_tokens) + '</td><td>' + num(s.usage.cached_input_tokens) + '</td><td>' + esc(date(s.updatedAt)) + '</td></tr>').join('');
  const warnings = Object.entries({ '格式异常行': issues.invalidLines, '不可读项目': issues.unreadable, '未识别记录文件': issues.unsupported, '跳过继承累计量的旧分支': issues.legacyForks })
    .filter(([,n]) => n).map(([k,n]) => k + ' ' + n).join(' · ');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; base-uri 'none'; form-action 'none'">
<title>Codex Powertools · 用量面板</title>
<style>
:root{color-scheme:light dark;--ink:#202b29;--quiet:#52675f;--base:#f5f7f3;--paper:#fff;--line:#d8e1d9;--accent:#17755a}*{box-sizing:border-box}body{margin:0;background:var(--base);color:var(--ink);font:15px system-ui,sans-serif;font-variant-numeric:tabular-nums}main{max-width:1180px;margin:auto;padding:32px clamp(16px,4vw,60px) 64px}header{display:flex;justify-content:space-between;align-items:baseline;gap:12px;border-bottom:1px solid var(--line);padding-bottom:16px}header b{letter-spacing:-.04em;font-size:20px}small,span,p{color:var(--quiet)}h1{font-size:clamp(32px,6vw,58px);letter-spacing:-.06em;margin:36px 0 4px}h2{font-size:20px;margin:0 0 16px}.cards,.plots{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:22px}.metric,article,section{background:var(--paper);border:1px solid var(--line);border-radius:14px;padding:20px;min-width:0}.metric strong{display:block;font-size:clamp(18px,2.5vw,33px);margin-top:8px;overflow-wrap:anywhere}.plots{grid-template-columns:1.6fr 1fr;margin-bottom:18px}.bars{height:120px;display:flex;gap:5px;border-bottom:1px solid var(--line);margin:18px 0 8px}.bar{flex:1;display:flex;align-items:end;background:var(--base);border-radius:4px 4px 0 0}.bar i{width:100%;background:var(--accent);border-radius:4px 4px 0 0}.q,.axis{display:flex;justify-content:space-between;gap:10px}.q{margin-top:12px}progress{width:100%;accent-color:var(--accent)}.heat{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,11px);grid-auto-columns:minmax(5px,16px);gap:3px;margin:12px 0}.heat span{background:color-mix(in srgb,var(--accent) var(--strength),var(--line));border-radius:2px}.history{margin-bottom:18px}.scroll{overflow:auto}table{border-collapse:collapse;width:100%}th,td{text-align:right;white-space:nowrap;padding:12px 6px;border-top:1px solid var(--line)}th{font-size:13px;color:var(--quiet)}td:first-child,th:first-child{text-align:left}td:first-child{min-width:180px;white-space:normal;overflow-wrap:anywhere}summary{cursor:pointer;font-weight:600}code{user-select:all;font-size:12px}details p{font-size:13px}footer{margin-top:12px;color:var(--quiet)}@media(max-width:760px){.cards{grid-template-columns:1fr 1fr}.plots{grid-template-columns:1fr}header{flex-wrap:wrap}section{padding:12px}}@media(prefers-color-scheme:dark){:root{--ink:#e3eee8;--quiet:#afc1b6;--base:#131c18;--paper:#1b2822;--line:#34493d;--accent:#66ca9f}}
</style><main><header><b>Codex Powertools</b><small>本地快照　${esc(date(report.generatedAt))}</small></header>
<h1>用量概览</h1><span>${report.days ? '最近 ' + report.days + ' 个自然日' : '全部本地记录'}</span>
<div class="cards">${card('总 Tokens',num(t.total_tokens))}${card('输入 Tokens',num(t.input_tokens))}${card('输出 Tokens',num(t.output_tokens))}${card('输入缓存命中率',rate)}</div>
<div class="plots"><article><h2>每日用量</h2><small>近 ${length} 天 · 峰值 ${num(peak === 1 && !entries.some(e => e[1]) ? 0 : peak)} Tokens</small><div class="bars">${bars.join('')}</div><div class="axis"><small>${entries[0][0]}</small><small>${entries.at(-1)[0]}</small></div></article><article><h2>最近额度快照</h2>${quota ? [quota.primary,quota.secondary].filter(Boolean).map(quotaRow).join('') + '<p><small>' + esc(quota.limitId ?? '') + ' · 采样于 ' + esc(date(quota.at)) + '</small></p>' : '<p>本地记录尚无额度采样。</p>'}</article></div>
<article class="history"><h2>活动热力图</h2><small>${heatmap[0].key} 至 ${heatmap.at(-1).key} · 颜色越深，当日 Tokens 越多</small><div class="heat">${cells}</div></article>
<section><h2>会话 <small>${sessions.length}</small></h2>${rows ? '<div class="scroll"><table><thead><tr><th>会话 / 模型</th><th>总 Tokens</th><th>缓存输入</th><th>最近活动</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p>没有找到当前时间范围内的 rollout 会话。</p>'}</section>
${warnings ? '<footer>' + esc(warnings) + '</footer>' : ''}</main></html>`;
}
