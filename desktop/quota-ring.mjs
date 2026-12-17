// Runs in the desktop renderer. Keep the native button, progress paths and Radix popups intact.
export function installQuotaRing(i18n) {
  const { t } = i18n;
  const style = document.createElement('style');
  style.textContent = `
    [data-pt-meter] {
      display:inline-flex;align-items:center;justify-content:center;direction:ltr;
      color:var(--color-text-primary,currentColor);font:700 10px/1 system-ui;
      font-variant-numeric:tabular-nums;letter-spacing:normal
    }
    /* The 30px SVG overflows its 28px host. Auto margins would put all overflow on one side. */
    [data-pt-meter] > svg {
      position:absolute;inset:50% auto auto 50%!important;margin:0!important;
      width:30px!important;height:30px!important;transform:translate(-50%,-50%)
    }
    [data-pt-meter] > svg + span {display:none!important}
    [data-pt-meter]::before {content:attr(data-pt-meter)}
    [data-pt-meter]::after {content:"%";font-size:6.5px;font-weight:600}
    [data-pt-meter="100"]::before {font-size:7.5px;letter-spacing:-.3px}
    [data-pt-meter="100"]::after {font-size:6px}
    [data-pt-level="normal"] {color:light-dark(#087e63,#52d6ab)!important}
    [data-pt-level="low"] {color:light-dark(#ad5700,#ffb657)!important}
    [data-pt-level="critical"] {color:light-dark(#c52f3e,#ff7474)!important}
    [data-pt-reset]::after {
      content:attr(data-pt-reset);display:block;font-size:11px;line-height:15px;
      font-weight:400;opacity:.78;white-space:nowrap;
      text-autospace:no-autospace;letter-spacing:normal;word-spacing:normal
    }
    [role="tooltip"] [data-pt-reset] + [data-pt-reset] {margin-top:5px}
    [role="menuitem"]:has([data-pt-reset]) {height:auto!important;padding-block:5px}
    [role="menuitem"] [data-pt-reset] {text-align:end}
  `;
  document.head.append(style);
  const marks = new Map();
  function mark(node, key, value) {
    if (node.getAttribute(key) !== value) node.setAttribute(key, value);
    marks.set(node, key);
  }
  function clear() {
    for (const [node, key] of marks) node.removeAttribute(key);
    marks.clear();
  }
  // The rail owns menu.rows even when the menu is closed. Each item passes
  // row.hover.text to the native tooltip without formatting it.
  function nativeRows(button) {
    const key = Object.keys(button).find(k => k.startsWith('__reactFiber'));
    if (!key) return;
    let owner;
    for (let fiber = button[key]; fiber; fiber = fiber.return) {
      if (!owner && Array.isArray(fiber.memoizedProps?.menu?.rows)) owner = fiber;
      if (!fiber.return && owner) {
        // A DOM node can still point to the previous React tree after a refresh.
        const current = fiber.stateNode?.current;
        const active = current && current !== fiber ? owner.alternate : owner;
        return active?.memoizedProps?.menu?.rows;
      }
    }
  }

  function countdown(w, now) {
    if (!Number.isFinite(w?.resetsAt)) return t('sidebarQuota.unknown');
    const left = Math.ceil((w.resetsAt * 1000 - now) / 60000);
    if (left <= 0) return t('sidebarQuota.pending');
    const days = Math.floor(left / 1440);
    const hours = Math.floor(left % 1440 / 60);
    const duration = days ? { days, hours } : { hours, minutes: left % 60 };
    const { locale } = i18n;
    let time;
    // Match Settings > Usage, including the trailing zero in whole days and hours.
    if (Intl.DurationFormat?.supportedLocalesOf(locale).length) {
      time = new Intl.DurationFormat(locale, {
        style: locale === 'en' ? 'narrow' : 'short',
        hoursDisplay: days ? 'always' : 'auto',
        minutesDisplay: days ? 'auto' : 'always'
      }).format(duration);
      if (locale === 'zh-CN') time = time.replace(/\s/g, '').replace('分钟', '分');
    } else {
      time = Object.entries(duration)
        .filter(([key, n]) => key !== 'hours' || days || n)
        .map(([key, n]) => t('sidebarQuota.' + key, { n }))
        .join(locale === 'en' ? ' ' : '');
    }
    return t('sidebarQuota.reset', { time });
  }

  function sync(quota, now = Date.now()) {
    const button = document.querySelector('#app-shell-sidebar button[aria-haspopup="menu"][aria-description]:has(path[stroke="var(--color-usage-meter-track)"])');
    const svg = button?.querySelector('path[stroke="var(--color-usage-meter-track)"]')?.ownerSVGElement;
    // The native description follows the same order as the two arcs and popup rows.
    const values = Array.from(button?.getAttribute('aria-description')?.matchAll(/(\d+)\s*[%％]/g) ?? [], m => Number(m[1]));
    const arcs = svg?.querySelectorAll(':scope > g');
    if (values.length !== 2 || arcs?.length !== 2 || values.some(n => n > 100)) {
      clear();
      return;
    }
    const previous = new Map(marks);
    marks.clear();
    mark(svg.parentElement, 'data-pt-meter', String(Math.min(...values)));
    arcs.forEach((arc, i) => mark(arc, 'data-pt-level', values[i] <= 10 ? 'critical' : values[i] <= 20 ? 'low' : 'normal'));

    const tooltip = document.getElementById(button.getAttribute('aria-describedby'));
    const menu = document.getElementById(button.getAttribute('aria-controls'));
    const lines = tooltip?.querySelectorAll('[role="tooltip"] > span > span');
    const items = menu?.querySelectorAll('[data-menu-row-content] > span:last-child');
    const rows = (lines?.length || items?.length) && nativeRows(button);
    for (const list of [lines, items]) {
      if (!list?.length) continue;
      [300, 10080].forEach((minutes, i) => {
        const node = list[i];
        if (!node || !/[%％]/.test(node.textContent)) return;
        const row = rows?.[i];
        const hover = row?.hover?.text;
        const percent = /(\d+)\s*[%％]/.exec(row?.value?.text);
        if (typeof hover === 'string' && hover.trim() && Number(percent?.[1]) === values[i]) {
          mark(node, 'data-pt-reset', hover);
          return;
        }
        const w = [quota?.primary, quota?.secondary].find(w => w?.minutes === minutes);
        const matches = (!quota?.limitId || quota.limitId === 'codex') && Math.round(100 - w?.used) === values[i];
        mark(node, 'data-pt-reset', countdown(matches ? w : null, now));
      });
    }
    for (const [node, key] of previous) if (!marks.has(node)) node.removeAttribute(key);
  }
  return { sync, dispose() { clear(); style.remove(); } };
}
