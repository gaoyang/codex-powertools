// Runs in the Codex renderer. Only the working indicator and composer controls are inspected.
export function installAppearance(view, css, limit, mountComposer, createProgram, preview) {
  const key = 'codex-powertools.appearance.v1';
  const defaults = { composer:true, sidebar:true, composerPalette:'accent', sidebarPalette:'sync',
    composerSpeed:100, sidebarSpeed:100, sidebarStyle:'sweep', custom:['#3488ff','#46c5d8','#a48bfa'] };
  const palettes = {
    accent:['Codex', ['#367ff5','#91c3ff','#367ff5']],
    gemini:['Gemini',['#4285f4','#9b72cb','#eb4335','#fa8c33','#fabc05','#34a853']],
    aurora:['极光',['#29e09e','#26bdfa','#7561fa','#db70fa']],
    colorful:['炫彩',['#33d170','#2e94f2','#ad57f2','#fa57a3','#fa9e38']],
    neon:['霓虹',['#00d6fa','#4766ff','#d133fa','#fa3394']],
    quota:['额度色',['#0d9488','#34d399','#0d9488']],
    custom:['自定义', defaults.custom]
  };
  let settings;
  function load() {
    let value;
    try { value = JSON.parse(localStorage.getItem(key)); } catch {}
    settings = { ...defaults };
    for (const kind of ['composer','sidebar']) {
      if (typeof value?.[kind] === 'boolean') settings[kind] = value[kind];
      const palette = value?.[kind + 'Palette'];
      if (Object.hasOwn(palettes, palette) || (kind === 'sidebar' && palette === 'sync')) settings[kind+'Palette'] = palette;
      const speed = value?.[kind+'Speed'];
      if (Number.isInteger(speed) && speed >= 25 && speed <= 200) settings[kind+'Speed'] = speed;
    }
    if (Array.isArray(value?.custom) && value.custom.length === 3 && value.custom.every(c => /^#[a-f0-9]{6}$/i.test(c))) settings.custom = value.custom;
    if (['sweep','pulse-inner','pulse-outside'].includes(value?.sidebarStyle)) settings.sidebarStyle = value.sidebarStyle;
  }
  load();
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css + '\n@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-play-state:paused!important;animation-delay:-1.3s!important}}');
  const decorations = new Map();
  const force = { composer: Boolean(preview?.composer && settings.composer), sidebar: Boolean(preview?.sidebar && settings.sidebar) };
  let attached = false;
  const sample = kind => view.querySelector('#' + kind + '-sample');
  const rootStyle = document.createElement('style');
  rootStyle.textContent = '[data-cpt-beam-position]{position:relative!important}';
  const probe = document.createElement('span');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;color:var(--color-token-focus-border,var(--color-text-info,#367ff5))';
  function colors(name) {
    if (name === 'custom') return settings.custom;
    if (name === 'quota') {
      const used = [limit?.primary, limit?.secondary].filter(w => w && (!w.resetsAt || w.resetsAt * 1000 > Date.now())).map(w => w.used);
      if (!used.length) name = 'accent';
      else if (Math.max(...used) > 80) return ['#dc2626','#f87171','#dc2626'];
      else if (Math.max(...used) > 50) return ['#d97706','#fbbf24','#d97706'];
    }
    if (name === 'accent') return [getComputedStyle(probe).color,'#95c6ff',getComputedStyle(probe).color];
    return palettes[name][1];
  }
  function create(target, kind) {
    const layer = document.createElement('span');
    layer.setAttribute('aria-hidden','true');
    layer.dataset.cptBeam = kind;
    layer.style.cssText = 'position:absolute;inset:0;z-index:3;pointer-events:none;border-radius:inherit;display:block';
    const style = getComputedStyle(target);
    if (kind === 'composer' && style.overflow !== 'visible') layer.style.overflow = 'clip';
    if (style.position === 'static') target.setAttribute('data-cpt-beam-position','');
    target.append(layer);
    const root = layer.attachShadow({ mode:'open' });
    let composer;
    if (kind === 'composer') composer = mountComposer(root, createProgram);
    else {
      root.adoptedStyleSheets = [sheet];
      const body = document.createElement('span');
      body.className = 'agy-sb-beam-layer';
      for (const [outer, inner] of [['glow','plume'],['border','edge']]) {
        const part = document.createElement('span');
        part.className = 'agy-sb-beam-' + outer;
        part.innerHTML = '<span class="agy-sb-fade"><span class="agy-sb-slide"><span class="agy-sb-' + inner + '"><span class="agy-sb-p1"></span><span class="agy-sb-p2"></span><span class="agy-sb-p3"></span></span></span></span>';
        body.append(part);
      }
      root.append(body);
    }
    return { layer, composer, signature:'' };
  }
  function remove(target, entry) {
    entry.composer?.dispose();
    entry.layer.remove();
    target.removeAttribute('data-cpt-beam-position');
    decorations.delete(target);
  }
  const workingRow = '[data-app-action-sidebar-thread-row]';
  const stop = 'button:is([aria-label="Stop"],[aria-label="停止"],[aria-label="停止生成"],[data-testid="stop-button"])';
  function sync() {
    if (!attached) return;
    const wanted = new Map();
    const rows = [...document.querySelectorAll(workingRow)];
    // Codex uses role=status on the working spinner. Other row indicators use role=img or plain text.
    const running = rows.filter(row => row.querySelector('[role="status"][aria-label]'));
    const active = running.some(row => row.getAttribute('data-app-action-sidebar-thread-active') === 'true');
    if (settings.composer) {
      for (const root of document.querySelectorAll('[data-codex-composer-root]')) {
        if (!force.composer && !active && !root.querySelector(stop)) continue;
        // The home composer rounds its body. A thread rounds the surrounding scroll container.
        const surface = root.querySelector('[data-composer-surface-variant]');
        const frame = surface && getComputedStyle(surface).borderRadius !== '0px' ? surface :
          root.querySelector('[data-composer-body]') || root.querySelector('[data-composer-input]') || root;
        if (frame.querySelector('textarea,[contenteditable="true"]')) wanted.set(frame,'composer');
      }
    }
    if (settings.sidebar) {
      for (const row of running) wanted.set(row,'sidebar');
      if (force.sidebar && !running.length && rows.length) wanted.set(rows.find(r => r.getAttribute('data-app-action-sidebar-thread-active') === 'true') || rows[0],'sidebar');
    }
    for (const kind of ['composer','sidebar']) {
      if (settings[kind] && sample(kind).checkVisibility() && view.host.isConnected && !view.querySelector('#settings').hidden) wanted.set(sample(kind),kind);
    }
    for (const [target, entry] of decorations) if (!wanted.has(target) || entry.layer.parentNode !== target) remove(target, entry);
    if (!wanted.size) return;
    const dark = document.documentElement.classList.contains('dark') || getComputedStyle(probe).colorScheme === 'dark';
    for (const [target, kind] of wanted) {
      const entry = decorations.get(target) || create(target,kind);
      decorations.set(target,entry);
      const palette = settings[kind+'Palette'] === 'sync' ? settings.composerPalette : settings[kind+'Palette'];
      const stops = colors(palette), speed = settings[kind+'Speed'] / 100;
      const signature = [palette, stops, speed, settings.sidebarStyle, dark].join('|');
      if (entry.signature === signature) continue;
      entry.signature = signature;
      if (entry.composer) entry.composer.update(stops,speed,dark);
      else {
        const layer = entry.layer;
        layer.dataset.style = settings.sidebarStyle;
        layer.dataset.palette = palette;
        layer.toggleAttribute('data-dark',dark);
        layer.style.setProperty('--agy-sb-beam-speed',speed);
        for (let i = 0; i < 6; ++i) {
          const pos = i * (stops.length - 1) / 5, lo = Math.floor(pos), hi = Math.ceil(pos);
          layer.style.setProperty('--agy-stop-'+i, lo === hi ? stops[lo] :
            'color-mix(in srgb,' + stops[lo] + ' ' + Math.round((hi-pos)*100) + '%,' + stops[hi] + ')');
        }
      }
    }
  }
  function paint() {
    for (const kind of ['composer','sidebar']) {
      const group = view.querySelector('#' + kind + '-options');
      group.querySelector('input[type=checkbox]').checked = settings[kind];
      group.querySelector('fieldset').disabled = !settings[kind];
      for (const button of group.querySelectorAll('[data-palette]')) {
        const name = button.dataset.palette;
        button.setAttribute('aria-pressed', name === settings[kind+'Palette']);
        button.style.setProperty('--swatch','linear-gradient(125deg,' + colors(name === 'sync' ? settings.composerPalette : name).join(',') + ')');
      }
      const editor = group.querySelector('.custom-colors');
      editor.hidden = settings[kind+'Palette'] !== 'custom';
      [...editor.querySelectorAll('input')].forEach((input,i) => { input.value = settings.custom[i]; });
      const speed = settings[kind+'Speed'];
      group.querySelector('input[type=range]').value = speed;
      group.querySelector('output').textContent = (Math.round(speed / 10) / 10).toFixed(1) + '×';
      const preview = group.querySelector('.try');
      preview.textContent = force[kind] ? '停止预览' : '在工作区预览';
      preview.setAttribute('aria-pressed', force[kind]);
    }
    view.querySelector('#sidebar-style').value = settings.sidebarStyle;
    sync();
  }
  let storageAvailable = true;
  function save(prop, value) {
    if (storageAvailable) load();
    settings[prop] = value;
    if (value === false) force[prop] = false;
    try { localStorage.setItem(key,JSON.stringify(settings)); }
    catch { storageAvailable = false; view.querySelector('#settings-status').textContent = '当前窗口无法保存设置，已临时应用。'; }
    paint();
  }
  for (const kind of ['composer','sidebar']) {
    const group = view.querySelector('#' + kind + '-options');
    group.querySelector('input[type=checkbox]').onchange = e => save(kind, e.target.checked);
    group.querySelector('input[type=range]').oninput = e => save(kind+'Speed',Number(e.target.value));
    group.querySelector('.try').onclick = () => { force[kind] = !force[kind]; paint(); };
    const choices = kind === 'sidebar' ? { sync:['跟随输入框',palettes.accent[1]], ...palettes } : palettes;
    const editor = group.querySelector('.custom-colors');
    for (const [index,color] of settings.custom.entries()) {
      const input = document.createElement('input');
      input.type = 'color';
      input.value = color;
      input.setAttribute('aria-label','色标 ' + (index+1));
      input.oninput = () => save('custom',settings.custom.map((v,i) => i === index ? input.value : v));
      editor.append(input);
    }
    for (const [name,[label]] of Object.entries(choices)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.palette = name;
      button.textContent = label;
      button.onclick = () => save(kind+'Palette',name);
      group.querySelector('.palettes').append(button);
    }
  }
  view.querySelector('#sidebar-style').onchange = e => save('sidebarStyle',e.target.value);
  const storage = e => { if (e.key === key || e.key === null) { load(); paint(); } };
  function dispose() {
    window.removeEventListener('storage',storage);
    for (const [target, entry] of decorations) remove(target,entry);
    rootStyle.remove();
    probe.remove();
  }
  function attach() {
    document.head.append(rootStyle);
    document.body.append(probe);
    try { paint(); } catch (err) { dispose(); throw err; }
    window.addEventListener('storage',storage);
    attached = true;
  }
  return { attach, sync, dispose, previewState: () => ({ ...force }), setQuota(next) { limit = next; sync(); } };
}
