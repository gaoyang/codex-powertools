import { parseArgs } from 'node:util';
import { scan } from '../marketplace/plugins/powertools/history.mjs';
import { runOnCodexPages } from './cdp.mjs';

// Runs in the Codex renderer. Pass only the aggregate fields displayed by the report.
function installSidebar(report) {
  const key = Symbol.for('codex-powertools.sidebar');
  const previous = window[key];
  if (!report) {
    previous?.dispose();
    return { removed: Boolean(previous) };
  }
  const reopen = previous?.isOpen();
  previous?.dispose();

  const name = 'Codex Powertools';
  const host = document.createElement('div');
  host.id = 'codex-powertools-report';
  const view = host.attachShadow({ mode: 'open' });
  view.innerHTML = `<style>
    :host{color-scheme:inherit}*{box-sizing:border-box}
    dialog{width:min(560px,calc(100vw - 32px));max-height:85vh;margin:auto;border:1px solid color-mix(in srgb,CanvasText 18%,transparent);border-radius:18px;padding:24px;background:Canvas;color:CanvasText;font:14px/1.45 system-ui,sans-serif;box-shadow:0 20px 80px #0003}
    dialog::backdrop{background:#12181c66}header,.row{display:flex;justify-content:space-between;align-items:center;gap:12px}
    h1{font-size:24px;margin:2px 0 0}h2{font-size:16px;margin:22px 0 10px}
    button{color:inherit;background:transparent;font:inherit;border:1px solid #8887;border-radius:8px;padding:5px 12px;cursor:pointer}
    small,time{opacity:.75}.window{padding:14px 0;border-bottom:1px solid #8884}.window strong{font-size:21px}
    progress{width:100%;height:9px;accent-color:#159b83;display:block;margin:9px 0}
    dl{margin:0;display:grid;grid-template-columns:1fr auto;gap:7px}dd{margin:0;font-variant-numeric:tabular-nums}
    footer{margin-top:20px;font-size:12px;opacity:.75}
  </style><dialog aria-labelledby="title"><header><div><small>Codex Powertools</small><h1 id="title">额度报表</h1></div><button type="button">关闭</button></header>
    <div id="windows"></div><h2>近 7 天本机用量</h2><dl></dl><footer></footer></dialog>`;
  const dialog = view.querySelector('dialog');
  const entry = document.createElement('button');
  entry.id = 'codex-powertools-entry';
  entry.type = 'button';
  entry.title = name;
  entry.setAttribute('aria-label', name);
  entry.setAttribute('aria-haspopup', 'dialog');
  const icon = document.createElement('span');
  icon.setAttribute('aria-hidden', 'true');
  icon.style.cssText = 'display:inline-flex;height:17px;width:18px;align-items:flex-end;justify-content:center;gap:2px;color:inherit';
  for (const height of [7, 15, 11]) {
    const bar = document.createElement('i');
    bar.style.cssText = 'background:currentColor;border-radius:2px;width:4px;height:' + height + 'px';
    icon.append(bar);
  }
  const label = document.createElement('span');
  label.textContent = name;
  entry.append(icon, label);
  entry.onclick = () => { if (!dialog.open) dialog.showModal(); };
  view.querySelector('button').onclick = () => dialog.close();
  dialog.onclose = () => entry.focus({ preventScroll: true });

  function add(parent, tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  const formatTime = t => new Date(t).toLocaleString('zh-CN', { hour12: false });
  const windows = view.querySelector('#windows');
  for (const w of [report.quota?.primary, report.quota?.secondary].filter(Boolean)) {
    const card = add(windows, 'section', '');
    card.className = 'window';
    const row = add(card, 'div', '');
    row.className = 'row';
    const period = w.minutes === 300 ? '5 小时额度' : w.minutes === 10080 ? '每周额度' : w.minutes ? w.minutes + ' 分钟额度' : '额度窗口';
    add(row, 'b', period);
    const remaining = Math.max(0, Math.min(100, 100 - w.used));
    add(row, 'strong', '剩余 ' + Number(remaining.toFixed(1)) + '%');
    const progress = document.createElement('progress');
    progress.setAttribute('aria-label', period + '剩余');
    progress.max = 100;
    progress.value = remaining;
    card.append(progress);
    add(card, 'small', '采样时已用 ' + w.used + '%' + (w.resetsAt ? ' · 重置时间 ' + formatTime(w.resetsAt * 1000) : ''));
  }
  if (!windows.children.length) add(windows, 'p', '本机日志尚无额度采样。');
  const list = view.querySelector('dl');
  for (const [k, v] of [['总 Tokens', report.total.toLocaleString('zh-CN')], ['输入缓存命中率', report.cache], ['活跃会话', report.sessions]]) {
    add(list, 'dt', k);
    add(list, 'dd', v);
  }
  view.querySelector('footer').textContent = (report.quota ? '额度采样于 ' + formatTime(report.quota.at) + ' · ' : '') +
    '报表生成于 ' + formatTime(report.generatedAt) + (report.partial ? ' · 部分记录已跳过' : '');

  let frame = 0;
  let sidebar;
  const resize = new ResizeObserver(schedule);
  function mount() {
    frame = 0;
    const panel = document.querySelector('[data-sidebar-navigation-root] [data-slate-sidebar-content]');
    if (sidebar !== panel) {
      resize.disconnect();
      sidebar = panel;
      if (panel) resize.observe(panel);
    }
    const wide = panel && panel.getBoundingClientRect().width > 140 && panel.checkVisibility() &&
      panel.getBoundingClientRect().right > 100 && !panel.closest('[inert],[aria-hidden="true"]');
    const rail = document.querySelector('[data-app-navigation-rail] [data-sidebar-destination="builtin:space"]');
    const parent = wide ? panel : rail?.parentElement;
    if (!parent) { entry.remove(); return; }
    if (entry.parentElement === parent) return;
    entry.className = 'focus-visible:outline-2 hover:bg-token-list-hover';
    entry.style.cssText = 'display:flex;align-items:center;gap:9px;flex:none;color:inherit;background-color:transparent;border:0;border-radius:8px;cursor:pointer;font:inherit;-webkit-app-region:no-drag;' +
      (wide ? 'margin:4px 8px 8px;padding:8px 10px;text-align:left' : 'width:36px;height:36px;justify-content:center');
    label.hidden = !wide;
    if (wide) parent.append(entry);
    else rail.after(entry);
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(mount); }
  document.body.append(host);
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-app-shell-sidebar-open'] });
  mount();
  window[key] = {
    isOpen: () => dialog.open,
    dispose() {
      observer.disconnect();
      resize.disconnect();
      cancelAnimationFrame(frame);
      if (dialog.open) dialog.close();
      host.remove();
      entry.remove();
      delete window[key];
    }
  };
  if (reopen && entry.isConnected) dialog.showModal();
  return { mounted: entry.isConnected, visible: entry.getBoundingClientRect().width > 0 };
}

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, home: { type: 'string' }, remove: { type: 'boolean' } } });
  let report = null;
  if (!values.remove) {
    const { quota, totals, sessions, generatedAt, issues } = await scan({ days: 7, home: values.home });
    report = { quota, generatedAt, total: totals.total_tokens, sessions: sessions.length,
      partial: Object.values(issues).some(Boolean),
      cache: totals.input_tokens ? (100 * totals.cached_input_tokens / totals.input_tokens).toFixed(1) + '%' : '—' };
  }
  for (const result of await runOnCodexPages(values.port, installSidebar, report)) {
    if (values.remove) console.log(result.removed ? '已移除侧栏入口和报表' : '此页面未挂载入口');
    else console.log(result.visible ? 'Codex Powertools 入口已显示' : '等待可见侧栏');
  }
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
