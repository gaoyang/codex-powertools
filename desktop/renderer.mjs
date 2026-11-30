// All injected functions are bundled from this repository by the local launcher.
export function installSidebar(payload, installRecords, installAppearance, mountComposer, createProgram) {
  const key = Symbol.for('codex-powertools.sidebar');
  const previous = window[key];
  if (!payload) {
    previous?.dispose();
    return { removed: Boolean(previous) };
  }
  let { report } = payload;
  if (previous?.instance === payload.instance) {
    previous.update(report);
    return { mounted: true, visible: previous.visible() };
  }
  const reopen = previous?.isOpen();
  previous?.dispose();

  const name = 'Codex Powertools';
  const host = document.createElement('div');
  host.id = 'codex-powertools-report';
  const view = host.attachShadow({ mode: 'open' });
  view.innerHTML = payload.template;
  const style = document.createElement('style');
  style.textContent = '[data-app-shell-workspace]:has(> #codex-powertools-report) > [data-app-shell-active-page]{display:none!important}';
  document.head.append(style);
  const entry = document.createElement('button');
  entry.id = 'codex-powertools-entry';
  entry.type = 'button';
  entry.title = name;
  entry.setAttribute('aria-label', name);
  entry.setAttribute('aria-controls', host.id);
  // Keep rail, header and metric glyphs on the same 24-unit stroke grid.
  function glyph(path) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: 20, height: 20,
      fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round',
      'stroke-linejoin': 'round', 'aria-hidden': true })) svg.setAttribute(key, value);
    const line = document.createElementNS(ns, 'path');
    line.setAttribute('d', path);
    svg.append(line);
    return svg;
  }
  const gauge = 'M4.1 17.7a9 9 0 1 1 15.8 0 M6.5 17.7h11 M12 13l4-5 M5.5 12h1.3 M12 5.5v1.3';
  entry.append(glyph(gauge));
  view.querySelector('.brand-icon').append(glyph(gauge));
  style.textContent += '#codex-powertools-entry[aria-current="page"]{background:rgba(92,149,255,.16);color:#79aaff!important}';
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
  function tile(title, value, detail, series, path, accent) {
    const card = add($('.grid'), 'div', '', 'tile');
    card.style.setProperty('--tone', accent);
    const head = add(card, 'div', '', 'tile-head');
    add(head, 'h3', title);
    add(head, 'span', '', 'glyph').append(glyph(path));
    add(card, 'strong', value);
    add(card, 'small', detail);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.classList.add('spark');
    svg.setAttribute('viewBox', '0 0 200 34');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const peak = Math.max(1, ...series.filter(Number.isFinite));
    // A cache ratio has no value in intervals without input. Break the line there.
    let segment = [];
    function drawSegment() {
      if (!segment.length) return;
      const points = segment.map(([x, y]) => x + ',' + y).join(' ');
      if (segment.length === 1) {
        const dot = document.createElementNS(ns, 'circle');
        dot.setAttribute('cx', segment[0][0]);
        dot.setAttribute('cy', segment[0][1]);
        dot.setAttribute('r', '1.8');
        dot.setAttribute('fill', 'var(--tone)');
        svg.append(dot);
      } else {
        const fill = document.createElementNS(ns, 'polygon');
        fill.setAttribute('points', segment[0][0] + ',34 ' + points + ' ' + segment.at(-1)[0] + ',34');
        fill.setAttribute('fill', 'var(--tone)');
        fill.setAttribute('opacity', '0.09');
        const line = document.createElementNS(ns, 'polyline');
        line.setAttribute('points', points);
        line.setAttribute('fill', 'none');
        line.setAttribute('stroke', 'var(--tone)');
        line.setAttribute('vector-effect', 'non-scaling-stroke');
        line.setAttribute('stroke-width', '2');
        svg.append(fill, line);
      }
      segment = [];
    }
    series.forEach((n, i) => {
      if (Number.isFinite(n)) segment.push([1 + i * 198 / Math.max(1, series.length - 1), 32 - 30 * n / peak]);
      else drawSegment();
    });
    drawSegment();
    card.append(svg);
  }
  const colors = ['var(--raised)', ...[20, 40, 60, 80, 100].map(p => 'color-mix(in srgb,var(--blue) '+p+'%,var(--raised))')];
  const scale = $('.scale');
  add(scale, 'span', '少');
  for (const color of colors) add(scale, 'i', '').style.backgroundColor = color;
  add(scale, 'span', '多');

  let lastPeriod, selectedIndex;
  function renderCalendar(id, cells, snapshot) {
    const calendar = $('.calendar');
    const axis = $('.heat-axis');
    calendar.replaceChildren();
    axis.replaceChildren();
    const week = id === 'week' || id === 'quotaWeek';
    const month = id === 'month';
    const columns = week ? 24 : Math.ceil(cells.length / 6);
    const step = week ? '1 小时' : month ? '4 小时' : '10 分钟';
    $('#granularity').textContent = '每格 ' + step;
    calendar.parentElement.style.setProperty('--columns', columns);
    const metric = $('#metric').value;
    const unit = $('#metric').selectedOptions[0].text;
    const peak = Math.max(1, ...cells.map(c => c[metric]));
    if (lastPeriod !== id) {
      selectedIndex = cells.findLastIndex(c => c.start <= snapshot && c.end > c.start);
      lastPeriod = id;
    }
    let active;
    function select(button, i) {
      active?.setAttribute('aria-pressed', 'false');
      active = button;
      selectedIndex = i;
      button.setAttribute('aria-pressed', 'true');
      $('#activity-day').textContent = button.dataset.interval;
      $('#activity-value').textContent = button.dataset.future === 'true' ? '尚未到达' : cells[i][metric].toLocaleString('zh-CN') + ' ' + unit;
    }
    const clock = t => new Date(t).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', ...(id === 'rolling' ? { second: '2-digit' } : {}) });
    cells.forEach((c, i) => {
      const column = week ? i % 24 : Math.floor(i / 6);
      const row = week ? Math.floor(i / 24) : i % 6;
      const button = add(calendar, 'button', '');
      button.type = 'button';
      button.style.gridArea = (row + 1) + ' / ' + (column + 1);
      const startDate = localDate(new Date(c.start));
      const endDate = localDate(new Date(c.end));
      button.dataset.interval = startDate + ' ' + clock(c.start) + ' – ' + (endDate === startDate ? '' : endDate + ' ') + clock(c.end);
      const future = c.start > snapshot;
      button.dataset.future = String(future);
      const n = c[metric];
      const level = n ? Math.ceil(Math.sqrt(n / peak) * (colors.length - 1)) : 0;
      button.style.setProperty('--cell', colors[level]);
      button.title = button.dataset.interval + ' · ' + (future ? '尚未到达' : n.toLocaleString('zh-CN') + ' ' + unit);
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-pressed', 'false');
      button.onclick = button.onfocus = button.onpointerenter = () => select(button, i);
      if (i === selectedIndex) select(button, i);
      if (row === 0 && (column % (month ? 5 : 4) === 0 || column === columns - 1)) {
        const tick = month ? (column + 1) + '日' : clock(c.start).slice(0, 5);
        add(axis, 'small', tick).style.gridColumn = column + 1;
      }
    });
    const labels = $('.heat-rows');
    labels.replaceChildren();
    const rowLabels = id === 'quotaWeek' ? cells.filter((_,i) => i % 24 === 0).map(c => new Date(c.start).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'}))
      : week ? [...'一二三四五六日'].map(d => '周' + d)
      : month ? ['00时','04时','08时','12时','16时','20时'] : ['+00分','+10分','+20分','+30分','+40分','+50分'];
    for (const label of rowLabels) add(labels, 'small', label);
  }
  const quotaOption = $('#period option[value="quotaWeek"]');
  function updatePeriods(initial = false) {
    quotaOption.hidden = !report.periods.quotaWeek;
    if (initial && !quotaOption.hidden) $('#period').value = 'quotaWeek';
    if (quotaOption.hidden && $('#period').value === 'quotaWeek') $('#period').value = 'week';
  }
  updatePeriods(true);
  function render() {
    const period = $('#period').value;
    const { cells, totals, models, projects, modelStats } = report.periods[period];
    const start = cells[0].start, end = cells.at(-1).end;
    $('#dates').textContent = ['rolling','quotaWeek'].includes(period) ? formatTime(start) + ' — ' + formatTime(end)
      : localDate(new Date(start)) + ' — ' + localDate(new Date(end - 1));
    const snapshot = Date.parse(report.generatedAt);
    const series = cells.filter(c => c.start <= snapshot);
    $('.grid').replaceChildren();
    tile('已记录响应', compact.format(totals.responses), '按响应 ID 去重', series.map(s => s.responses), 'M3 8h15m-4-4 4 4-4 4 M21 16H6m4 4-4-4 4-4', 'var(--blue)');
    tile('总 Tokens', compact.format(totals.tokens), '输入 ' + compact.format(totals.input) + ' · 输出 ' + compact.format(totals.output), series.map(s => s.tokens), 'm12 3 9 5-9 5-9-5 9-5z M3 12l9 5 9-5 M3 16l9 5 9-5', 'var(--violet)');
    const rate = s => s.input ? 100 * s.cached / s.input : null;
    tile('输入缓存命中率', totals.input ? rate(totals).toFixed(1) + '%' : '—', compact.format(totals.cached) + ' 缓存 Tokens', series.map(rate), 'M19 8a8 8 0 0 0-13-2L3 9m0-5v5h5 M5 16a8 8 0 0 0 13 2l3-3m0 5v-5h-5', 'var(--mint)');
    renderCalendar(period, cells, snapshot);
    const list = $('#models .items');
    list.replaceChildren();
    const palette = ['#629aff', '#9d89ef', '#42bcab', '#f3b768', '#ce83ab'];
    const ring = $('#model-ring');
    ring.hidden = !totals.tokens;
    ring.querySelector('strong').textContent = compact.format(totals.tokens);
    let percent = 0;
    const stops = [];
    for (const [index, [model, tokens]] of models.entries()) {
      const color = palette[index % palette.length];
      const start = percent;
      percent += totals.tokens ? tokens / totals.tokens * 100 : 0;
      stops.push(color + ' ' + start + '% ' + percent + '%');
      const item = add(list, 'div', '', 'model');
      const row = add(item, 'div', '', 'row');
      add(row, 'b', model).style.setProperty('--dot', color);
      add(row, 'span', compact.format(tokens) + ' Tokens');
      add(item, 'small', ((percent - start).toFixed(1)) + '%');
    }
    ring.style.backgroundImage = stops.length ? 'conic-gradient(' + stops.join(',') + ')' : '';
    if (!models.length) add(list, 'small', '这段时间没有模型用量记录。');
    const projectList = $('#project-usage .items');
    projectList.replaceChildren();
    for (const [name, stats] of projects) {
      const item = add(projectList,'div','','project');
      const row = add(item,'div','','row');
      add(row,'span',name);
      add(row,'small',compact.format(stats.tokens) + ' Tokens');
      const bar = add(item,'progress','');
      bar.max = totals.tokens || 1;
      bar.value = stats.tokens;
      bar.setAttribute('aria-label',name + ' Token 占比');
    }
    if (!projects.length) add(projectList,'small','这段时间没有项目用量记录。');
    const body = $('#model-stats tbody');
    body.replaceChildren();
    for (const [name, stats] of modelStats) {
      const row = add(body,'tr','');
      add(row,'td',name);
      for (const n of [stats.responses, compact.format(stats.input), stats.input ? rate(stats).toFixed(1)+'%' : '—',
        compact.format(stats.output), compact.format(stats.tokens)]) add(row,'td',n,'numeric');
    }
    $('#model-stats').hidden = !modelStats.length;
  }
  $('#back').append(glyph('m10 6-6 6 6 6 M4 12h15'));
  $('.search').prepend(glyph('M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0'));
  const records = installRecords(view,report);
  const appearance = installAppearance(view,payload.beamCss,report.quota,mountComposer,createProgram);
  let tab = 'overview';
  function selectTab(next) {
    if (tab !== next) host.scrollTop = 0;
    tab = next;
    for (const button of view.querySelectorAll('[data-tab]')) {
      const selected = button.dataset.tab === tab;
      button.setAttribute('aria-pressed',String(selected));
      $('#' + button.dataset.tab).hidden = !selected;
    }
    if (tab === 'overview') render();
    if (tab === 'requests') records.requests();
    if (tab === 'quota') records.quotas();
    $('footer').textContent = tab === 'settings' ? '' : '本机日志快照 · ' + formatTime(report.generatedAt) + (report.partial ? ' · 部分记录已跳过' : '');
    appearance.sync();
  }
  $('nav').onclick = event => {
    const tab = event.target.closest('[data-tab]')?.dataset.tab;
    if (tab) selectTab(tab);
  };
  $('#period').onchange = render;
  $('#metric').onchange = render;
  selectTab('overview');

  function open() {
    const workspace = entry.closest('[data-app-shell-workspace]');
    if (!workspace?.querySelector(':scope > [data-app-shell-active-page]')) return;
    workspace.append(host);
    appearance.sync();
    entry.setAttribute('aria-current', 'page');
    $('h1').focus({ preventScroll: true });
  }
  function close() {
    host.remove();
    appearance.sync();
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
    appearance.sync();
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
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-sidebar-destination','aria-label','role','data-app-action-sidebar-thread-active','class'] });
  observer.observe(document.documentElement,{ attributes:true, attributeFilter:['class','style','data-theme'] });
  mount();
  window[key] = {
    instance: payload.instance,
    visible: () => entry.getBoundingClientRect().width > 0,
    update(next) {
      report = next;
      updatePeriods();
      records.update(next);
      appearance.setQuota(next.quota);
      selectTab(tab);
    },
    isOpen: () => host.isConnected,
    dispose() {
      observer.disconnect();
      appearance.dispose();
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

