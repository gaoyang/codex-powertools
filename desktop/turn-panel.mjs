// Serialized into the desktop renderer with the other sidebar helpers.
export function installTurnPanel(button, i18n, getStats, compact) {
  const t = (name, params) => i18n.t('turn.' + name, params);
  const panel = document.createElement('div');
  panel.popover = 'auto';
  panel.setAttribute('role', 'dialog');
  panel.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:0;background:transparent;color:inherit;overflow:visible';
  const view = panel.attachShadow({ mode:'open' });
  view.innerHTML = `
    <style>
      :host {
        --oy:100%;--shift:7px;--exit-shift:5px;
        pointer-events:none;
        transition:display .14s allow-discrete,overlay .14s allow-discrete;
      }
      :host([data-side="bottom"]) {--oy:0%;--shift:-7px;--exit-shift:-5px}
      :host(:popover-open) {pointer-events:auto}
      article {
        color-scheme:inherit;
        --ink:var(--color-text-primary,var(--color-token-text-primary,light-dark(#212228,#f0f1f4)));
        --dim:var(--color-text-secondary,var(--color-token-text-secondary,light-dark(#656771,#a6a8b0)));
        --line:var(--menu-separator-background-color,var(--color-border,var(--color-token-border,light-dark(#e4e5ea,rgba(255,255,255,.084)))));
        --surface:var(--color-surface-elevated-secondary,var(--color-token-dropdown-background,light-dark(#fff,#2d2d2d)));
        --blue:light-dark(#2464df,#659aff);--green:light-dark(#148366,#72ce9e);
        box-sizing:border-box;width:min(314px,calc(100vw - 20px));max-height:calc(100vh - 20px);
        overflow:auto;overscroll-behavior:contain;padding:16px;border:0;border-radius:var(--menu-radius,16px);
        color:var(--ink);background:var(--menu-background-color,var(--surface));
        backdrop-filter:var(--menu-backdrop-filter,none);
        box-shadow:var(--menu-box-shadow,var(--shadow-dropdown-overlay,0 0 0 1px var(--line),0 8px 16px -4px #0003));
        font:13px/1.45 system-ui;font-variant-numeric:tabular-nums;-webkit-app-region:no-drag;
        transform-origin:var(--ox,calc(100% - 28px)) var(--oy);
        opacity:0;
        transform:translateY(var(--exit-shift)) scale(.97);
        transition:
          opacity .12s cubic-bezier(.4,0,1,1),
          transform .14s cubic-bezier(.4,0,1,1);
      }
      :host(:popover-open) article {
        opacity:1;
        transform:none;
        transition:
          opacity .16s cubic-bezier(.16,1,.3,1),
          transform .22s cubic-bezier(.2,1.15,.32,1);
      }
      @starting-style {
        :host(:popover-open) article {
          opacity:0;
          transform:translateY(var(--shift)) scale(.96);
        }
      }
      header,section,footer,figcaption {display:flex;align-items:center;justify-content:space-between;gap:8px}
      header {font-size:14px;font-weight:600;margin-bottom:13px}
      header span {font-size:12px;font-weight:500;color:var(--dim)}
      section {margin-top:7px;color:var(--dim)}
      b {font-weight:500;color:var(--ink)}
      figure {margin:0}
      figcaption,footer {font-size:11px;color:var(--dim)}
      figcaption b {font-size:12px}
      svg {display:block;width:100%;margin:8px 0;cursor:crosshair;outline-offset:2px}
      svg .marker,svg #guide {transition:transform 90ms cubic-bezier(.22,1,.36,1),opacity 120ms ease}
      svg .marker circle:first-child {transition:opacity 140ms ease}
      svg:is(:hover,:focus-visible) .marker circle:first-child {opacity:.26}
      aside {display:flex;justify-content:space-between;gap:4px;margin-top:8px;color:var(--dim);font-size:11px}
      footer span {display:flex;align-items:center;gap:4px;flex-wrap:wrap}
      footer span[hidden] {display:none}
      footer b {font-weight:550}
      footer span::before {content:"";display:inline-block;vertical-align:middle;width:6px;height:6px;border-radius:50%;background:var(--blue)}
      footer span+span::before {background:var(--green)}
      hr {height:1px;border:0;background:var(--line);margin:13px 0}
      @media (max-height:650px) {
        article {padding:12px;font-size:12px}
        header {margin-bottom:8px}
        section {margin-top:5px}
        svg {margin:4px 0}
        hr {margin:9px 0}
      }
      @media (prefers-reduced-motion:reduce) {
        :host,article,svg .marker,svg #guide,svg .marker circle:first-child {transition-duration:0s!important}
        article {transform:none!important}
      }
    </style>
    <article><header></header><div id="summary"></div><div id="trend"></div><div id="last"></div></article>`;
  const $ = selector => view.querySelector(selector);
  const speed = value => value == null ? '—' : '≈' + value.toFixed(1) + ' tok/s';
  const pct = value => value == null ? '—' : (100 * value).toFixed(1) + '%';
  const row = (key, value) => '<section>' + t(key) + '<b>' + value + '</b></section>';

  const count = n => n.toLocaleString(i18n.intlLocale);
  function duration(ms) {
    if (i18n?.formatDuration) return i18n.formatDuration(ms);
    if (ms == null || !Number.isFinite(ms)) return '—';
    const clamped = Math.max(0, ms);
    if (clamped < 60000) return Math.min(59.99, clamped / 1000).toFixed(2) + ' s';
    const totalSeconds = Math.floor(clamped / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor(totalSeconds % 86400 / 3600);
    const minutes = Math.floor(totalSeconds % 3600 / 60);
    const seconds = totalSeconds % 60;
    const parts = days
      ? [i18n.t('sidebarQuota.days', { n: days }), i18n.t('sidebarQuota.hours', { n: hours }), i18n.t('sidebarQuota.minutes', { n: minutes })]
      : hours
        ? [i18n.t('sidebarQuota.hours', { n: hours }), i18n.t('sidebarQuota.minutes', { n: minutes }), seconds + i18n.t('overview.unit.second')]
        : [i18n.t('sidebarQuota.minutes', { n: minutes }), seconds + i18n.t('overview.unit.second')];
    return parts.join(i18n.locale === 'en' ? ' ' : '');
  }
  function drawChart(points) {
    const trend = $('#trend');
    if (points.length < 2) {
      trend.replaceChildren();
      return;
    }
    const mean = points.reduce((sum, p) => sum + p.output, 0) * 1000 / points.reduce((sum, p) => sum + p.duration, 0);
    const max = Math.max(1, ...points.map(p => p.speed)) * 1.12;
    const x = i => 7 + i * 242 / (points.length - 1);
    const y = (value, scale) => 84 - 76 * Math.min(1, value / scale);

    // Horizontal tangents at local extrema keep the curves within the measured range.
    function curve(key, scale) {
      const values = points.map(p => p[key] == null ? null : y(p[key], scale));
      function slope(i) {
        if (values[i-1] == null || values[i+1] == null) return 0;
        const left = values[i] - values[i-1], right = values[i+1] - values[i];
        return left * right > 0 ? 2 * left * right / (left + right) : 0;
      }
      let path = '';
      values.forEach((v, i) => {
        if (v == null) return;
        if (values[i-1] == null) {
          path += `M${x(i)} ${v}`;
          return;
        }
        const step = (x(i) - x(i-1)) / 3;
        path += `C${x(i-1)+step} ${values[i-1]+slope(i-1)/3} ${x(i)-step} ${v-slope(i)/3} ${x(i)} ${v}`;
      });
      return path;
    }
    const line = curve('speed', max);
    const title = t('trend', { count:points.length });
    const average = t('mean', { rate:speed(mean) });
    const lastIndex = points.length - 1;
    const lastPoint = points[lastIndex];
    const lastX = x(lastIndex);
    const initGuide = `opacity:0;transform:translate(${lastX}px,0)`;
    const initSpeed = `transform:translate(${lastX}px,${y(lastPoint.speed,max)}px)`;
    const initCache = lastPoint.cache == null ? 'display:none' : `transform:translate(${lastX}px,${y(lastPoint.cache,1)}px)`;
    const marker = (color, style) => `<g class="marker" fill="var(--${color})" style="${style}"><circle r="7" opacity=".17"/><circle r="3.5" stroke="var(--surface)" stroke-width="1.5"/></g>`;
    trend.innerHTML = `<hr><figure>
      <figcaption><b>${title}</b><span>${average}</span></figcaption>
      <svg viewBox="0 0 256 90" role="img" aria-label="${title} · ${average}" tabindex="0">
        <defs><linearGradient id="wash" x2="0" y2="1">
          <stop stop-color="var(--blue)" stop-opacity=".28"/>
          <stop offset="1" stop-color="var(--blue)" stop-opacity="0"/>
        </linearGradient></defs>
        <path d="M7 ${y(mean,max)}H249" stroke="var(--dim)" opacity=".45" stroke-dasharray="3 4"/>
        <path d="${line} L${x(points.length-1)} 89 H${x(0)}Z" fill="url(#wash)"/>
        <path d="${curve('cache',1)}" stroke="var(--green)" fill="none" stroke-width="1.8"/>
        <path d="${line}" stroke="var(--blue)" fill="none" stroke-width="2.3"/>
        <path id="guide" d="M0 3V86" stroke="var(--dim)" stroke-dasharray="2 3" style="${initGuide}"/>
        ${marker('green', initCache)}${marker('blue', initSpeed)}
      </svg>
      <footer><span>${t('speed')} <b></b></span><span>${t('cache')} <b></b></span></footer>
      <aside><span></span><span></span><span></span></aside>
    </figure>`;
    const svg = $('svg');
    const guide = $('#guide');
    const [cacheDot, speedDot] = svg.querySelectorAll('g');
    const [rateLabel, cacheLabel] = trend.querySelectorAll('footer b');
    const [output, latency, mode] = trend.querySelectorAll('aside span');
    const clock = new Intl.DateTimeFormat(i18n.intlLocale, { timeStyle:'medium', hour12:false });
    let index = lastIndex;
    function select(i, inspecting = true) {
      index = i;
      const p = points[i];
      $('figcaption b').textContent = inspecting ? t('point', { number:p.number }) : title;
      $('figcaption span').textContent = inspecting ? clock.format(p.time) : average;
      output.textContent = t('output') + ' ' + compact.format(p.output);
      latency.textContent = 'TTFT ' + (p.first == null ? '—' : '≈' + duration(p.first));
      mode.textContent = t(p.streamed ? 'stream' : 'whole');
      rateLabel.textContent = speed(p.speed);
      cacheLabel.textContent = pct(p.cache);
      guide.style.opacity = inspecting ? '.45' : '0';
      guide.style.transform = `translate(${x(i)}px,0)`;
      speedDot.style.transform = `translate(${x(i)}px,${y(p.speed,max)}px)`;
      cacheDot.style.display = p.cache == null ? 'none' : '';
      if (p.cache != null) cacheDot.style.transform = `translate(${x(i)}px,${y(p.cache,1)}px)`;
    }
    svg.onpointermove = event => {
      const bounds = svg.getBoundingClientRect();
      const fraction = ((event.clientX - bounds.left) * 256 / bounds.width - 7) / 242;
      select(Math.round(Math.max(0, Math.min(1, fraction)) * (points.length - 1)));
    };
    svg.onkeydown = event => {
      if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      select(Math.max(0, Math.min(points.length - 1, index + (event.key === 'ArrowLeft' ? -1 : 1))));
    };
    svg.onpointerleave = svg.onblur = () => select(lastIndex, false);
    select(lastIndex, false);
  }

  let id, rate, working, syncing, lastStats, lastLocale, lastWorking;
  const isOpen = () => panel.matches(':popover-open');
  function setOriginX(anchor, width, left) {
    const center = (anchor.left + anchor.right) / 2 - left;
    const ox = width > 32 ? Math.max(16, Math.min(width - 16, center)) : width / 2;
    panel.style.setProperty('--ox', ox + 'px');
  }
  function preparePlacement(anchor) {
    const above = anchor.top - 18;
    const below = innerHeight - anchor.bottom - 18;
    const openAbove = above >= 220 || above >= below;
    panel.dataset.side = openAbove ? 'top' : 'bottom';
    $('article').style.maxHeight = Math.max(80, openAbove ? above : below) + 'px';
    const width = Math.min(314, Math.max(0, innerWidth - 20));
    const left = Math.max(10, Math.min(innerWidth - width - 10, anchor.right - width));
    setOriginX(anchor, width, left);
    return openAbove;
  }
  function place(anchor = button.getBoundingClientRect(), openAbove) {
    if (!isOpen()) return;
    if (openAbove == null) openAbove = preparePlacement(anchor);
    const width = panel.offsetWidth;
    const left = Math.max(10, Math.min(innerWidth - width - 10, anchor.right - width));
    const top = Math.max(10, openAbove ? anchor.top - panel.offsetHeight - 8 : anchor.bottom + 8);
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    if (width) setOriginX(anchor, width, left);
  }
  const position = () => place();
  function renderContent() {
    const stats = getStats(id);
    const header = $('header');
    header.textContent = t('stats');
    if (syncing) {
      const current = document.createElement('span');
      current.textContent = t('syncing');
      header.append(current);
    }
    const history = stats?.recent ?? [];
    if (lastStats !== stats || lastLocale !== i18n.locale || working !== lastWorking) {
      lastWorking = working;
      lastStats = stats;
      lastLocale = i18n.locale;
      const last = history.at(-1);
      const turns = (stats?.turns ?? 0) + (working && !stats?.active ? 1 : 0);
      const tokens = stats?.tokens ?? 0;
      $('#summary').innerHTML =
        row('counts', count(turns) + ' / ' + count(stats?.requests ?? 0)) +
        row('tokens', `<span title="${count(tokens)}">${compact.format(tokens)}</span>`) +
        row('average', speed(stats?.average)) + row('peak', speed(stats?.peak)) +
        row('last', speed(last?.speed)) + row('cache', pct(stats?.cache));
      drawChart(history);
      $('#last').innerHTML = '<hr>' + row('modelTime', duration(stats?.modelMs)) +
        row('toolTime', duration(stats?.toolMs)) + row('turnFirst', duration(stats?.lastTurn?.first));
    }
  }
  function render() {
    renderContent();
    position();
  }
  function close() {
    if (isOpen()) panel.hidePopover();
  }
  const observer = new ResizeObserver(position);
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  // Keep mouse clicks from moving focus out of the editor. Tab can still focus the button.
  button.onmousedown = event => {
    if (event.button === 0) event.preventDefault();
  };
  button.onclick = event => {
    event.stopPropagation();
    if (isOpen()) return close();
    if (!panel.isConnected) document.body.append(panel);
    renderContent();
    const anchor = button.getBoundingClientRect();
    const openAbove = preparePlacement(anchor);
    panel.showPopover({ source:button });
    place(anchor, openAbove);
  };
  panel.ontoggle = () => {
    button.setAttribute('aria-expanded', String(isOpen()));
    if (isOpen()) {
      observer.observe(button.parentNode);
      window.addEventListener('resize', position);
      document.addEventListener('scroll', position, true);
    } else detach();
  };
  function detach() {
    observer.disconnect();
    window.removeEventListener('resize', position);
    document.removeEventListener('scroll', position, true);
  }
  return {
    isOpen, stats: getStats,
    update(threadId, value, active, waiting) {
      const changed = id !== threadId || rate !== value || working !== active || syncing !== waiting ||
        lastStats !== getStats(threadId) || lastLocale !== i18n.locale;
      id = threadId;
      rate = value;
      working = active;
      syncing = waiting;
      const title = t('stats');
      if (panel.getAttribute('aria-label') !== title) panel.setAttribute('aria-label', title);
      if (isOpen() && changed) render();
    },
    close,
    dispose() {
      detach();
      panel.ontoggle = null;
      button.onmousedown = null;
      button.onclick = null;
      panel.remove();
    }
  };
}
