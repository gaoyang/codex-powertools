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
      article {
        --ink:light-dark(#212228,#f0f1f4);--dim:light-dark(#656771,#a6a8b0);
        --line:light-dark(#e4e5ea,#303139);--blue:light-dark(#2464df,#659aff);--green:light-dark(#148366,#72ce9e);
        box-sizing:border-box;width:min(314px,calc(100vw - 20px));max-height:calc(100vh - 20px);
        overflow:auto;overscroll-behavior:contain;padding:16px;border:1px solid var(--line);border-radius:16px;
        color:var(--ink);--surface:light-dark(#fff,#17181d);background:var(--surface);box-shadow:0 8px 34px #0002,0 2px 6px #0001;
        font:13px/1.45 system-ui;font-variant-numeric:tabular-nums;-webkit-app-region:no-drag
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
    </style>
    <article><header></header><div id="summary"></div><div id="trend"></div><div id="last"></div></article>`;
  const $ = selector => view.querySelector(selector);
  const speed = value => value == null ? '—' : '≈' + value.toFixed(1) + ' tok/s';
  const pct = value => value == null ? '—' : (100 * value).toFixed(1) + '%';
  const seconds = value => value == null ? '—' : (value / 1000).toFixed(2) + ' s';
  const row = (key, value) => '<section>' + t(key) + '<b>' + value + '</b></section>';

  const count = n => n.toLocaleString(i18n.intlLocale);
  function drawChart(points, live) {
    const trend = $('#trend');
    if (!points.length) {
      trend.replaceChildren();
      return;
    }
    const mean = live
      ? points.reduce((sum, p) => sum + p.speed, 0) / points.length
      : points.reduce((sum, p) => sum + p.output, 0) * 1000 / points.reduce((sum, p) => sum + p.duration, 0);
    const max = Math.max(1, ...points.map(p => p.speed)) * 1.12;
    const x = i => points.length === 1 ? 128 : 7 + i * 242 / (points.length - 1);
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
    const title = live ? t('liveTrend') : t('trend', { count:points.length });
    const average = t('mean', { rate:speed(mean) });
    const marker = color => `<g fill="var(--${color})"><circle r="7" opacity=".17"/><circle r="3.5" stroke="var(--surface)" stroke-width="1.5"/></g>`;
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
        <path id="guide" d="M0 3V86" stroke="var(--dim)" opacity=".45" stroke-dasharray="2 3"/>
        ${marker('green')}${marker('blue')}
      </svg>
      <footer><span>${t(live ? 'liveSpeed' : 'speed')} <b></b></span><span ${live ? 'hidden' : ''}>${t('cache')} <b></b></span></footer>
    </figure>`;
    const svg = $('svg');
    const [cacheDot, speedDot] = svg.querySelectorAll('g');
    const [rateLabel, cacheLabel] = trend.querySelectorAll('footer b');
    let index = points.length - 1;
    function select(i, inspecting = true) {
      index = i;
      const p = points[i];
      $('figcaption b').textContent = inspecting && !live ? t('point', { number:p.number }) : title;
      const detail = live ? seconds(p.duration) : count(p.output) + ' tok · ' + seconds(p.duration);
      $('figcaption span').textContent = inspecting ? detail : average;
      rateLabel.textContent = speed(p.speed);
      cacheLabel.textContent = pct(p.cache);
      $('#guide').style.display = inspecting ? '' : 'none';
      $('#guide').setAttribute('transform', 'translate(' + x(i) + ' 0)');
      speedDot.setAttribute('transform', `translate(${x(i)} ${y(p.speed,max)})`);
      cacheDot.style.display = p.cache == null ? 'none' : '';
      if (p.cache != null) cacheDot.setAttribute('transform', `translate(${x(i)} ${y(p.cache,1)})`);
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
    svg.onpointerleave = svg.onblur = () => select(points.length - 1, false);
    select(points.length - 1, false);
  }

  let id, rate, estimated, lastStats, lastLocale, samples, lastSample;
  const isOpen = () => panel.matches(':popover-open');
  function position() {
    if (!isOpen()) return;
    const anchor = button.getBoundingClientRect();
    const above = anchor.top - 18;
    const below = innerHeight - anchor.bottom - 18;
    const openAbove = above >= 220 || above >= below;
    $('article').style.maxHeight = Math.max(80, openAbove ? above : below) + 'px';
    const left = Math.min(innerWidth - panel.offsetWidth - 10, anchor.right - panel.offsetWidth);
    const top = openAbove ? anchor.top - panel.offsetHeight - 8 : anchor.bottom + 8;
    panel.style.left = Math.max(10, left) + 'px';
    panel.style.top = Math.max(10, top) + 'px';
  }
  function render() {
    const stats = getStats(id);
    const header = $('header');
    header.textContent = t('stats');
    if (estimated && rate >= 0.05) {
      const current = document.createElement('span');
      current.textContent = t('live') + ' ' + speed(rate);
      header.append(current);
    }
    const history = stats?.recent ?? [];
    const sample = history.length ? undefined : samples?.at(-1);
    if (lastStats !== stats || lastLocale !== i18n.locale || sample !== lastSample) {
      lastSample = sample;
      lastStats = stats;
      lastLocale = i18n.locale;
      const last = history.at(-1);
      $('#summary').innerHTML = stats ?
        row('counts', count(stats.turns) + ' / ' + (stats.requests || !stats.tokens ? count(stats.requests) : '—')) +
        row('tokens', `<span title="${count(stats.tokens)}">${compact.format(stats.tokens)}</span>`) + row('cache', pct(stats.cache)) +
        row('average', speed(stats.average)) + row('peak', speed(stats.peak)) : '';
      drawChart(sample ? samples : history, Boolean(sample));
      $('#last').innerHTML = last ? '<hr>' + row('last', speed(last.speed)) +
        row('output', count(last.output)) : '';
      if (stats?.lastTurn) {
        $('#last').insertAdjacentHTML('beforeend', row('turnFirst', seconds(stats.lastTurn.first)) +
          row('totalTime', seconds(stats.lastTurn.duration)));
      }
    }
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
    panel.showPopover({ source:button });
    render();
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
    update(threadId, value, estimate, trend) {
      const stats = getStats(threadId);
      const sampleChanged = !stats?.recent.length && trend?.at(-1) !== lastSample;
      const changed = sampleChanged || id !== threadId || rate !== value || estimated !== estimate ||
        lastStats !== stats || lastLocale !== i18n.locale;
      samples = trend;
      id = threadId;
      rate = value;
      estimated = estimate;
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
