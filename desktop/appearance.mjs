// Runs in the Codex renderer. Decorates the native controls in place.
export function installAppearance(view, css, limit, mountComposer, createProgram, preview, powerSliderCss, i18n, composerEffects = {}, menuRow, agy, agyDetected = false, latestTurns = {}, mountTurnPanel, onTimingRefresh) {
  const tr = (k, fallback, params) => (i18n ? i18n.t(k, params) : fallback);
  const key = 'codex-powertools.appearance.v1';
  const effects = new Map(Object.entries(composerEffects).filter(([, mount]) => typeof mount === 'function'));
  const firstEffect = effects.keys().next().value;
  const defaults = { turnTiming:true, composer:true, composerEffectEnabled:false, composerEffect:firstEffect, buddySize:100, sidebar:true, activeThreads:true, powerSlider:true, composerPalette:'colorful', sidebarPalette:'sync',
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
    const effect = value?.composerEffect ?? (value?.composerParticles === true ? 'pixels' : undefined);
    if (effects.has(effect)) settings.composerEffect = effect;
    const size = value?.buddySize;
    if (Number.isInteger(size) && size >= 50 && size <= 150 && size % 5 === 0) settings.buddySize = size;
    settings.composerEffectEnabled = typeof value?.composerEffectEnabled === 'boolean'
      ? value.composerEffectEnabled : effects.has(effect);
    // Leave the automatic default unset when saving unrelated preferences.
    if (typeof value?.agyMentions === 'boolean') settings.agyMentions = value.agyMentions;
    if (typeof value?.turnTiming === 'boolean') settings.turnTiming = value.turnTiming;
    if (typeof value?.activeThreads === 'boolean') settings.activeThreads = value.activeThreads;
    if (typeof value?.powerSlider === 'boolean') settings.powerSlider = value.powerSlider;
  }
  load();
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css + '\n@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-play-state:paused!important;animation-delay:-1.3s!important}}');
  const decorations = new Map();
  const force = { composer: Boolean(preview?.composer && settings.composer), sidebar: Boolean(preview?.sidebar && settings.sidebar) };
  const effectToggle = view.querySelector('#composer-effect-enabled');
  const buddyOptions = view.querySelector('#composer-buddy-size');
  const buddySize = buddyOptions?.querySelector('input[type=range]');
  const effectChoices = view.querySelectorAll('[data-composer-effect]');
  const effectSample = view.querySelector('#composer-effect-sample');
  const effectSampleSend = view.querySelector('#composer-effect-sample-send');
  let attached = false;
  const sample = kind => view.querySelector('#' + kind + '-sample');
  const frameCss = ':is([data-cpt-beam-position],[data-cpt-timing-anchor]){position:relative!important}\n'
    + '[data-cpt-composer-effect-host]{isolation:isolate}\n'
    + '[data-cpt-composer-effect-host] :is([data-composer-leading-controls],[data-composer-trailing-controls]){background-color:transparent!important}\n';
  const rootStyle = document.createElement('style');
  rootStyle.textContent = frameCss + (powerSliderCss || '');
  const viewStyle = document.createElement('style');
  viewStyle.textContent = rootStyle.textContent;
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
    const mountEffect = effects.get(kind);
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;border-radius:inherit;display:block';
    layer.style.zIndex = mountEffect ? '-1' : '3';
    if (mountEffect) {
      // Keep the effect above the composer's own surface and below its text and controls.
      target.setAttribute('data-cpt-composer-effect-host','');
      layer.setAttribute('data-cpt-composer-effect',kind);
      layer.style.overflow = 'clip';
    } else layer.dataset.cptBeam = kind;
    const style = getComputedStyle(target);
    if (kind === 'composer' && style.overflow !== 'visible') layer.style.overflow = 'clip';
    if (style.position === 'static') target.setAttribute('data-cpt-beam-position','');
    target.append(layer);
    const root = layer.attachShadow({ mode:'open' });
    let composer, effect;
    if (kind === 'composer') composer = mountComposer(root, createProgram);
    else if (mountEffect) effect = mountEffect(layer, root);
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
    return { layer, kind, composer, effect, signature:'' };
  }
  function remove(target, entry) {
    entry.composer?.dispose();
    entry.effect?.dispose();
    entry.layer.remove();
    if (entry.layer.hasAttribute('data-cpt-composer-effect')) target.removeAttribute('data-cpt-composer-effect-host');
    target.removeAttribute('data-cpt-beam-position');
    decorations.delete(target);
  }
  const workingRow = '[data-app-action-sidebar-thread-row]';
  const stop = 'button:is([aria-label="Stop"],[aria-label="停止"],[aria-label="停止生成"],[data-testid="stop-button"])';
  const send = 'button:is([data-testid="send-button"],[aria-label="Send"],[aria-label="发送"],[type="submit"])';
  const primaryAction = 'button:not([data-composer-voice-start]):has(> svg.icon-primary-action)';
  const editor = 'textarea,[contenteditable="true"]';
  const codexEditor = '[data-codex-composer]';
  const sharedEditor = '[data-composer-markdown],.ProseMirror';
  const composerRoot = '[data-codex-composer-root]';
  const chatRoot = '[data-chatgpt-composer]';
  const composerSurface = '[data-composer-surface-variant]';
  const stopAction = 'button.size-token-button-composer.bg-neutral-solid.text-neutral-solid';
  function visibleMatch(root, selector) {
    return [...root.querySelectorAll(selector)].find(input => !input.closest('[inert]') && input.checkVisibility());
  }
  const sliders = new Map();
  const sliderSelector = '[data-model-picker-power-slider]';
  const sliderPart = name => '[class^="' + name + '-"], [class*=" ' + name + '-"]';
  const sliderThumbSelector = sliderPart('ThumbScale');
  const sliderRangeSelector = sliderPart('Range');
  const sliderTrackSelector = sliderPart('Track');
  const sliderFieldSelector = sliderPart('Field');
  const webglGuardKey = Symbol.for('codex-powertools.power-slider-webgl-guard');
  let webglGuarded = false;
  function acquireWebglGuard() {
    if (webglGuarded || typeof HTMLCanvasElement === 'undefined') return;
    let state = globalThis[webglGuardKey];
    if (!state) {
      const original = HTMLCanvasElement.prototype.getContext;
      const wrapped = function (type, attrs) {
        if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
          // Only suppress the legacy canvas we replace. The orbit renderer also
          // drives native ticks and lenses, including when our layer is absent.
          const range = this.closest?.(sliderRangeSelector);
          const container = range?.closest(sliderSelector);
          const parts = container && sliderParts(container);
          if (parts && parts.range === range && !parts.field) return null;
        }
        return original.call(this, type, attrs);
      };
      state = { count: 0, original, wrapped };
      globalThis[webglGuardKey] = state;
      HTMLCanvasElement.prototype.getContext = wrapped;
    }
    state.count++;
    webglGuarded = true;
  }
  function releaseWebglGuard() {
    if (!webglGuarded) return;
    webglGuarded = false;
    const state = globalThis[webglGuardKey];
    if (!state) return;
    if (--state.count <= 0) {
      if (HTMLCanvasElement.prototype.getContext === state.wrapped) HTMLCanvasElement.prototype.getContext = state.original;
      delete globalThis[webglGuardKey];
    }
  }
  function syncPowerSliderGuard() {
    if (settings.powerSlider) acquireWebglGuard();
    else releaseWebglGuard();
  }
  const sliderRamps = {
    normal: [
      [[56,189,248], [59,130,246], [79,120,246], [99,102,241]],
      [[67,97,238],  [91,99,245],  [115,91,242], [136,84,240]],
      [[109,74,255], [140,77,245], [178,73,237], [201,75,224]],
      [[139,92,246], [192,70,245], [230,73,184], [244,98,141]]
    ],
    fast: [
      [[34,211,238], [56,189,248], [96,165,250], [129,140,248]],
      [[45,212,191], [56,178,252], [124,116,250],[168,85,247]],
      [[168,85,247], [124,124,250],[96,165,250], [217,70,239]],
      [[224,78,232], [150,117,250],[92,184,255], [244,85,166]]
    ]
  };
  function sampleRamp(ramp, ratio) {
    const pos = Math.max(0, Math.min(1, ratio)) * (ramp.length - 1);
    const lo = Math.floor(pos), hi = Math.ceil(pos), t = pos - lo;
    return ramp[lo].map((c, i) => {
      const n = ramp[hi][i];
      return 'rgb(' + Math.round(c[0] + (n[0] - c[0]) * t) + ' ' +
        Math.round(c[1] + (n[1] - c[1]) * t) + ' ' +
        Math.round(c[2] + (n[2] - c[2]) * t) + ')';
    });
  }
  function readSliderRatio(root, input) {
    const min = Number(input?.getAttribute('aria-valuemin') ?? 0);
    const max = Number(input?.getAttribute('aria-valuemax') ?? NaN);
    const now = Number(input?.getAttribute('aria-valuenow') ?? NaN);
    if (Number.isFinite(min) && Number.isFinite(max) && max > min && Number.isFinite(now)) {
      return Math.max(0, Math.min(1, (now - min) / (max - min)));
    }
    const ticks = root.querySelectorAll('[data-selected]');
    if (!ticks.length) return root.getAttribute('data-highlighted') === 'true' ? 1 : 0;
    let selected = 0;
    for (const tick of ticks) if (tick.getAttribute('data-selected') === 'true') selected++;
    return Math.max(0, Math.min(1, (Math.max(selected, 1) - 1) / Math.max(ticks.length - 1, 1)));
  }
  function mountSliderFill(root, thumb, range, field, clip, surface) {
    const track = range.parentNode;
    // Codex clips Field inside Range and counter-translates it to keep the
    // artwork stationary. Reuse both native transforms, including transitions
    // driven by inherited CSS variables that never mutate the thumb's style.
    if (field) {
      field.append(clip);
      track.setAttribute('data-cpt-power-glow', '');
      return () => track.removeAttribute('data-cpt-power-glow');
    }

    // Older pickers and the settings preview have no native artwork layer.
    range.after(clip);
    const halo = document.createElement('div');
    const haloMask = document.createElement('span');
    const haloClip = document.createElement('span');
    const haloSurface = document.createElement('span');
    halo.className = 'cpt-power-halo';
    haloMask.className = 'cpt-power-halo-mask';
    haloClip.className = 'cpt-power-clip';
    haloSurface.className = 'cpt-power-surface';
    halo.setAttribute('aria-hidden', 'true');
    haloClip.append(haloSurface);
    haloMask.append(haloClip);
    halo.append(haloMask);

    root.prepend(halo);

    // Mirror Codex's animated thumb edge using GPU-only translate3d pairs (zero clip-path repaint).
    // Newer pickers translate the enclosing rail, leaving ThumbScale stationary within it.
    const thumbRail = thumb.closest(sliderPart('ThumbRail'));
    let railGeometry;
    let lastEdge = '';
    const syncEdge = () => {
      let edge = thumb.style.left;
      if (!edge && (thumbRail || thumb.style.transform)) {
        // Motion writes a percentage plus a pixel correction on every drag frame.
        // Resolve this against cached geometry to avoid flushing layout after each write.
        const transform = thumbRail?.style.transform ?? '';
        const translation = /^translateX\((-?[\d.]+)%\)$/.exec(transform)
          ?? /^translateX\(calc\((-?[\d.]+)% ([+-]) ([\d.]+)px\)\)$/.exec(transform);
        const fraction = Number(translation?.[1] ?? 0) / 100;
        const pixels = (translation?.[2] === '-' ? -1 : 1) * Number(translation?.[3] ?? 0);
        if (!railGeometry || !translation) {
          const trackRect = track.getBoundingClientRect();
          const handle = thumb.getBoundingClientRect();
          const center = handle.left + handle.width / 2 - trackRect.left;
          if (trackRect.width > 0) {
            if (translation) {
              const width = thumbRail.getBoundingClientRect().width;
              railGeometry = { width, trackWidth: trackRect.width, base: center - fraction * width - pixels };
            } else {
              edge = 100 * Math.max(0, Math.min(1, center / trackRect.width)) + '%';
            }
          }
        }
        if (translation && railGeometry) {
          const { width, trackWidth, base } = railGeometry;
          edge = 100 * Math.max(0, Math.min(1, (base + fraction * width + pixels) / trackWidth)) + '%';
        }
        if (!translation) railGeometry = undefined;
      }
      if (!edge || edge === lastEdge) return;
      lastEdge = edge;
      const clipTx = 'translate3d(calc(' + edge + ' - 100%),0,0)';
      const surfaceTx = 'translate3d(calc(100% - ' + edge + '),0,0)';
      clip.style.transform = clipTx;
      surface.style.transform = surfaceTx;
      haloClip.style.transform = clipTx;
      haloSurface.style.transform = surfaceTx;
    };

    syncEdge();
    const resetGeometry = () => {
      railGeometry = undefined;
      syncEdge();
    };
    const thumbObserver = new MutationObserver(records => {
      if (records.some(record => record.target === thumb)) railGeometry = undefined;
      syncEdge();
    });
    const positionOptions = { attributes: true, attributeFilter: ['style'] };
    thumbObserver.observe(thumb, positionOptions);
    if (thumbRail) thumbObserver.observe(thumbRail, positionOptions);
    const trackObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(resetGeometry) : null;
    trackObserver?.observe(track);
    if (thumbRail) trackObserver?.observe(thumbRail);
    return () => {
      thumbObserver.disconnect();
      trackObserver?.disconnect();
      halo.remove();
    };
  }

  function sliderModelLabel(root) {
    const menu = root.closest('[role="menu"]');
    const label = menu?.querySelector('[data-model-picker-view-toggle] [data-model-selection-label]');
    return label?.querySelector('.truncate') ?? label;
  }

  function mountSliderFeedback(thumb, label) {
    const ripple = thumb && document.createElement('span');
    if (ripple) {
      ripple.className = 'cpt-power-ripple';
      ripple.setAttribute('aria-hidden', 'true');
      thumb.setAttribute('data-cpt-power-thumb', '');
      thumb.append(ripple);
    }
    let pulse, shine, previous;
    function clear() {
      pulse?.cancel();
      shine?.cancel();
      previous = undefined;
      label?.removeAttribute('data-cpt-power-name');
      for (const key of ['start', 'end', 'glow']) label?.style.removeProperty('--cpt-name-' + key);
    }
    function update(stops, ratio, fast, disabled, reduced) {
      if (disabled) return clear();
      if (label) {
        label.setAttribute('data-cpt-power-name', '');
        label.style.setProperty('--cpt-name-start', stops[0]);
        label.style.setProperty('--cpt-name-end', stops[3]);
        label.style.setProperty('--cpt-name-glow', Math.round(32 * ratio ** 2) + '%');
      }
      const state = ratio + '|' + fast;
      const changed = previous !== undefined && previous !== state;
      previous = state;
      if (!changed && !reduced) return;
      pulse?.cancel();
      shine?.cancel();
      if (reduced) return;
      pulse = ripple?.animate?.([
        { scale: '0.93', opacity: 0.85 },
        { scale: String(1.35 + 0.25 * ratio), opacity: 0 }
      ], { duration: 340, easing: 'ease-out' });
      shine = label?.animate?.([
        { backgroundPosition: '100% 50%' }, { backgroundPosition: '0% 50%' }
      ], { duration: 540, easing: 'ease-in-out' });
    }
    return { update, dispose() {
      clear();
      thumb?.removeAttribute('data-cpt-power-thumb');
      ripple?.remove();
    } };
  }

  function sliderParts(container) {
    const root = container.matches('[data-fast-mode]') ? container : container.querySelector('[data-fast-mode]');
    if (!root) return;
    const thumb = root.querySelector(sliderThumbSelector);
    const input = root.querySelector('[role="slider"]') ?? root.querySelector(sliderPart('ThumbInput'));
    let legacyRange;
    for (const range of root.querySelectorAll(sliderRangeSelector)) {
      if (!range.parentNode.matches(sliderTrackSelector)) continue;
      const field = range.querySelector(sliderFieldSelector);
      if (field) return { root, thumb, input, range, field, label: sliderModelLabel(root) };
      legacyRange ??= range;
    }
    // The native Field carries its own clipping geometry, even without a thumb.
    // A legacy range needs the thumb as a position source for our clipping.
    if (thumb && legacyRange) return { root, thumb, input, range: legacyRange, field: null, label: sliderModelLabel(root) };
  }

  function syncSliders(includeViewSample = false) {
    syncPowerSliderGuard();
    if (!settings.powerSlider) {
      for (const { cleanup } of sliders.values()) cleanup();
      sliders.clear();
      return;
    }
    const containers = new Set(document.querySelectorAll(sliderSelector));
    if (includeViewSample) {
      for (const container of view.querySelectorAll(sliderSelector)) containers.add(container);
    }
    const active = new Map();
    for (const container of containers) {
      const parts = sliderParts(container);
      if (parts) active.set(container, parts);
    }
    for (const [container, { parts, clip, cleanup }] of sliders) {
      const next = active.get(container);
      if (!next || !clip.isConnected || Object.keys(parts).some(key => parts[key] !== next[key])) {
        cleanup();
        sliders.delete(container);
      }
    }
    for (const [container, parts] of active) {
      if (sliders.has(container)) continue;
      const { root, thumb, input, range, field, label } = parts;
      const clip = document.createElement('span');
      const surface = document.createElement('span');
      const particlesA = document.createElement('span');
      const particlesB = document.createElement('span');
      clip.className = 'cpt-power-clip cpt-power-fill';
      surface.className = 'cpt-power-surface';
      particlesA.className = 'cpt-power-particles cpt-power-particles-a';
      particlesB.className = 'cpt-power-particles cpt-power-particles-b';
      clip.setAttribute('aria-hidden', 'true');
      surface.append(particlesA, particlesB);
      clip.append(surface);

      root.setAttribute('data-cpt-power-slider', '');
      range.setAttribute('data-cpt-power-range', '');
      const feedback = mountSliderFeedback(thumb, label);
      const detachFill = mountSliderFill(root, thumb, range, field, clip, surface);

      const animA = typeof particlesA.animate === 'function'
        ? particlesA.animate(
            [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(-144px,0,0)' }],
            { duration: 5400, iterations: Infinity, easing: 'linear' }
          )
        : null;
      const animB = typeof particlesB.animate === 'function'
        ? particlesB.animate(
            [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(-196px,0,0)' }],
            { duration: 4600, iterations: Infinity, easing: 'linear' }
          )
        : null;

      const reduceMedia = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
      let lastSig = '';
      const syncState = () => {
        const disabled = root.hasAttribute('data-disabled') || root.getAttribute('data-locked') === 'true';
        const fast = root.getAttribute('data-fast-mode') === 'true';
        const highlighted = root.getAttribute('data-highlighted') === 'true';
        const reduced = root.getAttribute('data-reduced-motion') === 'true' || Boolean(reduceMedia?.matches);
        const rawRatio = readSliderRatio(root, input);
        const ratio = highlighted ? 1 : rawRatio;
        const sig = [disabled, fast, highlighted, reduced, ratio.toFixed(3)].join('|');
        if (sig === lastSig) return;
        lastSig = sig;
        const stops = sampleRamp(fast ? sliderRamps.fast : sliderRamps.normal, ratio);
        for (let i = 0; i < 4; ++i) root.style.setProperty('--cpt-power-c' + i, stops[i]);
        feedback.update(stops, ratio, fast, disabled, reduced);
        const p1 = Math.min(1, 0.42 + ratio * 0.56 + (fast ? 0.14 : 0));
        const p2 = Math.min(1, 0.20 + ratio * 0.76 + (fast ? 0.18 : 0));
        const haloAlpha = fast
          ? 0.38 + ratio * 0.44
          : highlighted ? 0.52 : Math.max(0, (ratio - 0.15) * 0.42);
        root.style.setProperty('--cpt-power-p1-opacity', p1.toFixed(2));
        root.style.setProperty('--cpt-power-p2-opacity', p2.toFixed(2));
        root.style.setProperty('--cpt-power-halo-opacity', haloAlpha.toFixed(2));
        const rate = (0.35 + Math.pow(ratio, 1.35) * 2.15 + (highlighted ? 0.35 : 0)) * (fast ? 1.65 : 1);
        for (const anim of [animA, animB]) {
          if (!anim) continue;
          if (disabled || reduced) {
            if (anim.playState === 'running') anim.pause();
          } else {
            if (typeof anim.updatePlaybackRate === 'function') anim.updatePlaybackRate(rate);
            else anim.playbackRate = rate;
            if (anim.playState !== 'running') anim.play();
          }
        }
      };

      syncState();
      const stateObserver = new MutationObserver(syncState);
      stateObserver.observe(root, { subtree: true, attributes: true, attributeFilter: [
        'data-fast-mode', 'data-highlighted', 'data-disabled', 'data-locked', 'data-reduced-motion', 'data-selected',
        'aria-valuenow', 'aria-valuemin', 'aria-valuemax'
      ] });
      reduceMedia?.addEventListener?.('change', syncState);

      const cleanup = () => {
        feedback.dispose();
        detachFill();
        stateObserver.disconnect();
        reduceMedia?.removeEventListener?.('change', syncState);
        animA?.cancel();
        animB?.cancel();
        clip.remove();
        range.removeAttribute('data-cpt-power-range');
        root.removeAttribute('data-cpt-power-slider');
        for (const prop of ['--cpt-power-c0','--cpt-power-c1','--cpt-power-c2','--cpt-power-c3',
          '--cpt-power-p1-opacity','--cpt-power-p2-opacity','--cpt-power-halo-opacity']) {
          root.style.removeProperty(prop);
        }
      };
      sliders.set(container, { parts, clip, cleanup });
    }
  }
  const agyToggle = view.querySelector('#agy-mentions');
  if (agyToggle) {
    agyToggle.disabled = !agy;
    agyToggle.onchange = e => save('agyMentions', e.target.checked);
  }
  const codexToggle = view.querySelector('#codex-mentions');
  const codexHint = view.querySelector('#codex-mentions-hint');
  let codexStatus, savingCodex = false;
  function syncCodexMentions(status) {
    if (!codexToggle) return;
    codexStatus = status;
    const available = Boolean(agy && status?.available);
    codexToggle.disabled = !available || savingCodex;
    if (!savingCodex || !available) codexToggle.checked = available && status.enabled;
    codexHint.textContent = available
      ? tr('settings.codex.desc', '在 Antigravity 中输入 @codex-，搜索并引用本机 Codex 会话。')
      : tr('settings.codex.unavailable', '未检测到可用的 CDP 端口。请启动 Antigravity 并开启 CDP 端口。');
  }
  if (codexToggle) codexToggle.onchange = () => {
    if (codexToggle.disabled) return;
    savingCodex = true;
    codexToggle.disabled = true;
    agy.setCodexMentions(codexToggle.checked, result => {
      savingCodex = false;
      if (result?.error) {
        view.querySelector('#settings-status').textContent = tr('settings.codex.failed', '无法保存设置，请重试。');
      }
      syncCodexMentions(result?.error ? codexStatus : result);
    });
  };
  const timingToggle = view.querySelector('#turn-timing');
  if (timingToggle) timingToggle.onchange = e => save('turnTiming', e.target.checked);
  const threadToggle = view.querySelector('#active-threads');
  if (threadToggle) threadToggle.onchange = e => save('activeThreads', e.target.checked);
  const group = document.createElement('div');
  group.id = 'cpt-active-threads';
  group.setAttribute('role', 'group');
  const shortcuts = new Map();
  const titleObserver = typeof ResizeObserver === 'function' && menuRow
    ? new ResizeObserver(entries => {
      for (const { target } of entries) {
        const title = target.matches('.cpt-thread-title') ? target : target.parentElement;
        if (title) title.toggleAttribute('data-overflow', title.scrollWidth > title.clientWidth);
      }
    })
    : null;

  const threadKey = row => {
    const id = row.getAttribute('data-app-action-sidebar-thread-id');
    return id ? JSON.stringify([row.getAttribute('data-app-action-sidebar-thread-host-id'), id]) : row;
  };

  function threadProjects(rows) {
    const labels = new Map();
    for (const header of document.querySelectorAll('[data-app-action-sidebar-project-label]')) {
      const id = header.getAttribute('data-app-action-sidebar-project-id');
      if (id) labels.set(id, header.getAttribute('data-app-action-sidebar-project-label'));
    }
    // A pinned copy may be outside its project. Resolve the name from either copy.
    const projects = new Map();
    for (const row of rows) {
      const list = row.closest('[data-app-action-sidebar-project-list-id]');
      const container = row.closest('[data-sidebar-project-container-id]');
      const name = labels.get(list?.getAttribute('data-app-action-sidebar-project-list-id'))
        || container?.querySelector('[data-app-action-sidebar-project-label]')?.getAttribute('data-app-action-sidebar-project-label')
        || row.closest('[data-app-action-sidebar-project-label]')?.getAttribute('data-app-action-sidebar-project-label');
      if (name) projects.set(threadKey(row), name);
    }
    return projects;
  }

  function syncThreadTitle(item, source, title) {
    // Copy just the native title, leaving React's row, controls and IDs in place.
    const markup = source?.innerHTML;
    if (item.source === source && item.markup === markup && item.title === title && item.classes === source?.className) return;
    const copy = source?.cloneNode(true) ?? document.createElement('span');
    copy.removeAttribute('id');
    for (const child of copy.querySelectorAll('[id]')) child.removeAttribute('id');
    for (const duplicate of copy.querySelectorAll('[data-marquee-copy]')) duplicate.remove();
    if (!source) copy.textContent = title;
    if (item.name.firstElementChild) titleObserver?.unobserve(item.name.firstElementChild);
    item.name.replaceChildren(copy);
    titleObserver?.observe(copy);
    Object.assign(item, { source, markup, title, classes:source?.className });
  }

  function syncProject(item, name) {
    if (item.project.title === name && item.project.hidden === !name) return;
    item.project.title = name;
    item.project.hidden = !name;
    const chars = Array.from(name);
    const tail = Math.min(5, Math.floor(chars.length / 2));
    item.prefix.textContent = chars.slice(0, chars.length - tail).join('');
    item.suffix.textContent = chars.slice(chars.length - tail).join('');
  }

  function threadIndicator(row, selector, { decorative = false } = {}) {
    // Native rows swap indicators for action buttons on hover or focus.
    // A CSS-only visibility change does not change the conversation's state.
    return [...row.querySelectorAll(selector)].find(indicator =>
      indicator.closest(workingRow) === row &&
      !indicator.closest('[hidden]') &&
      (decorative || !indicator.closest('[aria-hidden="true"]'))
    );
  }

  function threadStates(rows) {
    const candidates = new Map();
    const pill = ':is(span,button).rounded-full.overflow-hidden[class~="py-0.5"]:is(.inline-flex,.inline-grid) > span.truncate';
    for (const row of rows) {
      const id = threadKey(row);
      const current = candidates.get(id);
      const active = row.getAttribute('data-app-action-sidebar-thread-active') === 'true';
      const visible = row.checkVisibility({ visibilityProperty:true });
      // The open conversation can be up to date while another copy still has
      // its old badge. Its row takes precedence even when it has no indicator.
      const priority = visible ? (active ? 2 : 1) : 0;
      if (current && current.priority > priority) continue;

      const label = threadIndicator(row, pill);
      const action = label?.textContent.trim();
      let state;
      if (action) {
        const approval = Boolean(label.closest('.text-chart-green'));
        state = { action, approval };
      } else if (threadIndicator(row, '.bg-unread', { decorative:true })) {
        state = { unread:true };
      } else if (threadIndicator(row, '[role="status"][aria-label]')) {
        state = { working:true };
      }
      const statusPriority = state?.action ? 3 : state?.unread ? 2 : state?.working ? 1 : 0;
      if (current?.priority === priority && current.statusPriority >= statusPriority) continue;
      candidates.set(id, { priority, statusPriority, state, row });
    }
    return candidates;
  }

  function syncIndicator(badge, state) {
    const label = state.action || (state.unread ? tr('activeThreads.unread', '未读') : '');
    if (badge.hidden !== !label) badge.hidden = !label;
    badge.toggleAttribute('data-unread', Boolean(state.unread));
    badge.toggleAttribute('data-approval', Boolean(state.approval));
    if (badge.title !== label) badge.title = label;
    if (badge.textContent !== label) badge.textContent = label;
  }

  function syncThreads(rows, states) {
    if (!settings.activeThreads || !menuRow?.isConnected) {
      group.remove();
      titleObserver?.disconnect();
      shortcuts.clear();
      group.replaceChildren();
      return;
    }
    let projects;
    const seen = new Set();
    for (const row of rows) {
      const id = threadKey(row);
      const candidate = states.get(id);
      const state = candidate?.state;
      if (!state || seen.has(id)) continue;
      const sourceRow = candidate.priority === 2 ? candidate.row : row;
      projects ??= threadProjects(rows);
      const attr = name => sourceRow.getAttribute('data-app-action-sidebar-thread-' + name);
      const source = sourceRow.querySelector('[data-thread-title]') ?? sourceRow.querySelector('.text-fade-truncate');
      const title = attr('title')?.trim() || source?.textContent.trim();
      if (!title) continue;
      let item = shortcuts.get(id);
      if (!item) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'group text-base';
        const span = () => document.createElement('span');
        item = { button, name:span(), badge:span(), project:span(), prefix:span(), suffix:span() };
        item.name.className = 'cpt-thread-title';
        item.badge.className = 'cpt-thread-badge';
        item.project.className = 'cpt-thread-project text-tertiary';
        item.project.append(item.prefix, item.suffix);
        button.append(item.name, item.badge, item.project);
        button.onclick = () => item.row.click();
        titleObserver?.observe(item.name);
        shortcuts.set(id, item);
      }
      item.row = sourceRow;
      const { button } = item;
      syncThreadTitle(item, source, title);
      syncIndicator(item.badge, state);
      syncProject(item, projects.get(id) ?? '');
      if (button.title !== title) button.title = title;
      if (attr('active') === 'true') button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
      const next = group.children[seen.size];
      if (next !== button) group.insertBefore(button, next ?? null);
      seen.add(id);
    }
    for (const [id, item] of shortcuts) {
      if (seen.has(id)) continue;
      titleObserver?.unobserve(item.name);
      if (item.name.firstElementChild) titleObserver?.unobserve(item.name.firstElementChild);
      item.button.remove();
      shortcuts.delete(id);
    }
    if (!seen.size) group.remove();
    else {
      const label = tr('settings.activeThreads.title', '汇总活跃会话');
      if (group.getAttribute('aria-label') !== label) group.setAttribute('aria-label', label);
      if (menuRow.nextElementSibling !== group) menuRow.after(group);
    }
  }

  const timing = document.createElement('div');
  timing.className = 'cpt-turn-timing';
  timing.style.cssText = `
    position:absolute;inset-block-end:calc(100% + 4px);inset-inline-end:8px;
    max-inline-size:calc(100% - 16px);z-index:1;cursor:default;
    border:0;border-radius:6px;padding:1px 5px;background:transparent;
    font:500 12px/18px system-ui;font-variant-numeric:tabular-nums;
    color:var(--color-text-secondary,inherit);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
    -webkit-app-region:no-drag
  `;
  const rate = document.createElement('button');
  rate.type = 'button';
  rate.hidden = rate.disabled = true;
  rate.style.cssText = 'font:inherit;color:inherit;border:none;border-radius:5px;background:transparent;cursor:pointer;padding:0 3px;margin-inline-start:-3px';
  const elapsed = document.createElement('span');
  timing.append(rate, elapsed);
  rootStyle.textContent += `
    .cpt-turn-timing > button {
      transition:background-color 140ms ease,transform 120ms ease
    }
    .cpt-turn-timing > button:active {transform:scale(.97)}
    .cpt-turn-timing > button:is(:hover,:focus-visible,[aria-expanded=true]) {
      background:var(--color-token-list-hover-background,rgba(128,128,128,.12))!important
    }
    @media (prefers-reduced-motion:reduce) {
      .cpt-turn-timing > button {transition:none}
      .cpt-turn-timing > button:active {transform:none}
    }
    .cpt-turn-timing > button:not(:empty)::before {margin-inline-end:4px}
    .cpt-turn-timing > button::before {
      content:"";display:inline-block;vertical-align:-2px;width:14px;height:14px;
      background:currentColor;
      mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round' d='M3 18a10 10 0 1 1 18 0M12 14l5-6M5 13h1m6-7v1m6 6h1'/%3E%3Ccircle cx='12' cy='14' r='2.3'/%3E%3C/svg%3E") center/contain no-repeat
    }
  `;
  const panel = mountTurnPanel?.(rate);
  let timingId;
  let timer, pendingTimer, live;
  const pending = new Map();
  const PENDING_TTL = 30000;
  const USAGE_TTL = 8000;
  function notifyTimingRefresh() {
    if (settings.turnTiming) onTimingRefresh?.();
  }
  function snapshotSpeed(id) {
    const turn = latestTurns[id];
    if (turn?.speed != null) return turn.speed;
    return panel?.stats(id)?.recent?.at(-1)?.speed;
  }
  function snapshotTotalDuration(id) {
    const stats = panel?.stats(id);
    if (stats?.totalMs != null) return stats.totalMs;
    const turn = latestTurns[id];
    if (turn?.completed && turn.duration != null) return turn.duration;
    return stats?.lastTurn?.duration;
  }
  function pendingTotalDuration(id, fallback) {
    return fallback.baseDuration != null
      ? fallback.baseDuration + fallback.duration
      : Math.max(snapshotTotalDuration(id) ?? 0, fallback.duration);
  }
  function isPendingSatisfied(id, fallback) {
    const turn = latestTurns[id];
    const baseline = fallback.previousCompleted > 0 ? fallback.previousCompleted : null;
    if (turn?.aborted && (baseline != null ? turn.aborted > baseline : turn.aborted >= fallback.observed)) return true;
    return Boolean(turn?.completed &&
      (baseline != null ? turn.completed > baseline : turn.completed >= fallback.observed) &&
      (turn.duration != null || turn.speed != null));
  }
  function schedulePendingExpiry(now = Date.now()) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
    let nextDelay = Infinity;
    for (const fallback of pending.values()) {
      const remaining = fallback.ended + PENDING_TTL - now;
      if (remaining < nextDelay) nextDelay = remaining;
    }
    if (!Number.isFinite(nextDelay)) return;
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      const before = pending.size;
      prunePending();
      if (pending.size !== before) sync();
    }, Math.max(0, nextDelay));
  }
  function prunePending(now = Date.now()) {
    for (const [id, fallback] of pending) {
      if (isPendingSatisfied(id, fallback) || now - fallback.ended >= PENDING_TTL) {
        pending.delete(id);
      }
    }
    schedulePendingExpiry(now);
  }
  function removeTiming() {
    panel?.close();
    timing.parentNode?.removeAttribute('data-cpt-timing-anchor');
    timing.remove();
  }
  // Each model response (before a tool call or at turn completion) emits
  // thread/tokenUsage/updated. Trigger a snapshot refresh instead of guessing rates.
  function onTimingMessage(event) {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (data?.type !== 'mcp-notification' || data.method !== 'thread/tokenUsage/updated') return;
    const params = data.params;
    const threadId = params?.threadId;
    if (!threadId) return;
    const active = live && threadId === live.id ? live : null;
    const fallback = !active ? pending.get(threadId) : null;
    if (!active && !fallback) return;
    const usage = params.tokenUsage;
    const total = usage?.total?.outputTokens;
    const last = usage?.last?.outputTokens;
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(last) || last <= 0 || total < last) return;
    const target = active ?? fallback;
    if (target.total != null && total <= target.total) return;
    target.total = total;
    if (active) {
      const stats = panel?.stats(live.id);
      const current = stats?.requests;
      live.usagePending = {
        since: Date.now(),
        minRequests: typeof current === 'number' ? current + 1 : null,
        baseTokens: typeof stats?.tokens === 'number' ? stats.tokens : null
      };
      drawTiming({ speed: snapshotSpeed(live.id) });
    }
    notifyTimingRefresh();
  }
  function formatDuration(ms, options) {
    if (i18n?.formatDuration) return i18n.formatDuration(ms, options);
    if (ms == null || !Number.isFinite(ms)) return '—';
    const clamped = Math.max(0, ms);
    if (clamped < 60000) {
      return (options?.subsecond === false ? String(Math.floor(clamped / 1000)) : Math.min(59.99, clamped / 1000).toFixed(2)) + ' s';
    }
    const totalSeconds = Math.floor(clamped / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor(totalSeconds % 86400 / 3600);
    const minutes = Math.floor(totalSeconds % 3600 / 60);
    const seconds = totalSeconds % 60;
    const parts = days
      ? [tr('sidebarQuota.days', days + '天', { n: days }), tr('sidebarQuota.hours', hours + '小时', { n: hours }), tr('sidebarQuota.minutes', minutes + '分', { n: minutes })]
      : hours
        ? [tr('sidebarQuota.hours', hours + '小时', { n: hours }), tr('sidebarQuota.minutes', minutes + '分', { n: minutes }), seconds + tr('overview.unit.second', '秒')]
        : [tr('sidebarQuota.minutes', minutes + '分', { n: minutes }), seconds + tr('overview.unit.second', '秒')];
    return parts.join(i18n?.locale === 'en' ? ' ' : '');
  }
  function drawTiming(values) {
    const speed = values.speed;
    const hasRate = speed >= 0.05;
    const label = hasRate ? '≈' + speed.toFixed(1) + ' tok/s' : '';
    if (rate.textContent !== label) {
      rate.textContent = label;
      if (!hasRate) rate.removeAttribute('data-pt-level');
      else rate.setAttribute('data-pt-level', speed >= 60 ? 'normal' : speed >= 20 ? 'low' : 'critical');
    }
    let timeLabel = '';
    if (live) {
      const elapsedMs = Date.now() - live.start;
      if (elapsedMs >= 1000) timeLabel = formatDuration(elapsedMs, { subsecond: false });
    } else if (values.duration >= 5) {
      timeLabel = tr('turn.total', '总') + ' ' + formatDuration(values.duration);
    }
    const showButton = hasRate || Boolean(live) || Boolean(timeLabel);
    if (rate.hidden !== !showButton) {
      rate.hidden = rate.disabled = !showButton;
      if (!showButton) panel?.close();
    }
    const text = showButton && timeLabel ? ' · ' + timeLabel : timeLabel;
    if (elapsed.textContent !== text) elapsed.textContent = text;
    const hidden = !showButton && !text;
    if (timing.hidden !== hidden) timing.hidden = hidden;
    const syncing = awaitingReport();
    const description = tr('turn.stats', '会话统计') + (label ? ' · ' + tr('turn.last', '最近请求速度') + ' ' + label : '');
    if (rate.getAttribute('aria-label') !== description) rate.setAttribute('aria-label', description);
    if (rate.title) rate.removeAttribute('title');
    panel?.update(timingId, speed, Boolean(live), syncing);
  }
  function tick() {
    drawTiming({ speed: snapshotSpeed(live.id) });
  }
  function syncTiming(root, id, working, row = null, provisional = false) {
    const now = Date.now();
    if (live && live.id !== id && working && root && live.provisional && live.row === row && id) {
      live.id = id;
      live.provisional = provisional;
      timingId = id;
    }
    if (live && (live.id !== id || !working || !root)) {
      clearInterval(timer);
      if (live.id === id && root && !working) {
        pending.set(id, {
          observed:live.observed, ended:now, duration:Math.max(0, now - live.start),
          baseDuration:live.previousTotalMs, total:live.total,
          row:live.row, provisional:live.provisional, previousCompleted:live.previousCompleted ?? 0
        });
        schedulePendingExpiry(now);
        notifyTimingRefresh();
      }
      live = null;
    }
    if (!working && id && !pending.has(id) && row) {
      for (const [oldId, entry] of pending) {
        if (entry.provisional && entry.row === row) {
          pending.delete(oldId);
          if (!isPendingSatisfied(id, entry)) {
            pending.set(id, { ...entry, provisional });
            notifyTimingRefresh();
          }
          schedulePendingExpiry(now);
          break;
        }
      }
    }
    if (!root || !id) return removeTiming();
    if (timingId !== id) panel?.close();
    timingId = id;
    const turn = latestTurns[id];
    if (working) {
      if (!live) {
        const prevPending = pending.get(id);
        if (prevPending) {
          pending.delete(id);
          schedulePendingExpiry(now);
        }
        const stats = panel?.stats(id);
        const turnActive = Boolean(!prevPending && (stats?.active || (turn?.started && !turn.completed)));
        live = {
          id, observed:now, start:now, row, provisional,
          previousCompleted: turn?.completed ?? 0,
          previousTotalMs: prevPending ? pendingTotalDuration(id, prevPending)
            : turnActive ? null : (snapshotTotalDuration(id) ?? 0)
        };
        timer = setInterval(tick, 1000);
      }
      if (turn?.started && !turn.completed) live.start = turn.started;
      drawTiming({ speed: snapshotSpeed(id) });
    } else {
      // The stop button disappears before task_complete reaches the report.
      const fallback = pending.get(id);
      const turnCompleted = Boolean(turn?.completed && (turn.duration != null || turn.speed != null));
      const drawCompleted = () => {
        const speed = snapshotSpeed(id);
        const duration = snapshotTotalDuration(id);
        if (speed == null && duration == null) { removeTiming(); return false; }
        drawTiming({ speed, duration });
        return true;
      };
      if (fallback && isPendingSatisfied(id, fallback)) {
        if (pending.delete(id)) schedulePendingExpiry(now);
        if (!drawCompleted()) return;
      } else if (!fallback && turnCompleted) {
        if (!drawCompleted()) return;
      } else if (fallback) {
        drawTiming({ duration:pendingTotalDuration(id, fallback), speed:snapshotSpeed(id) });
      } else if (!drawCompleted()) return;
    }
    if (timing.parentNode !== root) {
      removeTiming();
      // The beam can temporarily position the same composer while it is working.
      if (root.hasAttribute('data-cpt-beam-position') || getComputedStyle(root).position === 'static') {
        root.setAttribute('data-cpt-timing-anchor', '');
      }
      root.prepend(timing);
    }
  }

  function sync() {
    if (!attached) return;
    const settingsVisible = view.host.isConnected && !view.querySelector('#settings').hidden;
    syncSliders(settingsVisible);
    const wanted = new Map();
    const rows = [...document.querySelectorAll(workingRow)];
    const states = threadStates(rows);
    const running = rows.filter(row => states.get(threadKey(row))?.state?.working);
    if (menuRow) syncThreads(rows, states);
    const active = running.some(row => row.getAttribute('data-app-action-sidebar-thread-active') === 'true');
    const activeRow = rows.find(row => row.getAttribute('data-app-action-sidebar-thread-active') === 'true');
    const archiveId = activeRow?.getAttribute('data-sidebar-archive-thread-id')?.trim();
    const threadId = activeRow?.getAttribute('data-app-action-sidebar-thread-id')?.trim();
    const rawId = archiveId || threadId;
    const activeId = rawId?.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)?.[0] ?? rawId;
    const activeProvisional = Boolean(!archiveId && threadId?.includes(':client-new-thread:'));
    let timingRoot, timingWorking;
    const effectButtons = new Map();
    const selectedEffect = settings.composerEffect;
    const idleEffectEnabled = settings.composerEffectEnabled && effects.has(selectedEffect);
    const roots = [...document.querySelectorAll(composerRoot), ...document.querySelectorAll(chatRoot)];
    // Shared composer layouts can render without the Codex-specific wrapper.
    for (const surface of document.querySelectorAll(composerSurface)) {
      if (!surface.closest(composerRoot) && !surface.closest(chatRoot) && !surface.parentElement?.closest(composerSurface)) roots.push(surface);
    }
    for (const root of roots) {
      const chat = root.matches(chatRoot);
      const working = Boolean(visibleMatch(root, stop) || visibleMatch(root, stopAction)) ||
        (!chat && active && root.matches(composerRoot) && root.dataset.composerPlacement !== 'home');
      const showTiming = settings.turnTiming && activeId && !timingRoot && !chat && root.dataset.composerPlacement !== 'home';
      const beam = settings.composer && (working || force.composer);
      const idle = idleEffectEnabled && !working;
      if (!showTiming && !beam && !idle) continue;
      // Layout transitions can leave a hidden surface before the live editor.
      const nativeInput = visibleMatch(root, codexEditor) ?? visibleMatch(root, sharedEditor);
      const input = nativeInput ?? visibleMatch(root, editor);
      if (!input) continue;
      if (showTiming) {
        timingRoot = root;
        timingWorking = working || active;
      }
      if (!beam && !idle) continue;
      const surface = input.closest(composerSurface);
      const frame = surface && getComputedStyle(surface).borderRadius !== '0px' ? surface :
        input.closest('[data-composer-body]') || input.closest('[data-composer-input]') || root;
      if (beam) wanted.set(frame,'composer');
      else if (nativeInput || chat) {
        wanted.set(frame,selectedEffect);
        effectButtons.set(frame,visibleMatch(root, send) ?? visibleMatch(root, primaryAction) ?? null);
      }
    }
    syncTiming(timingRoot, activeId, timingWorking, activeRow, activeProvisional);
    if (settings.sidebar) {
      for (const row of running) wanted.set(row,'sidebar');
      for (const item of shortcuts.values()) {
        if (running.includes(item.row)) wanted.set(item.button, 'sidebar');
      }
      if (force.sidebar && !running.length && rows.length) wanted.set(rows.find(r => r.getAttribute('data-app-action-sidebar-thread-active') === 'true') || rows[0],'sidebar');
    }
    if (settingsVisible) {
      const beamSample = sample('composer');
      if (mountComposer && beamSample?.checkVisibility()) wanted.set(beamSample,'composer');
      const sidebarSample = sample('sidebar');
      if (settings.sidebar && sidebarSample?.checkVisibility()) wanted.set(sidebarSample,'sidebar');
      if (effects.has(selectedEffect) && effectSample?.checkVisibility()) {
        wanted.set(effectSample,selectedEffect);
        effectButtons.set(effectSample,effectSampleSend);
      }
    }
    for (const [target, entry] of decorations) {
      if (wanted.get(target) !== entry.kind || entry.layer.parentNode !== target) remove(target, entry);
    }
    if (!wanted.size) return;
    const dark = document.documentElement.classList.contains('dark') || getComputedStyle(probe).colorScheme === 'dark';
    for (const [target, kind] of wanted) {
      const entry = decorations.get(target) || create(target,kind);
      decorations.set(target,entry);
      if (entry.effect) {
        entry.effect.update(effectButtons.get(target),dark,settings.buddySize);
        continue;
      }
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
  let refreshPowerSampleLabel = () => {};
  function paint() {
    for (const kind of ['composer','sidebar']) {
      const group = view.querySelector('#' + kind + '-options');
      group.querySelector('input[type=checkbox]').checked = settings[kind];
      group.querySelector('fieldset').disabled = !settings[kind];
      for (const button of group.querySelectorAll('[data-palette]')) {
        const name = button.dataset.palette;
        const fallbackLabel = name === 'sync' ? '跟随输入框' : (palettes[name]?.[0] ?? name);
        button.textContent = tr('settings.palette.' + name, fallbackLabel);
        button.setAttribute('aria-pressed', name === settings[kind+'Palette']);
        button.style.setProperty('--swatch','linear-gradient(125deg,' + colors(name === 'sync' ? settings.composerPalette : name).join(',') + ')');
      }
      const editor = group.querySelector('.custom-colors');
      editor.hidden = settings[kind+'Palette'] !== 'custom';
      [...editor.querySelectorAll('input')].forEach((input,i) => {
        input.value = settings.custom[i];
        input.setAttribute('aria-label', tr('settings.appearance.colorStopAria', '色标 ' + (i+1), { index: i + 1 }));
      });
      const speed = settings[kind+'Speed'];
      group.querySelector('input[type=range]').value = speed;
      group.querySelector('output').textContent = (Math.round(speed / 10) / 10).toFixed(1) + '×';
      const preview = group.querySelector('.try');
      preview.textContent = force[kind]
        ? tr('settings.appearance.previewStop', '停止预览')
        : tr('settings.appearance.previewStart', '在工作区预览');
      preview.setAttribute('aria-pressed', force[kind]);
    }
    if (effectToggle) {
      effectToggle.checked = settings.composerEffectEnabled;
      effectToggle.disabled = !firstEffect;
    }
    for (const choice of effectChoices) choice.setAttribute('aria-pressed', choice.dataset.composerEffect === settings.composerEffect);
    if (buddySize) {
      buddyOptions.hidden = settings.composerEffect !== 'buddy';
      buddySize.value = settings.buddySize;
      buddySize.setAttribute('aria-valuetext', settings.buddySize + '%');
      buddyOptions.querySelector('output').textContent = settings.buddySize + '%';
      // Reserve room above the sample for the tallest jump.
      buddyOptions.style.marginBottom = (67.2 * settings.buddySize / 100) + 'px';
    }
    const hint = effectSample?.querySelector('[data-i18n]');
    if (hint) {
      hint.textContent = settings.composerEffect === 'buddy'
        ? tr('settings.composerEffect.buddyHint', '终端仔要发车啦！等它下车，把鼠标凑近试试。')
        : tr('settings.composerEffect.previewHint', '移动鼠标试试，再悬停到发送按钮上。');
    }
    const powerSliderSwitch = view.querySelector('#power-slider-options')?.querySelector('input[type=checkbox]');
    const agyEnabled = settings.agyMentions ?? agyDetected;
    if (agyToggle) agyToggle.checked = Boolean(agy && agyEnabled);
    agy?.setEnabled(agyEnabled);
    syncCodexMentions(codexStatus);
    if (timingToggle) timingToggle.checked = settings.turnTiming;
    if (threadToggle) threadToggle.checked = settings.activeThreads;
    if (powerSliderSwitch) powerSliderSwitch.checked = settings.powerSlider;
    view.querySelector('#sidebar-style').value = settings.sidebarStyle;
    refreshPowerSampleLabel();
    sync();
  }
  let storageAvailable = true;
  function save(prop, value) {
    if (storageAvailable) load();
    settings[prop] = value;
    if (value === false && Object.hasOwn(force, prop)) force[prop] = false;
    try { localStorage.setItem(key,JSON.stringify(settings)); }
    catch {
      storageAvailable = false;
      view.querySelector('#settings-status').textContent = tr('settings.appearance.storageFailed', '当前窗口无法保存设置，已临时应用。');
    }
    paint();
  }
  if (buddySize) buddySize.oninput = e => save('buddySize', Number(e.target.value));
  if (effectToggle) effectToggle.onchange = e => save('composerEffectEnabled', e.target.checked);
  for (const choice of effectChoices) {
    const kind = choice.dataset.composerEffect;
    choice.disabled = !effects.has(kind);
    if (!choice.disabled) choice.onclick = () => save('composerEffect', kind);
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
      input.setAttribute('aria-label', tr('settings.appearance.colorStopAria', '色标 ' + (index+1), { index: index + 1 }));
      input.oninput = () => save('custom',settings.custom.map((v,i) => i === index ? input.value : v));
      editor.append(input);
    }
    for (const [name,[label]] of Object.entries(choices)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.palette = name;
      button.textContent = tr('settings.palette.' + name, label);
      button.onclick = () => save(kind+'Palette',name);
      group.querySelector('.palettes').append(button);
    }
  }
  let sampleAnimFrame = 0;
  function cancelSampleAnim() {
    if (sampleAnimFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(sampleAnimFrame);
    sampleAnimFrame = 0;
  }
  const powerSliderGroup = view.querySelector('#power-slider-options');
  const powerSliderSwitch = powerSliderGroup?.querySelector('input[type=checkbox]');
  if (powerSliderSwitch) powerSliderSwitch.onchange = e => save('powerSlider', e.target.checked);
  const powerSliderSample = view.querySelector('#power-slider-sample');
  if (powerSliderSample) {
    const sampleRoot = powerSliderSample.querySelector('[data-fast-mode]');
    const sampleTrack = sampleRoot?.querySelector('[class^="Track-"]');
    const sampleRange = sampleRoot?.querySelector('[class^="Track-"] > [class^="Range-"]');
    const sampleThumb = sampleRoot?.querySelector('[class^="VisualThumbRail-"] > [class^="ThumbScale-"]');
    const sampleInput = sampleRoot?.querySelector('[role="slider"], [class^="ThumbInput-"]');
    const sampleTicks = sampleRoot ? [...sampleRoot.querySelectorAll('[class^="Tick-"]')] : [];
    const tierButtons = powerSliderGroup ? [...powerSliderGroup.querySelectorAll('[data-power-tier]')] : [];
    const fastBtn = powerSliderGroup?.querySelector('#power-slider-fast');
    if (sampleRoot && sampleTrack && sampleRange && sampleThumb && sampleInput) {
      const fallbackTierLabels = ['低', '中', '高', '超高'];
      const tierLabel = idx => tr('settings.powerSlider.tier' + idx, fallbackTierLabels[idx] ?? String(idx));
      const maxTier = fallbackTierLabels.length - 1;
      let currentTier = Number(sampleInput.getAttribute('aria-valuenow'));
      if (!Number.isInteger(currentTier) || currentTier < 0 || currentTier > maxTier) currentTier = 2;
      let visualRatio = currentTier / maxTier;
      let dragging = false;
      let dragPointerId = null;

      const edgeFor = ratio => {
        const clamped = Math.max(0, Math.min(1, ratio));
        const pct = +(clamped * 100).toFixed(3);
        const px = +(13 - 26 * clamped).toFixed(2);
        return 'calc(' + pct + '% ' + (px >= 0 ? '+ ' + px : '- ' + Math.abs(px)) + 'px)';
      };
      const applyVisual = ratio => {
        visualRatio = Math.max(0, Math.min(1, ratio));
        const edge = edgeFor(visualRatio);
        sampleThumb.style.left = edge;
        sampleRange.style.width = edge;
      };
      const applyTier = tier => {
        currentTier = Math.max(0, Math.min(maxTier, Math.round(tier)));
        sampleInput.setAttribute('aria-valuenow', String(currentTier));
        sampleInput.setAttribute('aria-valuetext', tierLabel(currentTier));
        sampleRoot.setAttribute('data-highlighted', String(currentTier === maxTier));
        sampleTicks.forEach((tick, i) => tick.setAttribute('data-selected', String(i <= currentTier)));
        tierButtons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(i === currentTier)));
      };
      refreshPowerSampleLabel = () => {
        sampleInput.setAttribute('aria-valuetext', tierLabel(currentTier));
      };
      const animateTo = targetRatio => {
        cancelSampleAnim();
        const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduced || typeof requestAnimationFrame !== 'function' || typeof performance === 'undefined') {
          applyVisual(targetRatio);
          return;
        }
        const from = visualRatio;
        if (Math.abs(targetRatio - from) < 0.001) { applyVisual(targetRatio); return; }
        const start = performance.now();
        const duration = 140;
        const step = now => {
          const p = Math.min(1, (now - start) / duration);
          const eased = 1 - Math.pow(1 - p, 3);
          applyVisual(from + (targetRatio - from) * eased);
          if (p < 1) sampleAnimFrame = requestAnimationFrame(step);
          else sampleAnimFrame = 0;
        };
        sampleAnimFrame = requestAnimationFrame(step);
      };
      const selectTier = (tier, animate = false) => {
        applyTier(tier);
        const target = currentTier / maxTier;
        if (animate) animateTo(target);
        else { cancelSampleAnim(); applyVisual(target); }
      };
      const ratioFromEvent = e => {
        const rect = sampleTrack.getBoundingClientRect();
        const span = Math.max(rect.width - 26, 1);
        return Math.max(0, Math.min(1, (e.clientX - rect.left - 13) / span));
      };

      selectTier(currentTier, false);

      sampleRoot.onpointerdown = e => {
        if (e.button !== undefined && e.button !== 0) return;
        cancelSampleAnim();
        dragging = true;
        dragPointerId = e.pointerId;
        sampleRoot.setAttribute('data-dragging', 'true');
        sampleRoot.setPointerCapture?.(e.pointerId);
        sampleInput.focus?.();
        const ratio = ratioFromEvent(e);
        applyVisual(ratio);
        applyTier(ratio * maxTier);
      };
      sampleRoot.onpointermove = e => {
        if (!dragging || (dragPointerId !== null && e.pointerId !== dragPointerId)) return;
        const ratio = ratioFromEvent(e);
        applyVisual(ratio);
        applyTier(ratio * maxTier);
      };
      const finishDrag = e => {
        if (!dragging || (dragPointerId !== null && e.pointerId !== dragPointerId)) return;
        dragging = false;
        sampleRoot.setAttribute('data-dragging', 'false');
        sampleRoot.releasePointerCapture?.(dragPointerId);
        dragPointerId = null;
        animateTo(currentTier / maxTier);
      };
      sampleRoot.onpointerup = finishDrag;
      sampleRoot.onpointercancel = finishDrag;

      sampleInput.onkeydown = e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); selectTier(currentTier - 1, true); }
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); selectTier(currentTier + 1, true); }
        else if (e.key === 'Home') { e.preventDefault(); selectTier(0, true); }
        else if (e.key === 'End') { e.preventDefault(); selectTier(maxTier, true); }
      };
      tierButtons.forEach((btn, i) => {
        btn.onclick = () => selectTier(i, true);
      });
      if (fastBtn) {
        fastBtn.onclick = () => {
          const next = sampleRoot.getAttribute('data-fast-mode') !== 'true';
          sampleRoot.setAttribute('data-fast-mode', String(next));
          fastBtn.setAttribute('aria-pressed', String(next));
        };
      }
    }
  }
  view.querySelector('#sidebar-style').onchange = e => save('sidebarStyle',e.target.value);
  const storage = e => { if (e.key === key || e.key === null) { load(); paint(); } };
  function dispose() {
    clearInterval(timer);
    clearTimeout(pendingTimer);
    pendingTimer = null;
    pending.clear();
    removeTiming();
    panel?.dispose();
    cancelSampleAnim();
    window.removeEventListener('storage',storage);
    window.removeEventListener('message', onTimingMessage);
    releaseWebglGuard();
    for (const [target, entry] of decorations) remove(target,entry);
    for (const { cleanup } of sliders.values()) cleanup();
    sliders.clear();
    titleObserver?.disconnect();
    group.remove();
    shortcuts.clear();
    rootStyle.remove();
    viewStyle.remove();
    probe.remove();
  }
  function attach() {
    syncPowerSliderGuard();
    document.head.append(rootStyle);
    view.append(viewStyle);
    document.body.append(probe);
    try { paint(); } catch (err) { dispose(); throw err; }
    window.addEventListener('storage',storage);
    window.addEventListener('message', onTimingMessage);
    attached = true;
  }
  // A scan can start before task_complete or token_usage_record is written.
  // Retry until the snapshot catches up, bounded in case no completion arrives.
  function hasLiveUsageRefresh(id = live?.id, now = Date.now()) {
    return Boolean(live && live.id === id && live.usagePending && now - live.usagePending.since < USAGE_TTL);
  }
  function awaitingReport(id = timingId) {
    const now = Date.now();
    if (hasLiveUsageRefresh(id, now)) return true;
    const fallback = pending.get(id);
    return Boolean(fallback && now - fallback.ended < PENDING_TTL && !isPendingSatisfied(id, fallback));
  }
  function hasPendingRefresh(now = Date.now()) {
    for (const [id, fallback] of pending) {
      if (now - fallback.ended < PENDING_TTL && !isPendingSatisfied(id, fallback)) return true;
    }
    return false;
  }
  return { attach, sync, syncCodexMentions,
    needsTimingRefresh: () => settings.turnTiming && (hasPendingRefresh() || hasLiveUsageRefresh()),
    setTurns(turns) {
      latestTurns = turns ?? {};
      prunePending();
      if (live?.usagePending) {
        const stats = panel?.stats(live.id);
        const reqs = stats?.requests;
        const tokens = stats?.tokens;
        if (live.usagePending.minRequests == null ||
            (typeof reqs === 'number' && reqs >= live.usagePending.minRequests) ||
            (typeof live.usagePending.baseTokens === 'number' && typeof tokens === 'number' && tokens > live.usagePending.baseTokens) ||
            Date.now() - live.usagePending.since >= USAGE_TTL) {
          live.usagePending = null;
        }
      }
    },
    repaint: paint, dispose, previewState: () => ({ ...force }), setQuota(next) { limit = next; sync(); } };
}
