import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { scan, localDay } from '../marketplace/plugins/powertools/history.mjs';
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
  view.innerHTML = report.template;
  const style = document.createElement('style');
  style.textContent = '[data-app-shell-workspace]:has(> #codex-powertools-report) > [data-app-shell-active-page]{display:none!important}';
  document.head.append(style);
  const entry = document.createElement('button');
  entry.id = 'codex-powertools-entry';
  entry.type = 'button';
  entry.title = name;
  entry.setAttribute('aria-label', name);
  entry.setAttribute('aria-controls', host.id);
  const icon = document.createElement('span');
  icon.setAttribute('aria-hidden', 'true');
  icon.style.cssText = 'display:inline-flex;height:17px;width:18px;align-items:flex-end;justify-content:center;gap:2px;color:inherit';
  for (const height of [7, 15, 11]) {
    const bar = document.createElement('i');
    bar.style.cssText = 'background:currentColor;border-radius:2px;width:4px;height:' + height + 'px';
    icon.append(bar);
  }
  entry.append(icon);
  entry.className = 'focus-visible:outline-2 hover:bg-token-list-hover';
  entry.style.cssText = 'display:flex;align-items:center;justify-content:center;flex:none;width:36px;height:36px;padding:0;color:var(--color-text-secondary,inherit);border:0;border-radius:8px;cursor:pointer;-webkit-app-region:no-drag';
  const $ = selector => view.querySelector(selector);
  const formatTime = t => new Date(t).toLocaleString('zh-CN', { hour12: false });
  const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });
  const localDate = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  function add(parent, tag, text, cls) {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    parent.append(el);
    return el;
  }
  function progress(parent, value, max, label) {
    const bar = add(parent, 'progress', '');
    bar.max = max || 1;
    bar.value = value;
    bar.setAttribute('aria-label', label);
  }
  function tile(title, value, detail, series) {
    const card = add($('.grid'), 'div', '', 'tile');
    add(card, 'h3', title);
    add(card, 'strong', value);
    add(card, 'small', detail);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 200 34');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS(ns, 'polyline');
    const peak = Math.max(1, ...series);
    line.setAttribute('points', series.map((n, i) => (i * 200 / (series.length - 1)) + ',' + (32 - 30 * n / peak)).join(' '));
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', '#78bdff');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    line.setAttribute('stroke-width', '2');
    svg.append(line);
    card.append(svg);
  }
  const colors = ['#303a47', '#1c4873', '#246398', '#3482bf', '#58a7db', '#94d2f4'];
  const scale = $('.scale');
  add(scale, 'span', '少');
  for (const color of colors) add(scale, 'i', '').style.backgroundColor = color;
  add(scale, 'span', '多');

  let selectedDay;
  function renderCalendar(daily, start, last) {
    const calendar = $('.calendar');
    calendar.replaceChildren();
    const metric = $('#metric').value;
    const unit = $('#metric').selectedOptions[0].text;
    const peak = Math.max(1, ...Array.from(daily.values(), day => day[metric]));
    if (!daily.has(selectedDay)) selectedDay = last;
    const offset = (start.getDay() + 6) % 7;
    let index = offset;
    let month;
    let selectedCell;
    function select(cell) {
      selectedCell?.setAttribute('aria-pressed', 'false');
      selectedCell = cell;
      selectedDay = cell.dataset.day;
      cell.setAttribute('aria-pressed', 'true');
      $('#activity-day').textContent = selectedDay;
      $('#activity-value').textContent = daily.get(selectedDay)[metric].toLocaleString('zh-CN') + ' ' + unit;
    }
    for (const [date, day] of daily) {
      const row = index % 7 + 1;
      const column = Math.floor(index / 7) + 1;
      const cell = add(calendar, 'button', '');
      cell.type = 'button';
      cell.dataset.day = date;
      cell.style.gridArea = row + ' / ' + column;
      const value = day[metric];
      const level = value ? Math.ceil(Math.sqrt(value / peak) * (colors.length - 1)) : 0;
      cell.style.setProperty('--cell', colors[level]);
      cell.title = date + ' · ' + value.toLocaleString('zh-CN') + ' ' + unit;
      cell.setAttribute('aria-label', cell.title);
      cell.setAttribute('aria-pressed', 'false');
      cell.onfocus = cell.onpointerenter = cell.onclick = () => select(cell);
      if (date === selectedDay) select(cell);
      const currentMonth = Number(date.slice(5, 7));
      // Label each week by its first in-range day; two adjacent months can share one column.
      if ((row === 1 || index === offset) && month !== currentMonth) {
        add(calendar, 'small', currentMonth + '月').style.gridColumn = column;
        month = currentMonth;
      }
      index++;
    }
  }
  function render() {
    const end = new Date(report.generatedAt);
    const period = $('#period').value;
    const days = period === 'today' ? 1 : period === 'week' ? (end.getDay() + 6) % 7 + 1 : 30;
    const start = new Date(end);
    start.setDate(end.getDate() - days + 1);
    const first = localDate(start);
    const last = localDate(end);
    $('#dates').textContent = first + ' — ' + last;
    const aggregates = () => ({ responses: 0, tokens: 0, cached: 0, input: 0, output: 0 });
    const totals = aggregates();
    const daily = new Map();
    for (let i = 0; i < days; i++) {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      daily.set(localDate(date), aggregates());
    }
    const hourly = Array.from({ length: 24 }, aggregates);
    const models = new Map();
    for (const b of report.buckets) {
      const day = daily.get(b.day);
      if (!day) continue;
      for (const stat of Object.keys(totals)) {
        totals[stat] += b[stat];
        day[stat] += b[stat];
        hourly[b.hour][stat] += b[stat];
      }
      models.set(b.model, (models.get(b.model) || 0) + b.tokens);
    }
    const series = days === 1 ? hourly : [...daily.values()];
    $('.grid').replaceChildren();
    tile('已记录响应', compact.format(totals.responses), '按响应 ID 去重', series.map(s => s.responses));
    tile('总 Tokens', compact.format(totals.tokens), '输入 ' + compact.format(totals.input) + ' · 输出 ' + compact.format(totals.output), series.map(s => s.tokens));
    const rate = s => s.input ? 100 * s.cached / s.input : 0;
    tile('输入缓存命中率', totals.input ? rate(totals).toFixed(1) + '%' : '—', compact.format(totals.cached) + ' 缓存 Tokens', series.map(rate));
    renderCalendar(daily, start, last);
    const list = $('#models .items');
    list.replaceChildren();
    for (const [model, tokens] of [...models].sort((a, b) => b[1] - a[1])) {
      const item = add(list, 'div', '', 'model');
      const row = add(item, 'div', '', 'row');
      add(row, 'b', model);
      add(row, 'span', compact.format(tokens) + ' Tokens');
      progress(item, tokens, totals.tokens, model);
    }
    if (!models.size) add(list, 'small', '这段时间没有模型用量记录。');
  }
  for (const w of [report.quota?.primary, report.quota?.secondary].filter(Boolean)) {
    const card = add($('#quota .items'), 'div', '', 'quota');
    const row = add(card, 'div', '', 'row');
    const period = w.minutes === 300 ? '5 小时额度' : w.minutes === 10080 ? '每周额度' : w.minutes ? w.minutes + ' 分钟额度' : '额度窗口';
    add(row, 'b', period);
    const remaining = Math.max(0, Math.min(100, 100 - w.used));
    add(row, 'strong', '剩余 ' + Number(remaining.toFixed(1)) + '%');
    progress(card, remaining, 100, period);
    if (w.resetsAt) add(card, 'time', '重置于 ' + formatTime(w.resetsAt * 1000));
  }
  if (report.quota) $('#sample').textContent = '采样于 ' + formatTime(report.quota.at);
  else add($('#quota .items'), 'small', '本机日志尚无额度采样。');
  $('footer').textContent = '本机日志快照 · ' + formatTime(report.generatedAt) + (report.partial ? ' · 部分记录已跳过' : '');
  function selectTab(tab) {
    for (const button of view.querySelectorAll('[data-tab]')) {
      const id = button.dataset.tab;
      button.setAttribute('aria-pressed', String(id === tab));
      $('#' + id).hidden = tab !== 'overview' && tab !== id;
    }
    $('.filters').hidden = tab === 'quota';
  }
  $('nav').onclick = event => {
    const tab = event.target.closest('[data-tab]')?.dataset.tab;
    if (tab) selectTab(tab);
  };
  $('#period').onchange = render;
  $('#metric').onchange = render;
  selectTab('overview');
  render();

  function open() {
    const workspace = entry.closest('[data-app-shell-workspace]');
    if (!workspace?.querySelector(':scope > [data-app-shell-active-page]')) return;
    workspace.append(host);
    entry.setAttribute('aria-current', 'page');
    $('h1').focus({ preventScroll: true });
  }
  function close() {
    host.remove();
    entry.removeAttribute('aria-current');
  }
  function leaveForNavigation(event) {
    if (!host.isConnected || entry.contains(event.target)) return;
    if (event.target.closest?.('[data-app-shell-left-panel-appearance] button,[data-app-shell-left-panel-appearance] a')) close();
  }
  entry.onclick = open;
  $('#back').onclick = () => { close(); entry.focus(); };
  view.addEventListener('keydown', event => {
    if (event.key === 'Escape' && event.target.tagName !== 'SELECT') { close(); entry.focus(); event.stopPropagation(); }
  });
  let frame = 0;
  function mount() {
    frame = 0;
    const rail = document.querySelector('[data-app-navigation-rail]');
    const anchor = rail?.querySelector('[data-sidebar-destination="builtin:sites"]')
      ?? rail?.querySelector('[data-sidebar-destination="builtin:pull-requests"]')
      ?? rail?.querySelector('[data-sidebar-destination="builtin:customize"]');
    if (!anchor) { entry.remove(); return; }
    if (anchor.nextElementSibling !== entry) anchor.after(entry);
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(mount); }
  document.addEventListener('click', leaveForNavigation, true);
  window.addEventListener('popstate', close);
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-sidebar-destination'] });
  mount();
  window[key] = {
    isOpen: () => host.isConnected,
    dispose() {
      observer.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener('click', leaveForNavigation, true);
      window.removeEventListener('popstate', close);
      style.remove();
      host.remove();
      entry.remove();
      delete window[key];
    }
  };
  if (reopen && entry.isConnected) open();
  return { mounted: entry.isConnected, visible: entry.getBoundingClientRect().width > 0 };
}

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, home: { type: 'string' }, remove: { type: 'boolean' } } });
  let report = null;
  if (!values.remove) {
    const buckets = new Map();
    const result = await scan({ days: 30, home: values.home, onUsage({ time, u, model, legacy }) {
      const date = new Date(time);
      const day = localDay(date);
      const hour = date.getHours();
      const key = JSON.stringify([day, hour, model]);
      const bucket = buckets.get(key) ?? { day, hour, model: model || '未知模型',
        tokens: 0, responses: 0, input: 0, output: 0, cached: 0 };
      bucket.tokens += u.total_tokens;
      bucket.responses += legacy ? 0 : 1;
      bucket.input += u.input_tokens;
      bucket.output += u.output_tokens;
      bucket.cached += u.cached_input_tokens;
      buckets.set(key, bucket);
    } });
    report = { quota: result.quota, generatedAt: result.generatedAt, buckets: [...buckets.values()],
      partial: Object.values(result.issues).some(Boolean),
      template: await readFile(new URL('./overview.html', import.meta.url), 'utf8') };

  }
  for (const result of await runOnCodexPages(values.port, installSidebar, report)) {
    if (values.remove) console.log(result.removed ? '已移除侧栏入口和报表' : '此页面未挂载入口');
    else console.log(result.visible ? 'Codex Powertools 入口已显示' : '等待可见侧栏');
  }
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
