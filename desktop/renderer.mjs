// All injected functions are bundled from this repository by the local launcher.
export function installSidebar(payload, installRecords, installAppearance, mountComposer, createProgram, customPeriod, presetDateRange, installI18n, installLiveQuota, mountParticles, mountBuddy, installUpdateControls, installUpdateToast, installQuotaRing, installAgyMentions, installTurnPanel, mountEntry) {
  const key = Symbol.for('codex-powertools.sidebar');
  const previous = window[key];
  if (!payload) {
    previous?.dispose();
    return { removed: Boolean(previous) };
  }
  const previousReports = payload.pendingReport ? previous?.reports?.() : null;
  const reuseReport = previousReports?.report ? { ...payload.report, ...previousReports.report } : null;
  const reuseCurrent = previousReports?.currentReport
    ? { ...(payload.currentReport ?? payload.report), ...previousReports.currentReport }
    : reuseReport;
  let report = reuseReport ?? payload.report;
  let currentReport = reuseCurrent ?? payload.currentReport ?? report;
  if (previous?.instance === payload.instance) {
    previous.syncLocale?.(payload.codexLocale);
    previous.syncCodexMentions?.(payload.codexMentions);
    if (!payload.pendingReport) previous.update(report, currentReport);
    const action = previous.syncUpdates?.(payload.updates);
    return { mounted: true, visible: previous.visible(), cycle: previous.syncCycle(payload.cycleResult), action };
  }
  const reopen = previous?.isOpen();
  const state = previous?.state?.();

  const i18n = typeof installI18n === 'function'
    ? installI18n(payload.messages, payload.codexLocale)
    : {
      locale: 'zh-CN', intlLocale: 'zh-CN', preference: 'auto',
      t: k => k, translateUpdateMessage: info => info?.message || '',
      applyDom() {}, sync: () => false, setHostLocale: () => false,
      setPreference: () => ({ saved: true, changed: false }),
      subscribe: () => () => {}, dispose() {}
    };
  const t = (k, params) => i18n.t(k, params);

  const name = 'Codex Powertools';
  const host = document.createElement('div');
  host.id = 'codex-powertools-report';
  host.lang = i18n.locale;
  const view = host.attachShadow({ mode: 'open' });
  view.innerHTML = payload.template;
  // Local chats can share a workspace frame whose active page is nested inside it.
  const workspacePage = ':is([data-app-shell-active-page], [data-app-shell-shared-local-frame])';
  const style = document.createElement('style');
  style.textContent = `
    [data-app-shell-workspace]:has(> #codex-powertools-report) > ${workspacePage}{display:none!important}
    #codex-powertools-entry{-webkit-app-region:no-drag;display:flex;align-items:center;justify-content:center}
    #codex-powertools-entry:not([data-menu-row],[data-variant]){
      flex:none;width:36px;height:36px;
      padding:0;color:var(--color-text-secondary,inherit);border:0;border-radius:8px;cursor:pointer
    }
    #codex-powertools-entry:not([data-menu-row],[data-variant],[aria-current="page"]):is(:hover,:focus-visible){
      background:var(--color-token-list-hover-background,rgba(128,128,128,.1));color:var(--color-text-primary,inherit)
    }
    #codex-powertools-entry:not([data-menu-row],[data-variant]):focus-visible{
      outline:2px solid var(--color-token-focus-border,#367ff5);outline-offset:2px
    }
    #codex-powertools-entry[data-menu-row]{justify-content:flex-start;width:100%;min-height:var(--height-token-row,30px)}
    #codex-powertools-entry[data-menu-row] .entry-icon svg{width:var(--control-icon-size-xs,16px);height:var(--control-icon-size-xs,16px)}
    #codex-powertools-entry[data-menu-row][aria-current="page"]{background:var(--color-token-list-hover-background,rgba(128,128,128,.12));font-weight:500}
    #codex-powertools-entry:not([data-menu-row])[aria-current="page"]{background:rgba(92,149,255,.16);color:#79aaff!important}
    #codex-powertools-entry .entry-icon{position:relative;display:inline-flex}
    #cpt-active-threads{margin-block-start:calc(var(--height-token-row,30px) / 2);width:100%;min-width:0;max-height:30vh;overflow:auto;overscroll-behavior:contain;-webkit-app-region:no-drag}
    #cpt-active-threads button{display:flex;align-items:center;gap:8px;width:100%;min-height:var(--height-token-row,30px);padding:0 8px;border-radius:8px;text-align:start}
    #cpt-active-threads button:is(:hover,:focus-visible,[aria-current="page"]){background:var(--color-token-list-hover-background,rgba(128,128,128,.12))}
    #cpt-active-threads .cpt-thread-title{display:flex;flex:1;min-width:0;overflow:hidden;white-space:nowrap}
    #cpt-active-threads .cpt-thread-title>span{flex:none;width:max-content;max-width:none}
    #cpt-active-threads .cpt-thread-title[data-overflow]{mask-image:linear-gradient(to right,#000 calc(100% - 12px),transparent)}
    #cpt-active-threads .cpt-thread-title[data-overflow]:dir(rtl){mask-image:linear-gradient(to left,#000 calc(100% - 12px),transparent)}
    #cpt-active-threads .cpt-thread-badge:not([hidden]){flex:none;max-width:36%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:999px;padding:1px 6px;font-size:.82em;color:var(--color-text-accent,#4285f4);background:color-mix(in srgb,currentColor 12%,transparent)}
    #cpt-active-threads .cpt-thread-badge[data-approval]:not([hidden]){color:var(--color-chart-green,#16a34a);background:color-mix(in srgb,currentColor 20%,transparent)}
    #cpt-active-threads .cpt-thread-badge[data-unread]:not([hidden]){width:7px;height:7px;padding:0;font-size:0;background:var(--color-unread,var(--color-text-info,#4285f4))}
    #cpt-active-threads .cpt-thread-badge:not([hidden],[data-unread])+.cpt-thread-project{max-width:28%}
    #cpt-active-threads .cpt-thread-project:not([hidden]){display:flex;max-width:42%;font-size:.85em;white-space:nowrap}
    #cpt-active-threads .cpt-thread-project>span:first-child{overflow:hidden;text-overflow:ellipsis}
    #cpt-active-threads .cpt-thread-project>span:last-child{flex:none}
    #codex-powertools-menu-row{position:relative;min-width:0;width:100%}
    #codex-powertools-entry[data-menu-row][data-update-ready]{padding-inline-end:56px}
    #codex-powertools-new{
      -webkit-app-region:no-drag;position:absolute;inset-inline-end:10px;top:50%;transform:translateY(-50%);
      border:1px solid color-mix(in srgb,currentColor 26%,transparent);border-radius:999px;padding:0 7px;min-width:39px;
      color:light-dark(#135cc9,#5496ff);background:color-mix(in srgb,currentColor 11%,transparent);
      font:600 11px/16px Inter,-apple-system,BlinkMacSystemFont,sans-serif;cursor:pointer
    }
    #codex-powertools-new[hidden]{display:none}
    #codex-powertools-new:enabled:is(:hover,:focus-visible){background:#246be5;color:#fff;border-color:#246be5}
    #codex-powertools-new:disabled{cursor:progress}
    #codex-powertools-entry:not([data-menu-row])[data-update-ready] .entry-icon::after{content:"";position:absolute;right:-3px;top:-3px;width:6px;height:6px;border-radius:50%;background:var(--color-text-accent,#589afa);pointer-events:none}
    #codex-powertools-entry-tip{
      position:fixed;z-index:60;pointer-events:none;white-space:nowrap;
      background:var(--tooltip-background-color,light-dark(#1a1c1f,#fff));
      color:var(--tooltip-text-color,light-dark(#fff,#1a1c1f));
      border:1px solid var(--tooltip-border-color,transparent);
      border-radius:var(--tooltip-border-radius,16px);corner-shape:var(--tooltip-corner-shape,round);
      box-shadow:var(--tooltip-box-shadow,0 8px 18px #0f172a33);
      padding:var(--tooltip-padding-block,5px) var(--tooltip-padding-inline,12px);
      font-size:var(--tooltip-font-size,13px);font-weight:var(--tooltip-font-weight,430);
      line-height:var(--tooltip-line-height,18px);letter-spacing:var(--tooltip-letter-spacing,-.15px)
    }
  `;
  const entry = document.createElement('button');
  entry.id = 'codex-powertools-entry';
  entry.type = 'button';
  entry.setAttribute('aria-label', name);
  entry.setAttribute('aria-controls', host.id);
  const menuRow = document.createElement('div');
  menuRow.id = 'codex-powertools-menu-row';
  const badge = document.createElement('button');
  badge.id = 'codex-powertools-new';
  badge.type = 'button';
  badge.hidden = true;
  menuRow.append(entry, badge);
  const tip = document.createElement('div');
  tip.id = entry.id + '-tip';
  tip.setAttribute('role', 'tooltip');
  tip.textContent = name;
  let tipTimer;
  function showTip(control) {
    clearTimeout(tipTimer);
    if (!entry.isConnected || (entry.hasAttribute('data-menu-row') && !entry.hasAttribute('data-update-ready'))) return;
    tip.textContent = control.getAttribute('aria-label');
    if (!tip.isConnected) document.body.append(tip);
    const rect = entry.getBoundingClientRect();
    const height = tip.offsetHeight;
    const top = rect.top + (rect.height - height) / 2;
    tip.style.left = Math.max(0, Math.min(rect.right + 4, innerWidth - tip.offsetWidth - 4)) + 'px';
    tip.style.top = Math.max(0, Math.min(top, innerHeight - height)) + 'px';
    control.setAttribute('aria-describedby', tip.id);
  }
  function hideTip() {
    clearTimeout(tipTimer);
    tip.remove();
    entry.removeAttribute('aria-describedby');
    badge.removeAttribute('aria-describedby');
  }
  function dismissTip(event) {
    if (event.key === 'Escape') hideTip();
  }
  for (const control of [entry, badge]) {
    control.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') tipTimer = setTimeout(() => showTip(control), 250);
    });
    control.addEventListener('pointerleave', hideTip);
    control.addEventListener('focus', () => { if (control.matches(':focus-visible')) showTip(control); });
    control.addEventListener('blur', hideTip);
  }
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
  const entryIcon = document.createElement('span');
  entryIcon.className = 'entry-icon';
  entryIcon.append(glyph(gauge));
  const label = document.createElement('span');
  label.className = 'text-fade-truncate';
  label.textContent = 'Powertools';
  const row = document.createElement('span');
  row.className = 'flex min-w-0 flex-1 items-center gap-nav-row-content text-base';
  view.querySelector('.brand-icon').append(glyph(gauge));
  const $ = selector => view.querySelector(selector);
  let currentUpdate = payload.updates;
  let versionMode = state?.versionMode === 'commit' ? 'commit' : 'version';
  const buildVersion = payload.build?.version ?? '';
  const buildCommit = payload.build?.commit ?? '';
  function renderVersion(info) {
    const version = info?.version || buildVersion;
    const commit = info?.commit || buildCommit;
    const label = $('#update-version');
    if (!label) return;
    const showCommit = versionMode === 'commit' && Boolean(commit);
    label.textContent = showCommit ? commit : (version ? 'v' + version : '—');
    const targetEl = $('#update-target');
    if (targetEl) {
      const hasTarget = Boolean(info?.target);
      targetEl.hidden = !hasTarget;
      targetEl.textContent = hasTarget
        ? ' → v' + info.target + (info.size ? ' · ' + Math.ceil(info.size / 1024) + ' KB' : '')
        : '';
    }
  }
  const versionLabel = $('#update-version');
  if (versionLabel) {
    let clicks = 0, lastClick = 0;
    versionLabel.onclick = () => {
      const commit = currentUpdate?.commit || buildCommit;
      if (!commit) return;
      const now = Date.now();
      clicks = now - lastClick <= 500 ? clicks + 1 : 1;
      lastClick = now;
      if (clicks < 3) return;
      clicks = 0;
      versionMode = versionMode === 'commit' ? 'version' : 'commit';
      renderVersion(currentUpdate);
    };
  }
  const controls = installUpdateControls($, i18n, badge, showUpdate);
  badge.addEventListener('click', hideTip);
  const toast = document.createElement('div');
  const notice = toast.attachShadow({ mode: 'open' });
  notice.append($('#update-toast').content.cloneNode(true));
  notice.querySelector('.icon').append(glyph(gauge));
  function showUpdate(apply) {
    if (!host.isConnected) open();
    if (!host.isConnected) return false;
    selectTab('settings');
    $('#software-update').scrollIntoView({ block: 'center' });
    const action = $('#update-action');
    action.focus({ preventScroll: true });
    if (apply) action.click();
    return true;
  }
  const syncToast = installUpdateToast(toast, i18n, showUpdate);
  function syncUpdates(info, force = false) {
    currentUpdate = info;
    if (!info && !buildVersion && !buildCommit) return;
    $('#software-update').hidden = false;
    renderVersion(info);
    entry.toggleAttribute('data-update-ready', Boolean(info?.target));
    entry.setAttribute('aria-label', info?.target ? t('entry.updateReady') : name);
    const command = controls(info, force);
    if (tip.isConnected) {
      const control = badge.hasAttribute('aria-describedby') ? badge : entry;
      if (badge.hidden && entry.hasAttribute('data-menu-row')) hideTip();
      else if (tip.textContent !== control.getAttribute('aria-label')) showTip(control);
    }
    syncToast(info, entry.isConnected && !(host.isConnected && tab === 'settings'), $('#update-action').disabled);
    return command;
  }

  const formatTime = value => i18n.locale === 'en' ? i18n.formatNumericDate(value)
    : new Date(value).toLocaleString(i18n.intlLocale, { hour12: false });
  const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });
  const localDate = d => [String(d.getFullYear()).padStart(4, '0'), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const displayModel = m => (!m || m === '未知模型') ? t('common.unknownModel') : m;
  const displayProject = p => (!p || p === '未知项目') ? t('common.unknownProject') : p;
  function add(parent, tag, text, cls) {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    parent.append(el);
    return el;
  }
  function addUsageOverflow(parent, id, label) {
    const overflow = add(parent, 'div', '', 'usage-overflow');
    const trigger = add(overflow, 'button', '', 'usage-more');
    trigger.type = 'button';
    trigger.setAttribute('aria-label', label);
    trigger.setAttribute('aria-describedby', id);
    const details = add(overflow, 'div', '', 'usage-more-list');
    details.id = id;
    details.setAttribute('role', 'tooltip');
    return details;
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
  const scaleLess = add(scale, 'span', t('overview.scaleLess'));
  for (const color of colors) add(scale, 'i', '').style.backgroundColor = color;
  const scaleMore = add(scale, 'span', t('overview.scaleMore'));

  const layout = $('.heat-layout');
  const rows = 7;
  let heatRange, renderedColumns;
  const heatTip = $('.heat-tip');
  function showHeatTip(button) {
    heatTip.textContent = button.getAttribute('aria-label');
    heatTip.hidden = false;
    const area = heatTip.parentElement.getBoundingClientRect();
    const cell = button.getBoundingClientRect();
    const left = cell.left - area.left + (cell.width - heatTip.offsetWidth) / 2;
    heatTip.style.left = Math.max(0, Math.min(left, area.width - heatTip.offsetWidth)) + 'px';
    const above = cell.top - heatTip.offsetHeight - 6;
    heatTip.style.top = (above >= Math.max(0, host.getBoundingClientRect().top) ? above - area.top : cell.bottom - area.top + 6) + 'px';
  }
  function hideHeatTip() {
    heatTip.hidden = true;
  }
  function availableColumns() {
    const width = layout.getBoundingClientRect().width;
    if (!width) return 0;
    const style = getComputedStyle(layout);
    const size = parseFloat(style.getPropertyValue('--cell-size'));
    const gap = parseFloat(style.getPropertyValue('--cell-gap'));
    return Math.max(1, Math.floor((width + gap) / (size + gap)));
  }
  function renderCalendar(columns) {
    if (!columns || !heatRange) return;
    const { start, end, events } = heatRange;
    const count = rows * columns;
    const duration = (end - start) / count;
    const edge = i => start + Math.floor((end - start) * i / count);
    const cells = Array.from({ length:count }, (_, i) => ({
      start:edge(i), end:edge(i + 1), tokens:0
    }));
    // Events are sorted by timestamp. Skip history preceding the selected range.
    let lo = 0, hi = events.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (events[mid][0] < start) lo = mid + 1;
      else hi = mid;
    }
    let bin = 0;
    for (let i = lo; i < events.length && events[i][0] < end; i++) {
      const [time, tokens] = events[i];
      while (bin + 1 < count && time >= cells[bin].end) bin++;
      cells[bin].tokens += tokens;
    }
    const calendar = $('.calendar');
    const axis = $('.heat-axis');
    hideHeatTip();
    calendar.replaceChildren();
    axis.replaceChildren();
    const [unitMs, unitKey] = duration >= 86400000 ? [86400000, 'overview.unit.day']
      : duration >= 3600000 ? [3600000, 'overview.unit.hour']
      : duration >= 60000 ? [60000, 'overview.unit.minute']
      : duration >= 1000 ? [1000, 'overview.unit.second']
      : [1, 'overview.unit.ms'];
    $('#granularity').textContent = t('overview.granularity', {
      value: (duration / unitMs).toLocaleString(i18n.intlLocale, { maximumFractionDigits: 1 }),
      unit: t(unitKey)
    });
    calendar.style.setProperty('--rows', rows);
    layout.style.setProperty('--columns', columns);
    const peak = Math.max(1, ...cells.map(c => c.tokens));
    renderedColumns = columns;
    const english = i18n.locale === 'en';
    const crossYear = new Date(start).getFullYear() !== new Date(Math.max(start, end - 1)).getFullYear();
    const tooltipTime = english ? value => i18n.formatNumericDate(value, 'minute') : new Intl.DateTimeFormat(i18n.intlLocale, {
      ...(crossYear && { year:'numeric' }),
      month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23'
    }).format;
    const { showDate, showTime } = heatRange;
    const tickFormat = english && showDate
      ? value => i18n.formatNumericDate(value, showTime ? 'minute' : 'day')
      : new Intl.DateTimeFormat(i18n.intlLocale, {
        ...(showDate && crossYear && { year:'numeric' }),
        ...(showDate && { month:'numeric', day:'numeric' }),
        ...(showTime && { hour:'2-digit', minute:'2-digit', hourCycle:'h23' })
      }).format;
    const tickColumns = showDate && showTime ? 6 : showDate && crossYear ? 4 : 3;
    let lastTick;
    cells.forEach((c, i) => {
      const button = add(calendar, 'button', '');
      button.type = 'button';
      const interval = tooltipTime(c.start) + (english ? ' ~ ' : ' – ') + tooltipTime(c.end);
      const n = c.tokens;
      const level = n ? Math.ceil(Math.sqrt(n / peak) * (colors.length - 1)) : 0;
      button.style.setProperty('--cell', colors[level]);
      button.setAttribute('aria-label', t('overview.heatTip', {
        interval,
        tokens: n.toLocaleString(i18n.intlLocale)
      }));
      button.onpointerenter = button.onfocus = button.onclick = () => showHeatTip(button);
      button.onpointerleave = button.onblur = hideHeatTip;
      const column = Math.floor(i / rows);
      if (i % (rows * tickColumns) === 0 && (i === 0 || columns - column >= tickColumns)) {
        const tick = tickFormat(c.start);
        if (tick !== lastTick) add(axis, 'small', tick).style.gridColumn = column + 1;
        lastTick = tick;
      }
    });
  }
  const heatObserver = new ResizeObserver(() => {
    const columns = availableColumns();
    if (columns !== renderedColumns) renderCalendar(columns);
  });
  heatObserver.observe(layout);
  const quotaOption = $('#period option[value="quotaWeek"]');
  const dateTrigger = $('.date-trigger');
  const datePicker = $('#date-picker');
  const closeDatePicker = () => { if (datePicker.matches(':popover-open')) datePicker.hidePopover(); };
  const dateMonth = $('#date-month');
  const dateYear = $('#date-year');
  const dateDays = $('.date-days');
  const prevMonth = $('[data-month-step="-1"]');
  const nextMonth = $('[data-month-step="1"]');
  dateTrigger.prepend(glyph('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 4'));
  prevMonth.append(glyph('m14 6-6 6 6 6'));
  nextMonth.append(glyph('m10 6 6 6-6 6'));
  const dateWeekdays = [...view.querySelectorAll('.date-weekdays small')];
  function populateDateLocale() {
    const selectedMonth = dateMonth.value;
    const monthFmt = new Intl.DateTimeFormat(i18n.intlLocale, { month: 'short' });
    dateMonth.replaceChildren();
    for (let month = 0; month < 12; month++) {
      const label = i18n.locale === 'zh-CN' ? (month + 1) + ' 月' : monthFmt.format(new Date(2024, month, 1));
      dateMonth.add(new Option(label, month));
    }
    if (selectedMonth !== '') dateMonth.value = selectedMonth;
    const weekdayFmt = new Intl.DateTimeFormat(i18n.intlLocale, { weekday: 'narrow' });
    dateWeekdays.forEach((node, idx) => {
      node.textContent = weekdayFmt.format(new Date(2024, 0, 1 + idx));
    });
    if (monthShown && datePicker.matches(':popover-open')) {
      showDateMonth(monthShown.getFullYear(), monthShown.getMonth(), view.activeElement?.dataset?.date);
    }
  }
  const defaultEnd = new Date(report.generatedAt);
  const defaultStart = new Date(defaultEnd);
  defaultStart.setDate(defaultStart.getDate() - 6);
  let customRange = state?.customRange ?? [localDate(defaultStart), localDate(defaultEnd)];
  const latestDate = () => localDate(new Date(report.generatedAt));
  const dayDate = value => new Date(value + 'T12:00:00');
  const firstDate = '0001-01-01';
  let monthShown, rangeStart;
  function showDateMonth(year, month, focusDate) {
    const english = i18n.locale === 'en';
    const dayLabel = new Intl.DateTimeFormat(i18n.intlLocale, english ? { weekday: 'long' } : { dateStyle: 'full' });
    const latest = latestDate();
    const last = dayDate(latest);
    const lastYear = last.getFullYear();
    const lastMonth = last.getMonth();
    const first = dayDate('2000-01-01');
    first.setFullYear(year, month, 1);
    if (+first > +last) first.setFullYear(lastYear, lastMonth, 1);
    monthShown = first;
    year = first.getFullYear();
    month = first.getMonth();
    dateMonth.value = month;
    dateYear.value = year;
    dateYear.max = lastYear;
    for (const option of dateMonth.options) option.disabled = year === lastYear && Number(option.value) > lastMonth;
    prevMonth.disabled = localDate(first) === firstDate;
    nextMonth.disabled = year === lastYear && month === lastMonth;
    const [start, end] = rangeStart ? [rangeStart, rangeStart] : customRange;
    const selectedDay = dayDate(start);
    const active = focusDate ?? (selectedDay.getFullYear() === year && selectedDay.getMonth() === month && start <= latest
      ? start : localDate(first));
    const offset = (first.getDay() + 6) % 7;
    dateDays.replaceChildren();
    for (let i = 0; i < 42; i++) {
      const date = new Date(first);
      date.setDate(1 + i - offset);
      const day = localDate(date);
      const selected = day >= start && day <= end;
      const button = add(dateDays, 'button', date.getDate());
      button.type = 'button';
      button.dataset.date = day;
      button.disabled = day < firstDate || day > latest;
      button.tabIndex = day === active ? 0 : -1;
      button.autofocus = day === active;
      button.setAttribute('aria-label', english ? i18n.formatNumericDate(date, 'day') + ', ' + dayLabel.format(date) : dayLabel.format(date));
      button.setAttribute('aria-pressed', selected);
      button.toggleAttribute('data-outside', date.getMonth() !== month);
      button.toggleAttribute('data-in-range', selected);
      button.toggleAttribute('data-endpoint', day === start || day === end);
    }
    $('.date-picker output').textContent = rangeStart ? t('overview.pickEndDate') : t('overview.pickStartDate');
    if (focusDate) dateDays.querySelector('[autofocus]')?.focus({ preventScroll:true });
  }
  datePicker.onbeforetoggle = event => {
    const open = event.newState === 'open';
    dateTrigger.setAttribute('aria-expanded', open);
    if (!open) return;
    rangeStart = undefined;
    const date = dayDate(customRange[0]);
    showDateMonth(date.getFullYear(), date.getMonth());
  };
  prevMonth.onclick = () => showDateMonth(monthShown.getFullYear(), monthShown.getMonth() - 1);
  nextMonth.onclick = () => showDateMonth(monthShown.getFullYear(), monthShown.getMonth() + 1);
  dateMonth.onchange = () => showDateMonth(monthShown.getFullYear(), Number(dateMonth.value));
  function changeDateYear() {
    const year = Math.trunc(dateYear.valueAsNumber || monthShown.getFullYear());
    showDateMonth(Math.max(1, Math.min(Number(dateYear.max), year)), monthShown.getMonth());
  }
  dateYear.onchange = changeDateYear;
  dateYear.onkeydown = event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    changeDateYear();
  };
  dateDays.onclick = event => {
    const day = event.target.dataset.date;
    if (!day) return;
    if (!rangeStart) {
      rangeStart = day;
      const date = dayDate(day);
      showDateMonth(date.getFullYear(), date.getMonth(), day);
      return;
    }
    customRange = [rangeStart, day].sort();
    closeDatePicker();
    render();
  };
  dateDays.onkeydown = event => {
    const offsets = { ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7 };
    const offset = offsets[event.key];
    if (!offset || !event.target.dataset.date) return;
    event.preventDefault();
    const date = dayDate(event.target.dataset.date);
    date.setDate(date.getDate() + offset);
    const day = localDate(date);
    if (day >= firstDate && day <= latestDate()) showDateMonth(date.getFullYear(), date.getMonth(), day);
  };
  if (state?.period) $('#period').value = state.period;
  const formatDateRange = (start, end) => [start, end].map(date => date.replaceAll('-', '/')).join(' ~ ');

  function render() {
    const { periods, days, generatedAt, quota, activityEvents } = overviewReport();
    quotaOption.hidden = !periods.quotaWeek;
    let period = $('#period').value;
    let dateRange = period === 'custom' ? customRange : presetDateRange(period, generatedAt, days);
    if (!dateRange && !periods[period]) {
      period = 'last30';
      $('#period').value = period;
      dateRange = presetDateRange(period, generatedAt, days);
    }
    const custom = period === 'custom';
    dateTrigger.hidden = !custom;
    $('#dates').hidden = custom;
    if (!custom) closeDatePicker();
    const { cells, totals, models, projects, modelStats } = dateRange
      ? customPeriod(days, ...dateRange) : periods[period];
    const start = cells[0].start, end = cells.at(-1).end;
    if (custom) {
      const label = formatDateRange(...customRange);
      dateTrigger.querySelector('span').textContent = label;
      dateTrigger.setAttribute('aria-label', t('overview.customDateAria', { range: label }));
    } else if (['rolling', 'quotaWeek'].includes(period)) {
      $('#dates').textContent = formatTime(start) + (i18n.locale === 'en' ? ' ~ ' : ' — ') + formatTime(end);
    } else {
      $('#dates').textContent = formatDateRange(localDate(new Date(start)), localDate(new Date(end - 1)));
    }
    const snapshot = Date.parse(generatedAt);
    const series = cells.filter(c => c.start <= snapshot && c.end > c.start);
    $('.grid').replaceChildren();
    tile(t('overview.tile.responses'), compact.format(totals.responses), t('overview.tile.responsesDetail'), series.map(s => s.responses), 'M3 8h15m-4-4 4 4-4 4 M21 16H6m4 4-4-4 4-4', 'var(--blue)');
    tile(t('overview.tile.totalTokens'), compact.format(totals.tokens), t('overview.tile.tokensDetail', {
      input: compact.format(totals.input),
      output: compact.format(totals.output)
    }), series.map(s => s.tokens), 'm12 3 9 5-9 5-9-5 9-5z M3 12l9 5 9-5 M3 16l9 5 9-5', 'var(--violet)');
    const rate = s => s.input ? 100 * s.cached / s.input : null;
    tile(t('overview.tile.cacheHit'), totals.input ? rate(totals).toFixed(1) + '%' : '—', t('overview.tile.cachedDetail', {
      cached: compact.format(totals.cached)
    }), series.map(rate), 'M19 8a8 8 0 0 0-13-2L3 9m0-5v5h5 M5 16a8 8 0 0 0 13 2l3-3m0 5v-5h-5', 'var(--mint)');
    // Historical ranges end at midnight (exclusive); include records at the snapshot itself.
    const heatEnd = period === 'rolling' ? snapshot + 1 : Math.min(end, snapshot + 1);
    // Calendar date ranges are inclusive local days, even across daylight-saving changes.
    const rangeDays = dateRange ? (Date.parse(dateRange[1]) - Date.parse(dateRange[0])) / 86400000 + 1 : 0;
    const showDate = dateRange ? rangeDays >= 2 : period !== 'today' && period !== 'rolling';
    const showTime = dateRange ? rangeDays < 7 : !showDate;
    heatRange = { start, end:heatEnd, events:activityEvents, showDate, showTime };
    renderCalendar(availableColumns());
    const list = $('#models .items');
    list.replaceChildren();
    const palette = ['#629aff', '#9d89ef', '#42bcab', '#f3b768', '#ce83ab'];
    const featured = models.slice(0, palette.length).map(([rawName, tokens], index) => ({
      rawName, name: displayModel(rawName), tokens, color: palette[index]
    }));
    const other = { name: t('overview.otherModels'), color: 'var(--muted)' };
    const ring = $('#model-ring');
    ring.hidden = !totals.tokens;
    ring.querySelector('strong').textContent = compact.format(totals.tokens);
    let percent = 0;
    const stops = [];
    const share = tokens => totals.tokens ? tokens / totals.tokens * 100 : 0;
    function addSlice(tokens, color) {
      const start = percent;
      percent += share(tokens);
      stops.push(color + ' ' + start + '% ' + percent + '%');
    }
    function addModel(parent, model, tokens, color) {
      const item = add(parent, 'div', '', 'model');
      const row = add(item, 'div', '', 'row');
      add(row, 'b', model).style.setProperty('--dot', color);
      add(row, 'span', compact.format(tokens));
      add(item, 'small', share(tokens).toFixed(1) + '%');
    }
    for (const { name, tokens, color } of featured) {
      addSlice(tokens, color);
      addModel(list, name, tokens, color);
    }
    const remaining = models.slice(palette.length);
    if (remaining.length) {
      addSlice(remaining.reduce((sum, [, tokens]) => sum + tokens, 0), other.color);
      const details = addUsageOverflow(list, 'remaining-models', t('overview.moreModelsAria'));
      for (const [model, tokens] of remaining) addModel(details, displayModel(model), tokens, other.color);
    }
    ring.style.backgroundImage = stops.length ? 'conic-gradient(' + stops.join(',') + ')' : '';
    if (!models.length) add(list, 'small', t('overview.emptyModels'));
    const projectLegend = $('#project-usage .project-legend');
    projectLegend.replaceChildren();
    projectLegend.hidden = !projects.length;
    for (const { name, color } of [...featured, ...(remaining.length ? [other] : [])]) {
      add(projectLegend, 'li', name).style.setProperty('--dot', color);
    }
    const projectList = $('#project-usage .items');
    projectList.replaceChildren();
    const detailLimit = 10;
    function addProject(parent, [rawProjectName, stats]) {
      const projectName = displayProject(rawProjectName);
      const item = add(parent,'div','','project');
      const row = add(item,'div','','row');
      add(row,'span',projectName);
      add(row,'small',compact.format(stats.tokens));
      const byModel = new Map(stats.modelTokens);
      const segments = featured.map(({ rawName, name, color }) => ({ name, color, tokens: byModel.get(rawName) ?? 0 }))
        .filter(segment => segment.tokens > 0);
      const otherTokens = stats.tokens - segments.reduce((sum, segment) => sum + segment.tokens, 0);
      if (otherTokens > 0) segments.push({ ...other, tokens:otherTokens });
      const bar = add(item, 'div', '', 'project-bar');
      const breakdown = segments.map(({ name, tokens }) => t('overview.projectBreakdownItem', {
        name,
        tokens: tokens.toLocaleString(i18n.intlLocale)
      }));
      bar.title = breakdown.join('\n');
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', [projectName, ...breakdown].join(t('overview.listSeparator')));
      for (const { color, tokens } of segments) {
        const segment = add(bar, 'span', '');
        segment.style.width = share(tokens) + '%';
        segment.style.backgroundColor = color;
      }
    }
    for (const project of projects.slice(0, detailLimit)) addProject(projectList, project);
    if (projects.length > detailLimit) {
      const details = addUsageOverflow(projectList, 'remaining-projects', t('overview.moreProjectsAria'));
      for (const project of projects.slice(detailLimit)) addProject(details, project);
    }
    if (!projects.length) add(projectList,'small', t('overview.emptyProjects'));
    const statsCard = $('#model-stats');
    const table = statsCard.querySelector('.table-wrap > table');
    const body = table.tBodies[0];
    body.replaceChildren();
    statsCard.querySelector(':scope > .usage-overflow')?.remove();
    function addModelStats(parent, [rawName, stats]) {
      const row = add(parent,'tr','');
      add(row,'td',displayModel(rawName));
      for (const n of [stats.responses, compact.format(stats.input), stats.input ? rate(stats).toFixed(1)+'%' : '—',
        compact.format(stats.output), compact.format(stats.tokens)]) add(row,'td',n,'numeric');
    }
    for (const model of modelStats.slice(0, detailLimit)) addModelStats(body, model);
    if (modelStats.length > detailLimit) {
      const details = addUsageOverflow(statsCard, 'remaining-model-stats', t('overview.moreModelStatsAria'));
      const extraTable = details.appendChild(table.cloneNode(false));
      extraTable.append(table.tHead.cloneNode(true));
      const extraBody = extraTable.createTBody();
      for (const model of modelStats.slice(detailLimit)) addModelStats(extraBody, model);
    }
    statsCard.hidden = !modelStats.length;
    records.quotaSnapshot(quota);
  }
  const liveQuota = typeof installLiveQuota === 'function'
    ? installLiveQuota(!payload.offline)
    : {
      samples: [],
      merge: (quota, limits) => ({ quota, limits: limits || [] }),
      sync: () => false,
      subscribe: () => () => {},
      dispose() {}
    };
  const ring = installQuotaRing(i18n);
  function syncRing() {
    const live = liveQuota.samples.find(sample => sample.limitId === 'codex');
    ring.sync(live ?? currentReport.quota);
  }
  const cycleToggle = $('#quota-cycle');
  const cycleStatus = $('#cycle-status');
  let lastCycleResult = null;
  function syncCycle(result) {
    if (result) lastCycleResult = result;
    const account = liveQuota.cycleAccount?.();
    const key = account && 'powertools.quotaCycle.' + JSON.stringify([account.accountId, account.userId]);
    const due = account?.five?.resetsAt;
    let message = '';
    let request;
    try {
      const setting = key && JSON.parse(localStorage.getItem(key));
      cycleToggle.checked = Boolean(setting);
      cycleToggle.disabled = !payload.cycleAvailable || !key || (!setting && !Number.isSafeInteger(due));
      if (!payload.cycleAvailable) message = t('cycle.offline');
      else if (cycleToggle.disabled) message = t('cycle.unavailable');
      else if (setting) {
        const outcome = lastCycleResult;
        if (outcome?.accountId === account.accountId && outcome.userId === account.userId && outcome.due === setting.due) {
          setting.status = outcome.status;
          if (Number.isSafeInteger(outcome.next)) setting.due = outcome.next;
        }
        if (account.five?.used > 0 && due > setting.due) {
          setting.due = due;
          setting.status = 'scheduled';
        }
        const json = JSON.stringify(setting);
        if (localStorage.getItem(key) !== json) localStorage.setItem(key, json);
        const status = setting.status === 'off' ? 'scheduled' : setting.status;
        message = t('cycle.' + status, { time: new Date(setting.due * 1000).toLocaleString(i18n.intlLocale) });
        request = { accountId: account.accountId, userId: account.userId, due: setting.due };
      }
      cycleToggle.onchange = () => {
        try {
          if (cycleToggle.checked) localStorage.setItem(key, JSON.stringify({ due, status: 'scheduled' }));
          else localStorage.removeItem(key);
          syncCycle();
        } catch { syncCycle(); cycleStatus.textContent = t('cycle.storage'); }
      };
    } catch { cycleToggle.disabled = true; message = t('cycle.storage'); }
    if (cycleStatus.textContent !== message) cycleStatus.textContent = message;
    return request;
  }
  const withLiveQuota = source => {
    if (!source || !liveQuota.samples.length) return source;
    const merged = liveQuota.merge(source.quota, source.limits, liveQuota.samples);
    return { ...source, quota: merged.quota, limits: merged.limits };
  };
  const mergedReport = () => withLiveQuota(report);
  $('.search').prepend(glyph('M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0'));
  const records = installRecords(view, mergedReport(), i18n);
  const agy = payload.agyAvailable && typeof installAgyMentions === 'function' ? installAgyMentions(i18n) : null;
  const timingBackoff = [300, 700, 1500, 3000];
  let timingTimer = null, timingRetries = 0, timingDue = false;
  let agyPending = null, agyListening = false, exchangeResolve = null, disposed = false;
  function flushExchange() {
    if (!exchangeResolve || disposed) return;
    if (agyPending) {
      const next = agyPending;
      agyPending = null;
      const resolve = exchangeResolve;
      exchangeResolve = null;
      resolve(next);
      return;
    }
    if (timingDue) {
      timingDue = false;
      const resolve = exchangeResolve;
      exchangeResolve = null;
      resolve({ timingRefresh: true });
    }
  }
  function pumpAgy(reply) {
    if (!agy || disposed) return;
    if (reply === null && (agyListening || agyPending)) return;
    const result = agy.exchange(reply);
    if (!result) return;
    if (typeof result.then !== 'function') {
      agyPending = result;
      flushExchange();
      return;
    }
    agyListening = true;
    result.then(req => {
      agyListening = false;
      if (disposed || !req) return;
      agyPending = req;
      flushExchange();
    });
  }
  function scheduleTimingPush(delayMs = 150, reset = true) {
    if (disposed || !payload.agyAvailable) return;
    if (reset) timingRetries = 0;
    clearTimeout(timingTimer);
    timingTimer = setTimeout(() => {
      timingTimer = null;
      if (disposed || !appearance.needsTimingRefresh()) return;
      timingDue = true;
      flushExchange();
    }, delayMs);
  }
  const appearance = installAppearance(view,payload.beamCss,mergedReport().quota,mountComposer,createProgram,state?.preview,payload.powerSliderCss,i18n,{ pixels: mountParticles, buddy: mountBuddy },menuRow,agy,payload.agyDetected,currentReport.latestTurns,
    button => installTurnPanel(button, i18n, id => currentReport.turnStats?.[id], compact),
    () => scheduleTimingPush(150, true));
  appearance.syncCodexMentions(payload.codexMentions);
  let tab = state?.tab ?? 'overview';
  let usage = state?.usage === 'total' ? 'total' : 'current';
  const overviewReport = () => withLiveQuota(usage === 'current' ? currentReport : report);
  const languageSelect = $('#language-preference');
  if (languageSelect) {
    languageSelect.value = i18n.preference;
    languageSelect.onchange = () => {
      const res = i18n.setPreference(languageSelect.value);
      if (!res.saved) $('#settings-status').textContent = t('settings.appearance.storageFailed');
    };
  }
  function segmentedControl(group, key, onSelect) {
    const buttons = [...group.querySelectorAll('button')];
    const indicator = document.createElement('span');
    indicator.className = 'indicator';
    indicator.setAttribute('aria-hidden', 'true');
    group.onclick = event => {
      const button = event.target.closest('button');
      if (button && button !== indicator.parentElement) onSelect(button.dataset[key]);
    };
    return value => {
      const selected = buttons.find(button => button.dataset[key] === value);
      if (!selected || indicator.parentElement === selected) return;
      for (const button of buttons) button.setAttribute('aria-pressed', String(button === selected));
      const from = indicator.getBoundingClientRect();
      for (const animation of indicator.getAnimations()) animation.cancel();
      selected.append(indicator);
      if (!from.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const to = indicator.getBoundingClientRect();
      if (!to.width) return;
      indicator.animate([
        { transform:`translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
        { transform:'none' }
      ], { duration:200, easing:'cubic-bezier(.2,.8,.2,1)' });
    };
  }
  const selectViewButton = segmentedControl($('nav'), 'tab', selectTab);
  const selectUsageButton = segmentedControl($('.usage-modes'), 'usage', next => {
    usage = next;
    selectTab('overview');
  });
  function selectTab(next) {
    if (tab !== next) host.scrollTop = 0;
    hideHeatTip();
    if (next !== 'overview') closeDatePicker();
    tab = next;
    selectViewButton(tab);
    for (const button of view.querySelectorAll('[data-tab]')) {
      $('#' + button.dataset.tab).hidden = button.dataset.tab !== tab;
    }
    selectUsageButton(usage);
    if (tab === 'overview') render();
    if (tab === 'requests') records.requests();
    if (tab === 'quota') { records.quotas(); syncCycle(); }
    const isCurrent = tab === 'overview' && usage === 'current';
    const snapshot = tab === 'overview' ? overviewReport() : report;
    $('footer').hidden = tab === 'settings';
    const footerPrefix = isCurrent
      ? t(payload.offline ? 'footer.currentOffline' : 'footer.currentOnline')
      : t('footer.total');
    $('footer').textContent = footerPrefix +
      ' · ' + formatTime(snapshot.generatedAt) + (snapshot.partial ? ' · ' + t('footer.partial') : '');
    appearance.sync();
  }
  function applyLanguage() {
    syncRing();
    host.lang = i18n.locale;
    i18n.applyDom(view);
    if (languageSelect) languageSelect.value = i18n.preference;
    scaleLess.textContent = t('overview.scaleLess');
    scaleMore.textContent = t('overview.scaleMore');
    $('[data-usage="current"]').textContent = t(payload.offline ? 'overview.usageCurrentOffline' : 'overview.usageCurrentOnline');
    populateDateLocale();
    syncUpdates(currentUpdate, true);
    records.refresh();
    appearance.repaint();
    selectTab(tab);
  }
  $('#period').onchange = render;
  i18n.subscribe(applyLanguage);
  liveQuota.subscribe(() => {
    syncRing();
    const merged = mergedReport();
    records.updateLimits?.(merged.limits);
    appearance.setQuota(merged.quota);
    if (tab === 'overview') records.quotaSnapshot(overviewReport().quota);
    if (tab === 'quota') records.quotas();
  });
  applyLanguage();

  function open() {
    hideTip();
    const workspace = entry.closest('[data-app-shell-workspace]');
    if (!workspace?.querySelector(`:scope > ${workspacePage}`)) return;
    workspace.append(host);
    liveQuota.sync(true);
    appearance.sync();
    entry.setAttribute('aria-current', 'page');
    $('h1').focus({ preventScroll: true });
  }
  function close() {
    hideHeatTip();
    closeDatePicker();
    host.remove();
    appearance.sync();
    entry.removeAttribute('aria-current');
  }
  const sidebarNavigation = [
    '[data-app-action-sidebar-thread-row]',
    '[data-sidebar-destination]',
    ':is(#app-shell-sidebar, [data-app-shell-left-panel-appearance]) :is(button, a, [role="link"])'
  ].join(',');
  function leaveForNavigation(event) {
    if (!host.isConnected || entry.contains(event.target) || badge.contains(event.target)) return;
    if (event.target.closest?.(sidebarNavigation)) close();
  }
  entry.onclick = () => { if (host.isConnected) close(); else open(); };
  view.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.stopPropagation();
    if ($('#update-confirm').open) return;
    if (!heatTip.hidden) {
      hideHeatTip();
      event.preventDefault();
      return;
    }
    if (view.querySelector('select:open') || event.target.closest?.('option')) return;
    if (datePicker.matches(':popover-open')) {
      event.preventDefault();
      datePicker.hidePopover();
      dateTrigger.focus({ preventScroll:true });
      return;
    }
    close();
    entry.focus();
  });
  let frame = 0;
  let observedRail = null;
  let observedSidebar = null;
  const navObserver = new MutationObserver(schedule);
  function mount() {
    frame = 0;
    const rail = document.querySelector('[data-app-navigation-rail]');
    const sidebar = document.querySelector('#app-shell-sidebar');
    if (rail !== observedRail || sidebar !== observedSidebar) {
      navObserver.disconnect();
      observedRail = rail;
      observedSidebar = sidebar;
      if (rail) navObserver.observe(rail, { subtree: true, characterData: true });
      if (sidebar) navObserver.observe(sidebar, { subtree: true, characterData: true });
    }
    i18n.sync();
    liveQuota.sync();
    syncRing();
    mountEntry({ rail, sidebar, entry, entryIcon, row, label, menuRow, hideTip });
    appearance.sync();
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(mount); }
  appearance.attach();
  previous?.dispose();
  document.head.append(style);
  document.addEventListener('click', leaveForNavigation, true);
  document.addEventListener('keydown', dismissTip);
  document.addEventListener('scroll', hideTip, true);
  window.addEventListener('popstate', close);
  window.addEventListener('resize', hideTip);
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-description','aria-describedby','aria-controls','data-app-navigation-rail','aria-haspopup','data-sidebar-destination','aria-label','aria-hidden','hidden','inert','title','role','data-app-action-sidebar-thread-active','data-app-action-sidebar-project-label','data-app-action-sidebar-project-id','data-app-action-sidebar-project-list-id','data-app-action-sidebar-thread-title','data-app-action-sidebar-thread-id','data-app-action-sidebar-thread-host-id','data-app-action-sidebar-thread-row','data-sidebar-archive-thread-id','data-app-shell-active-page','data-chatgpt-composer','data-codex-composer-root','data-codex-composer','data-composer-placement','data-composer-surface-variant','data-composer-markdown','data-model-picker-power-slider','data-fast-mode','contenteditable','class'] });
  observer.observe(document.documentElement,{ attributes:true, attributeFilter:['class','style','data-theme','lang'] });
  mount();
  const ringTimer = setInterval(syncRing, 15000);
  let pendingReport = Boolean(payload.pendingReport);
  const api = {
    agy,
    exchange(reply) {
      if (disposed) return null;
      if (reply?.timingRefresh) {
        if (reply.report) api.update(reply.report, reply.currentReport ?? reply.report);
        if (appearance.needsTimingRefresh() && !timingTimer && !timingDue && timingRetries < timingBackoff.length) {
          scheduleTimingPush(timingBackoff[timingRetries++], false);
        }
        pumpAgy(null);
      } else {
        pumpAgy(reply);
      }
      if (agyPending) {
        const next = agyPending;
        agyPending = null;
        return next;
      }
      if (timingDue) {
        timingDue = false;
        return { timingRefresh: true };
      }
      return new Promise(resolve => {
        exchangeResolve?.(null);
        exchangeResolve = resolve;
      });
    },
    needsTimingRefresh: appearance.needsTimingRefresh,
    syncCycle, syncUpdates, syncCodexMentions: appearance.syncCodexMentions,
    syncLocale: next => i18n.setHostLocale(next),
    instance: payload.instance,
    pendingReport,
    generatedAt: report.generatedAt,
    currentGeneratedAt: currentReport.generatedAt,
    reports: () => ({ report, currentReport }),
    visible: () => entry.getBoundingClientRect().width > 0,
    update(next, nextCurrent) {
      if (!pendingReport && report.generatedAt === next.generatedAt && currentReport.generatedAt === nextCurrent.generatedAt) return;
      const previousLimit = latestDate();
      pendingReport = false;
      api.pendingReport = false;
      report = next;
      currentReport = nextCurrent;
      appearance.setTurns(currentReport.latestTurns);
      if (!appearance.needsTimingRefresh()) {
        clearTimeout(timingTimer);
        timingTimer = null;
        timingDue = false;
        timingRetries = 0;
      }
      api.generatedAt = report.generatedAt;
      api.currentGeneratedAt = currentReport.generatedAt;
      if (datePicker.matches(':popover-open') && latestDate() !== previousLimit) {
        showDateMonth(monthShown.getFullYear(), monthShown.getMonth(), view.activeElement?.dataset.date);
      }
      liveQuota.sync(true);
      const merged = mergedReport();
      syncRing();
      records.update(merged);
      appearance.setQuota(merged.quota);
      selectTab(tab);
    },
    isOpen: () => host.isConnected,
    state: () => ({ tab, usage, period:$('#period').value, customRange,
      scrollTop: host.scrollTop, preview: appearance.previewState(), versionMode }),
    dispose() {
      disposed = true;
      clearTimeout(timingTimer);
      timingTimer = null;
      if (exchangeResolve) {
        const resolve = exchangeResolve;
        exchangeResolve = null;
        resolve(null);
      }
      api.agy?.dispose();
      observer.disconnect();
      navObserver.disconnect();
      heatObserver.disconnect();
      i18n.dispose();
      clearInterval(ringTimer);
      ring.dispose();
      liveQuota.dispose();
      appearance.dispose();
      cancelAnimationFrame(frame);
      document.removeEventListener('click', leaveForNavigation, true);
      document.removeEventListener('keydown', dismissTip);
      document.removeEventListener('scroll', hideTip, true);
      window.removeEventListener('popstate', close);
      window.removeEventListener('resize', hideTip);
      hideTip();
      style.remove();
      toast.remove();
      host.remove();
      menuRow.remove();
      entry.remove();
      delete window[key];
    }
  };
  window[key] = api;
  if (reopen && entry.isConnected) {
    open();
    host.scrollTop = state?.scrollTop ?? 0;
  }
  return { mounted: entry.isConnected, cycle: syncCycle(payload.cycleResult), visible: entry.getBoundingClientRect().width > 0 };
}

// The daemon polls all windows. Only the foreground window should show the notice.
export function installUpdateToast(toast, i18n, showUpdate) {
  const $ = selector => toast.shadowRoot.querySelector(selector);
  const key = 'codex-powertools.dismissed-update';
  let dismissed, rendered;
  return function sync(info, eligible, locked) {
    const target = info?.target;
    if (!target || !eligible || locked || info.deferred || info.trial || !document.hasFocus()) {
      toast.remove();
      return;
    }
    try { dismissed = localStorage.getItem(key) || dismissed; } catch {}
    if (dismissed === target) {
      toast.remove();
      return;
    }
    const signature = [target, info.ready, info.activation, i18n.locale].join('|');
    if (signature !== rendered) {
      rendered = signature;
      const t = name => i18n.t('settings.update.' + name, { version: target });
      toast.lang = i18n.locale;
      $('strong').textContent = t(info.ready ? 'noticeReady' : 'noticeAvailable');
      $('.dismiss').setAttribute('aria-label', t('dismissNotice'));
      $('.view').textContent = t('viewUpdate');
      $('.apply').textContent = t('apply');
      // Restarts always go through the existing confirmation dialog in Settings.
      $('.apply').hidden = !info.ready || info.activation !== 'reload';
      function dismiss() {
        dismissed = target;
        try { localStorage.setItem(key, target); } catch {}
        toast.remove();
      }
      $('.dismiss').onclick = dismiss;
      $('.view').onclick = () => { if (showUpdate(false)) dismiss(); };
      $('.apply').onclick = () => { if (showUpdate(true)) dismiss(); };
    }
    if (!toast.isConnected) document.body.append(toast);
  };
}

// Serialized by the CDP mounter, so keep all DOM dependencies local.
export function installUpdateControls($, i18n, badge, showUpdate) {
  const button = $('#update-action');
  const auto = $('#update-auto');
  const dialog = $('#update-confirm');
  const message = $('#update-message');
  const t = (key, params) => i18n.t('settings.update.' + key, params);
  const progress = {
    check: 'updates.msg.checking', download: 'updates.msg.downloading', update: 'updates.msg.downloading',
    apply: 'settings.update.applying', restart: 'settings.update.restarting'
  };
  let pending, sent, last;
  return function sync(info, force = false) {
    // The poll that picks up a click still carries the pre-click snapshot.
    if (!force && pending) {
      sent = pending;
      pending = undefined;
      return sent;
    }
    const signature = JSON.stringify(info ?? null);
    if (!force && !sent && signature === last) return;
    if (!force) sent = undefined;
    last = signature;
    if (badge) badge.hidden = !info?.target;
    button.hidden = !info;
    $('#update-auto-row').hidden = !info;
    $('#update-status-row').hidden = !info;
    if (!info) {
      message.hidden = false;
      message.textContent = t('devMode');
      return;
    }
    const action = info.ready ? (info.activation === 'restart' ? 'restart' : 'apply')
      : info.target ? 'download' : 'check';
    if (dialog.open && (info.busy || action !== 'restart' || dialog.dataset.target !== info.target)) dialog.close('cancel');
    const queued = pending || sent;
    const locked = Boolean(queued || info.busy || info.trial);
    const command = queued?.command;
    const step = command === 'auto' && action === 'download' ? 'download' : command;
    button.disabled = auto.disabled = locked;
    button.classList.toggle('btn-primary', action !== 'check' && !locked);
    button.textContent = queued ? i18n.t(progress[step] || 'settings.update.processing')
      : info.trial ? t('applying')
      : info.busy ? i18n.t(info.messageKey === 'downloading' ? progress.download : progress.check)
      : t(action);
    if (badge && info.target) {
      badge.disabled = locked;
      badge.textContent = locked ? '…' : 'New';
      const prompt = info.activation === 'restart' ? (info.ready ? 'confirmRestart' : 'download') : 'updateNow';
      badge.setAttribute('aria-label', 'Powertools v' + info.target + ' · ' + (locked ? button.textContent : t(prompt)));
      badge.onclick = () => {
        if (button.disabled) return;
        if (info.activation === 'restart') return showUpdate(true);
        queue(info.ready ? 'apply' : 'update');
      };
    }
    auto.checked = command === 'auto' || (command !== 'ask' && info.auto);
    const feedback = info.deferred ? i18n.t('updates.msg.deferred') : i18n.translateUpdateMessage(info);
    message.hidden = locked || !feedback || (!info.deferred && ['available', 'ready'].includes(info.messageKey));
    message.textContent = message.hidden ? '' : feedback;
    $('#update-notes-title').textContent = t('notes', { version: info.target || info.version });
    const notes = info.localizedNotes;
    $('#update-notes').textContent = notes?.[i18n.locale] || notes?.default || info.notes || notes?.en || notes?.['zh-CN']
      || t(info.loadingNotes || (info.busy && info.messageKey === 'available') ? 'loadingNotes' : 'noNotes');

    function queue(command) {
      if (button.disabled) return;
      pending = { command, target: info.target };
      sync(info, true);
    }
    button.onclick = () => {
      if (action !== 'restart') return queue(action);
      dialog.dataset.target = info.target;
      dialog.returnValue = '';
      dialog.querySelector('[value="defer"]').hidden = info.deferred;
      dialog.onclose = () => {
        if (dialog.returnValue === 'restart' || dialog.returnValue === 'defer') queue(dialog.returnValue);
      };
      dialog.showModal();
    };
    auto.onchange = () => queue(auto.checked ? 'auto' : 'ask');
  };
}

// Serialized by the CDP mounter, so keep all DOM dependencies local.
export function mountEntry({ rail, sidebar, entry, entryIcon, row, label, menuRow, hideTip }) {
  let anchor;
  if (!rail && sidebar) {
    // More has no destination ID. Restrict matching to navigation rows, never chat titles.
    const items = sidebar.querySelectorAll('button:has(.gap-nav-row-content), [data-sidebar-destination]');
    const buttons = Array.from(items).filter(item => item !== entry && !item.closest('[role="menu"]'));
    anchor = buttons.find(item => /^(More|更多)$/i.test(item.querySelector('.text-fade-truncate')?.textContent.trim()))
      ?? buttons.find(item => item.getAttribute('aria-haspopup') === 'menu' && !item.hasAttribute('data-sidebar-destination'))
      ?? buttons.filter(item => item.hasAttribute('data-sidebar-destination')).at(-1);
  }
  const menu = Boolean(anchor);
  anchor ??= rail?.querySelector('[data-sidebar-destination="builtin:sites"]')
    ?? rail?.querySelector('[data-sidebar-destination="builtin:pull-requests"]')
    ?? rail?.querySelector('[data-sidebar-destination="builtin:customize"]');
  if (!anchor) { hideTip(); menuRow.remove(); entry.remove(); return; }
  if (entry.firstElementChild !== (menu ? row : entryIcon)) {
    hideTip();
    entry.toggleAttribute('data-menu-row', menu);
    if (menu) row.replaceChildren(entryIcon, label);
    entry.replaceChildren(menu ? row : entryIcon);
  }
  const nativeButton = 'button[data-sidebar-destination][data-variant="ghost"][data-uniform]';
  const native = menu || anchor.matches(nativeButton) ? anchor : rail.querySelector(nativeButton);
  const classes = native?.className || '';
  if (entry.className !== classes) entry.className = classes;
  // Copy the button's appearance inputs while keeping Powertools' own navigation and state.
  for (const attr of ['data-color', 'data-variant', 'data-uniform', 'data-size', 'data-icon-size', 'data-suppress-active-style']) {
    const value = native?.getAttribute(attr);
    if (value == null) entry.removeAttribute(attr);
    else if (entry.getAttribute(attr) !== value) entry.setAttribute(attr, value);
  }
  if (menu && entry.parentElement !== menuRow) menuRow.prepend(entry);
  if (!menu) menuRow.remove();
  const item = menu ? menuRow : entry;
  if (anchor.nextElementSibling !== item) { hideTip(); anchor.after(item); }
}
