import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { installAppearance } from '../desktop/appearance.mjs';

function createMockEnv() {
  const attrsOf = el => el._attrs;
  const listenersOf = el => el._listeners;
  const observers = [];

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = [];
      observers.push(this);
    }
    observe(target, opts) { this.targets.push({ target, opts }); }
    disconnect() { this.targets = []; }
    trigger(target) {
      if (this.targets.some(t => {
        for (let node = target; node; node = t.opts.subtree ? node.parentNode : null) {
          if (node === t.target) return true;
        }
        return false;
      })) this.cb([{ target }]);
    }
  }

  class MockStyle {
    constructor() { this._props = new Map(); }
    setProperty(k, v) { this._props.set(k, String(v)); }
    getPropertyValue(k) { return this._props.get(k) ?? ''; }
    removeProperty(k) { this._props.delete(k); }
  }

  class MockElement {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this._attrs = new Map();
      this._listeners = new Map();
      this.children = [];
      this.parentNode = null;
      this.style = new MockStyle();
      this.dataset = {};
      this.className = '';
      this.hidden = false;
      this.textContent = '';
      this.animations = [];
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement || cur === doc.head || cur === doc.body) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    setAttribute(k, v) { this._attrs.set(k, String(v)); }
    getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
    hasAttribute(k) { return this._attrs.has(k); }
    removeAttribute(k) { this._attrs.delete(k); }
    toggleAttribute(k, force) {
      const on = force === undefined ? !this._attrs.has(k) : Boolean(force);
      if (on) this._attrs.set(k, ''); else this._attrs.delete(k);
    }
    append(...nodes) {
      for (const node of nodes) {
        node.remove();
        node.parentNode = this;
        this.children.push(node);
      }
    }
    prepend(...nodes) {
      for (const node of [...nodes].reverse()) {
        node.remove();
        node.parentNode = this;
        this.children.unshift(node);
      }
    }
    get nextElementSibling() {
      const siblings = this.parentNode?.children;
      return siblings?.[siblings.indexOf(this) + 1] ?? null;
    }
    insertBefore(node, before) {
      node.remove();
      node.parentNode = this;
      this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, node);
    }
    replaceChildren(...nodes) {
      for (const child of [...this.children]) child.remove();
      this.append(...nodes);
    }
    after(...nodes) {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].remove();
        nodes[i].parentNode = this.parentNode;
        this.parentNode.children.splice(idx + 1 + i, 0, nodes[i]);
      }
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx !== -1) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    matches(sel) {
      if (sel.includes(', ')) return sel.split(', ').some(selector => this.matches(selector));
      const prefix = /^\[class\^="([\w-]+)"\]$/.exec(sel);
      if (prefix) return this.className.startsWith(prefix[1]);
      const contains = /^\[class\*=" ([\w-]+)"\]$/.exec(sel);
      if (contains) return this.className.includes(' ' + contains[1]);
      if (sel === 'textarea,[contenteditable="true"]') return this.tagName === 'TEXTAREA' || this.getAttribute('contenteditable') === 'true';
      if (sel === '[data-composer-markdown],.ProseMirror') return this.hasAttribute('data-composer-markdown') || this.className.split(/\s+/).includes('ProseMirror');
      if (sel.startsWith('[data-turn-response=')) return this.getAttribute('data-turn-response') === 'answer';
      if (sel === '[role="status"][aria-label]') return this.getAttribute('role') === 'status' && this.hasAttribute('aria-label');
      if (sel.startsWith('button.')) return this.tagName === 'BUTTON' &&
        sel.split('.').slice(1).every(name => this.className.split(/\s+/).includes(name));
      if (sel.startsWith('button:is(')) {
        return this.tagName === 'BUTTON' && [...sel.matchAll(/\[([^=]+)="([^"]+)"\]/g)]
          .some(([,name,value]) => this.getAttribute(name) === value);
      }
      if (sel === '[role="menu"]') return this.getAttribute('role') === 'menu';
      if (sel === '[role="slider"]') return this.getAttribute('role') === 'slider';
      if (sel === '[data-model-picker-view-toggle] [data-model-selection-label]') {
        return this.hasAttribute('data-model-selection-label') && !!this.closest('[data-model-picker-view-toggle]');
      }
      if (sel === '[data-model-picker-power-slider]') return this.hasAttribute('data-model-picker-power-slider');
      if (sel === '[data-fast-mode]') return this.hasAttribute('data-fast-mode');
      if (sel === '[role="slider"], [class^="ThumbInput-"]') {
        return this.getAttribute('role') === 'slider' || this.className.startsWith('ThumbInput-');
      }
      if (sel === '[class^="Track-"]') return this.className.startsWith('Track-');
      if (sel === '[class^="Track-"] > [class^="Range-"]') {
        return this.className.startsWith('Range-') && Boolean(this.parentNode?.className.startsWith('Track-'));
      }
      if (sel === '[class^="Field-"]') return this.className.startsWith('Field-');
      if (sel === '[class^="ThumbRail-"]') return this.className.startsWith('ThumbRail-');
      if (sel === '[class^="TickRail-"]') return this.className.startsWith('TickRail-');
      if (sel === '[class^="Tick-"]') return this.className.startsWith('Tick-');
      if (sel === '[class^="VisualThumbRail-"] > [class^="ThumbScale-"]') {
        return this.className.startsWith('ThumbScale-') && Boolean(this.parentNode?.className.startsWith('VisualThumbRail-'));
      }
      if (sel === '[data-model-picker-power-slider] [class^="ThumbScale-"]') {
        return this.className.startsWith('ThumbScale-')
          && Boolean(this.closest('[data-model-picker-power-slider]'));
      }
      if (sel.includes('.rounded-full') && sel.endsWith(' > span.truncate')) {
        return this.className === 'truncate' && this.parentNode.className.includes('rounded-full');
      }
      if (sel.startsWith('#')) return this.getAttribute('id') === sel.slice(1);
      if (sel.startsWith('.')) return this.className.split(/\s+/).includes(sel.slice(1));
      if (sel === 'input[type=checkbox]') return this.tagName === 'INPUT' && this.getAttribute('type') === 'checkbox';
      if (sel === 'input[type=range]') return this.tagName === 'INPUT' && this.getAttribute('type') === 'range';
      if (sel === 'fieldset' || sel === 'output' || sel === 'input' || sel === 'style') return this.tagName === sel.toUpperCase();
      if (sel === '[data-palette]') return this.hasAttribute('data-palette');
      if (sel === '[data-power-tier]') return this.hasAttribute('data-power-tier');
      if (/^\[[\w-]+\]$/.test(sel)) return this.hasAttribute(sel.slice(1, -1));
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const child of node.children) {
          if (child.matches(sel)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
    attachShadow() { return new MockElement('div'); }
    animate(keyframes, opts) {
      const anim = {
        keyframes,
        opts,
        playbackRate: 1,
        playState: 'running',
        rates: [],
        updatePlaybackRate(r) { this.playbackRate = r; this.rates.push(r); },
        pause() { this.playState = 'paused'; },
        play() { this.playState = 'running'; },
        cancel() { this.playState = 'idle'; }
      };
      this.animations.push(anim);
      return anim;
    }
    checkVisibility() { return true; }
  }

  class MockCanvas extends MockElement {
    constructor() { super('canvas'); }
    getContext(type) { return { kind: 'real', type }; }
  }

  const doc = {
    documentElement: new MockElement('html'),
    head: new MockElement('head'),
    body: new MockElement('body'),
    createElement(tag) { return tag === 'canvas' ? new MockCanvas() : new MockElement(tag); },
    querySelectorAll(sel) { return this.body.querySelectorAll(sel); },
    querySelector(sel) { return this.body.querySelector(sel); }
  };
  doc.documentElement.classList = { contains: () => false };

  const view = new MockElement('div');
  view.host = { isConnected: false };
  const settings = new MockElement('div');
  settings.setAttribute('id', 'settings');
  settings.hidden = true;
  view.append(settings);
  for (const kind of ['composer', 'sidebar']) {
    const group = new MockElement('div');
    group.setAttribute('id', kind + '-options');
    const cb = new MockElement('input'); cb.setAttribute('type', 'checkbox');
    const fs = new MockElement('fieldset');
    const rng = new MockElement('input'); rng.setAttribute('type', 'range');
    const out = new MockElement('output');
    const tryBtn = new MockElement('button'); tryBtn.className = 'try';
    const custom = new MockElement('div'); custom.className = 'custom-colors';
    const pals = new MockElement('div'); pals.className = 'palettes';
    const sample = new MockElement('div'); sample.setAttribute('id', kind + '-sample');
    group.append(cb, fs, rng, out, tryBtn, custom, pals);
    view.append(group, sample);
  }
  const powerSliderGroup = new MockElement('div');
  powerSliderGroup.setAttribute('id', 'power-slider-options');
  const powerSliderSwitch = new MockElement('input');
  powerSliderSwitch.setAttribute('type', 'checkbox');
  powerSliderGroup.append(powerSliderSwitch);
  const styleSelect = new MockElement('select'); styleSelect.setAttribute('id', 'sidebar-style');
  const statusEl = new MockElement('div'); statusEl.setAttribute('id', 'settings-status');
  view.append(powerSliderGroup, styleSelect, statusEl);

  return { doc, view, settings, powerSliderGroup, powerSliderSwitch, MockElement, MockMutationObserver, MockCanvas, observers, attrsOf, listenersOf };
}

function composerEnv(t) {
  const { doc, view, MockMutationObserver, observers } = createMockEnv();
  const globals = {
    document: doc,
    MutationObserver: MockMutationObserver,
    window: { addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => '{"powerSlider":false,"composerEffectEnabled":true}' },
    CSSStyleSheet: class { replaceSync() {} },
    getComputedStyle: () => ({ borderRadius: '24px', position: 'relative' })
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  return { doc, view, observers };
}

test('ChatGPT switches between pixels and beam independently of a running Codex thread', t => {
  const { doc, view } = composerEnv(t);
  const chat = doc.createElement('form');
  chat.setAttribute('data-chatgpt-composer', '');
  const surface = doc.createElement('div');
  surface.setAttribute('data-composer-surface-variant', 'default');
  const input = doc.createElement('div');
  input.className = 'ProseMirror';
  const action = doc.createElement('button');
  action.setAttribute('aria-label', '发送');
  surface.append(input);
  chat.append(surface, action);
  const row = doc.createElement('div');
  row.setAttribute('data-app-action-sidebar-thread-row', '');
  row.setAttribute('data-app-action-sidebar-thread-active', 'true');
  const spinner = doc.createElement('span');
  spinner.setAttribute('role', 'status');
  spinner.setAttribute('aria-label', 'Working');
  row.append(spinner);
  doc.body.append(chat, row);
  const targets = new Map();
  const pixels = layer => ({ update(button) { targets.set(layer, button); }, dispose() { targets.delete(layer); } });
  const app = installAppearance(view, '', {}, () => ({ update() {}, dispose() {} }), null, null, '', null, { pixels });
  try {
    app.attach();
    const beam = () => surface.children.find(node => node.dataset.cptBeam === 'composer');
    app.sync();
    assert.equal(targets.get(surface.querySelector('[data-cpt-composer-effect]')), action);
    assert.ok(!beam());
    action.setAttribute('aria-label', '停止');
    app.sync();
    assert.equal(targets.size, 0);
    assert.ok(beam());
    action.setAttribute('aria-label', '发送');
    input.remove();
    surface.append(doc.createElement('textarea'));
    app.sync();
    assert.ok(!beam());
    assert.equal(targets.size, 1);
    chat.setAttribute('inert', '');
    app.sync();
    assert.equal(targets.size, 0);
    chat.removeAttribute('inert');
    chat.removeAttribute('data-chatgpt-composer');
    app.sync();
    assert.equal(targets.size, 0, 'unrelated textareas do not get idle effects');
  } finally {
    app.dispose();
  }
});

test('ChatGPT shared composer surface mounts pixels without data-chatgpt-composer', t => {
  const { doc, view } = composerEnv(t);
  const form = doc.createElement('form');
  form.setAttribute('data-composer-placement', 'thread');
  const surface = doc.createElement('div');
  surface.setAttribute('data-composer-surface-variant', 'default');
  let visible = true;
  const input = doc.createElement('div');
  input.className = 'ProseMirror';
  input.setAttribute('contenteditable', 'true');
  input.setAttribute('data-composer-markdown', '');
  input.checkVisibility = () => visible;
  const action = doc.createElement('button');
  action.setAttribute('type', 'submit');
  action.setAttribute('aria-label', 'Send');
  action.checkVisibility = () => visible;
  surface.append(input, action);
  form.append(surface);
  const row = doc.createElement('div');
  row.setAttribute('data-app-action-sidebar-thread-row', '');
  row.setAttribute('data-app-action-sidebar-thread-active', 'true');
  const spinner = doc.createElement('span');
  spinner.setAttribute('role', 'status');
  spinner.setAttribute('aria-label', 'Working');
  row.append(spinner);
  doc.body.append(form, row);
  const targets = new Map();
  const pixels = layer => ({ update(button) { targets.set(layer, button); }, dispose() { targets.delete(layer); } });
  const app = installAppearance(view, '', {}, () => ({ update() {}, dispose() {} }), null, null, '', null, { pixels });
  try {
    app.attach();
    const beam = () => surface.children.find(node => node.dataset.cptBeam === 'composer');
    app.sync();
    assert.equal(targets.get(surface.querySelector('[data-cpt-composer-effect]')), action);
    assert.ok(!beam());
    action.className = 'size-token-button-composer bg-neutral-solid text-neutral-solid';
    action.setAttribute('aria-label', 'Stop');
    app.sync();
    assert.equal(targets.size, 0);
    assert.ok(beam());
    action.className = 'size-token-button-composer bg-composer-primary text-composer-primary';
    action.setAttribute('aria-label', 'Send');
    app.sync();
    assert.ok(!beam());
    assert.equal(targets.get(surface.querySelector('[data-cpt-composer-effect]')), action);
    visible = false;
    app.sync();
    assert.equal(targets.size, 0);
    visible = true;
    app.sync();
    assert.equal(targets.get(surface.querySelector('[data-cpt-composer-effect]')), action);
  } finally {
    app.dispose();
  }
});

test('working beam follows the visible composer across layout changes and stops on send', t => {
  const { doc, view } = composerEnv(t);
  const root = doc.createElement('div');
  root.setAttribute('data-codex-composer-root', '');
  const [old, live] = [true, false].map(hidden => {
    const surface = doc.createElement('div');
    surface.setAttribute('data-composer-surface-variant', 'default');
    const editor = doc.createElement('div');
    editor.setAttribute('data-codex-composer', 'true');
    editor.checkVisibility = () => !hidden;
    surface.append(editor);
    root.append(surface);
    return surface;
  });
  const action = doc.createElement('button');
  action.setAttribute('aria-label', 'Arrêter');
  action.className = 'size-token-button-composer bg-neutral-solid text-neutral-solid';
  live.append(action);
  doc.body.append(root);
  const app = installAppearance(view, '', {}, () => ({ update() {}, dispose() {} }));
  try {
    app.attach();
    const beams = node => node.children.filter(child => child.dataset.cptBeam === 'composer');
    app.sync();
    assert.equal(beams(old).length, 0);
    assert.equal(beams(live).length, 1);
    doc.body.append(live);
    app.sync();
    assert.equal(beams(live).length, 1);
    action.className = 'size-token-button-composer bg-composer-primary';
    action.setAttribute('aria-label', 'Send');
    app.sync();
    assert.equal(beams(live).length, 0);
    action.setAttribute('aria-label', '停止');
    app.sync();
    assert.equal(beams(live).length, 1);
  } finally {
    app.dispose();
  }
});

test('composer effects keep their selection and preview independently of the idle switch', () => {
  const { doc, view, settings } = createMockEnv();
  let saved = '{"composer":false,"sidebar":false,"powerSlider":false}';
  const globals = {
    document: doc,
    window: { addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => saved, setItem: (_key, value) => { saved = value; } },
    CSSStyleSheet: class { replaceSync() {} },
    getComputedStyle: () => ({ color: '#367ff5', colorScheme: 'dark', position: 'relative' })
  };
  const previous = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  let app;
  try {
    const choices = new Map(['pixels', 'buddy'].map(kind => {
      const button = doc.createElement('button');
      button.setAttribute('data-composer-effect', kind);
      button.dataset.composerEffect = kind;
      return [kind, button];
    }));
    const toggle = doc.createElement('input');
    toggle.setAttribute('id', 'composer-effect-enabled');
    const sample = doc.createElement('div');
    sample.setAttribute('id', 'composer-effect-sample');
    const sampleSend = doc.createElement('span');
    sampleSend.setAttribute('id', 'composer-effect-sample-send');
    const hint = doc.createElement('span');
    hint.setAttribute('data-i18n', 'settings.composerEffect.previewHint');
    sample.append(hint, sampleSend);
    const buddyOptions = doc.createElement('label');
    buddyOptions.setAttribute('id', 'composer-buddy-size');
    const size = doc.createElement('input');
    size.setAttribute('type', 'range');
    const output = doc.createElement('output');
    buddyOptions.append(size, output);
    view.append(...choices.values(), toggle, buddyOptions, sample);
    view.host.isConnected = true;
    settings.hidden = false;
    const setEffect = effect => choices.get(effect).onclick();
    const selected = () => [...choices].filter(([,button]) => button.getAttribute('aria-pressed') === 'true').map(([kind]) => kind);
    const setEnabled = enabled => {
      toggle.checked = enabled;
      toggle.onchange({ target: toggle });
    };
    const composer = doc.createElement('div');
    composer.setAttribute('data-codex-composer-root', '');
    composer.dataset.composerPlacement = 'thread';
    const input = doc.createElement('div');
    input.setAttribute('data-codex-composer', '');
    const send = doc.createElement('button');
    send.setAttribute('aria-label', 'Send');
    composer.append(input, send);
    const row = doc.createElement('div');
    row.setAttribute('data-app-action-sidebar-thread-row', '');
    const spinner = doc.createElement('span');
    spinner.setAttribute('role', 'status');
    spinner.setAttribute('aria-label', 'Working');
    doc.body.append(composer, row);

    const targets = new Map();
    const mount = layer => ({ update(button) { targets.set(layer, button); }, dispose() { targets.delete(layer); } });
    const mountBeam = () => ({ update() {}, dispose() {} });
    const sizes = new Map();
    const buddy = layer => ({
      update(button, dark, percent) { sizes.set(layer, percent); },
      dispose() { sizes.delete(layer); }
    });
    const install = () => installAppearance(view, '', {}, mountBeam, null, null, '', null, { pixels: mount, buddy });
    app = install();
    app.attach();
    const findEffect = target => target.querySelector('[data-cpt-composer-effect]');
    const layer = () => findEffect(composer);
    app.sync();
    assert.deepEqual(selected(), ['pixels']);
    assert.equal(toggle.checked, false);
    assert.equal(layer(), null);
    assert.equal(findEffect(sample).getAttribute('data-cpt-composer-effect'), 'pixels');
    assert.equal(findEffect(sample).style.zIndex, '-1');
    assert.ok(sample.hasAttribute('data-cpt-composer-effect-host'));
    assert.ok(view.querySelector('style').textContent.includes('[data-cpt-composer-effect-host]{isolation:isolate}'));
    assert.equal(targets.get(findEffect(sample)), sampleSend);
    assert.equal(JSON.parse(saved).composerEffect, undefined);
    const workSample = view.querySelector('#composer-sample');
    assert.ok(workSample.children.some(child => child.dataset.cptBeam === 'composer'), 'both samples run with their workspace effects off');

    settings.hidden = true;
    app.sync();
    assert.equal(findEffect(sample), null);
    assert.equal(sample.hasAttribute('data-cpt-composer-effect-host'), false);
    settings.hidden = false;
    app.sync();
    assert.ok(findEffect(sample));

    setEnabled(true);
    const idleLayer = layer();
    assert.ok(idleLayer);
    assert.equal(idleLayer.style.zIndex, '-1');
    assert.ok(composer.hasAttribute('data-cpt-composer-effect-host'));
    assert.ok(doc.head.querySelector('style').textContent.includes('[data-cpt-composer-effect-host]{isolation:isolate}'));
    assert.ok(doc.head.querySelector('style').textContent.includes('[data-cpt-composer-effect-host] :is([data-composer-leading-controls],[data-composer-trailing-controls]){background-color:transparent!important}'));
    assert.equal(targets.get(idleLayer), send);
    assert.equal(JSON.parse(saved).composerEffect, 'pixels');
    assert.equal(JSON.parse(saved).composerEffectEnabled, true);
    assert.equal(JSON.parse(saved).composer, false);

    input.textContent = 'Draft';
    send.setAttribute('aria-busy', 'true');
    const attachment = doc.createElement('span');
    attachment.setAttribute('data-composer-attachment-pill', '');
    composer.append(attachment);
    row.append(spinner);
    app.sync();
    assert.equal(layer(), idleLayer);

    row.setAttribute('data-app-action-sidebar-thread-active', 'true');
    app.sync();
    assert.equal(layer(), null);
    composer.dataset.composerPlacement = 'home';
    app.sync();
    assert.ok(layer());
    composer.dataset.composerPlacement = 'thread';
    spinner.remove();
    send.setAttribute('aria-label', 'Stop');
    app.sync();
    assert.equal(layer(), null);
    send.setAttribute('aria-label', 'Send');
    app.sync();
    assert.ok(layer());

    setEnabled(false);
    assert.match(hint.textContent, /发送按钮/);
    assert.equal(buddyOptions.hidden, true);
    setEffect('buddy');
    assert.equal(buddyOptions.hidden, false);
    assert.equal(output.textContent, '100%');
    size.oninput({ target: { value: '135' } });
    assert.equal(output.textContent, '135%');
    assert.equal(sizes.get(findEffect(sample)), 135);
    assert.equal(JSON.parse(saved).buddySize, 135);
    assert.match(hint.textContent, /终端仔/);
    assert.deepEqual(selected(), ['buddy']);
    assert.equal(layer(), null);
    assert.equal(findEffect(sample).getAttribute('data-cpt-composer-effect'), 'buddy');

    app.dispose();
    app = install();
    app.attach();
    app.sync();
    assert.deepEqual(selected(), ['buddy']);
    assert.equal(toggle.checked, false);
    assert.equal(layer(), null);
    setEnabled(true);
    assert.equal(layer().getAttribute('data-cpt-composer-effect'), 'buddy');
    assert.equal(sizes.get(layer()), 135);
    size.oninput({ target: { value: '50' } });
    assert.equal(sizes.get(layer()), 50);
    assert.equal(sizes.get(findEffect(sample)), 50);
    setEffect('pixels');
    assert.equal(buddyOptions.hidden, true);
    assert.equal(sizes.size, 0);

    for (const [legacy, enabled] of [[{ composerEffect: 'off' }, false], [{ composerEffect: 'pixels' }, true], [{ composerParticles: true }, true]]) {
      app.dispose();
      saved = JSON.stringify({ composer: false, sidebar: false, powerSlider: false, ...legacy });
      app = install();
      app.attach();
      app.sync();
      assert.deepEqual(selected(), ['pixels']);
      assert.equal(toggle.checked, enabled);
      assert.equal(Boolean(layer()), enabled);
    }
  } finally {
    app?.dispose();
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
  }
});

test('power-slider CSS includes circular particles, @property stops, and no :has()', async () => {
  const css = await readFile(new URL('../desktop/power-slider.css', import.meta.url), 'utf8');
  assert.match(css, /@property --cpt-power-c0/);
  assert.match(css, /@property --cpt-power-c3/);
  const fill = css.match(/\[data-cpt-power-range\] \.cpt-power-fill\s*\{[^}]*z-index:\s*(\d+)/);
  assert.ok(Number(fill?.[1]) > 2, 'Fast canvas at z-index 2 must sit below the custom fill');
  assert.equal(css.includes(':has('), false);
  const circleCount = (css.match(/%3Ccircle\b/g) || []).length;
  assert.ok(circleCount >= 10, 'expected circular particles in both particle SVG strips');
});

test('overview settings contain the composer effect selector and effect previews', async () => {
  const html = await readFile(new URL('../desktop/overview.html', import.meta.url), 'utf8');
  const composer = html.match(/<article[^>]*id="composer-settings"[\s\S]*?<\/article>/)?.[0];
  assert.ok(composer, 'a single card contains both composer states');
  assert.match(composer, /<h2[^>]*>输入框动效<\/h2>/);
  assert.match(composer, /<section id="composer-options"[\s\S]*?<h3[^>]*>工作时<\/h3>[\s\S]*?role="switch"[\s\S]*?id="composer-sample" class="composer-effect-sample"[\s\S]*?<\/section>/);
  assert.match(composer, /<section id="composer-effect-options"[\s\S]*?<h3[^>]*>空闲时<\/h3>[\s\S]*?id="composer-effect-enabled"[^>]*role="switch"[\s\S]*?id="composer-effect-sample" class="composer-effect-sample"[\s\S]*?<\/section>/);
  assert.match(composer, /class="palettes" role="group" aria-labelledby="composer-idle-effect-label">\s*<button[^>]*data-composer-effect="pixels"[^>]*>像素浪潮<\/button>/);
  assert.match(composer, /data-composer-effect="buddy"[^>]*>终端仔<\/button>/);
  assert.match(html, /id="sidebar-options"[\s\S]*?<h2[^>]*>侧栏会话动效<\/h2>/);
  assert.match(html, /id="power-slider-options"[\s\S]*?<h2[^>]*>滑动块粒子动效<\/h2>[\s\S]*?role="switch"[^>]*aria-label="滑动块粒子动效"/);
  assert.match(html, /id="power-slider-sample"[^>]*data-model-picker-power-slider[\s\S]*?class="Track-sample"[\s\S]*?class="Range-sample"[\s\S]*?class="ThumbScale-sample"[\s\S]*?class="ThumbInput-sample"[\s\S]*?id="power-slider-fast"/);
  assert.match(html, /id="sidebar-sample" class="sample sample-thread"><span class="sample-thread-title"[^>]*>优化侧栏会话流光与设置面板，这里是示例<\/span><span class="sample-thread-time"[^>]*>刚刚<\/span><span class="sample-thread-spinner"/);
  assert.match(html, /\.sample-thread\s*\{[^}]*border:0/);
});

test('slider changes tint the menu model name and pulse for tier and Fast changes', t => {
  const { doc, view, observers } = composerEnv(t);
  localStorage.getItem = () => null;
  const node = (parent, cls, attrs = {}) => {
    const el = doc.createElement('span');
    el.className = cls;
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    parent.append(el);
    return el;
  };
  const menu = node(doc.body, '', { role: 'menu' });
  const toggle = node(menu, '', { 'data-model-picker-view-toggle': 'true' });
  const model = node(toggle, '', { 'data-model-selection-label': 'example' });
  const name = node(model, 'truncate');
  const container = node(menu, '', { 'data-model-picker-power-slider': '' });
  const root = node(container, '', { 'data-fast-mode': 'false' });
  node(node(node(root, 'Track-test'), 'Range-test'), 'Field-test');
  const thumb = node(root, 'ThumbScale-test', { role: 'slider', 'aria-valuemax': '4', 'aria-valuenow': '0' });
  const app = installAppearance(view, '', {});
  app.attach();
  app.sync();
  const ripple = thumb.querySelector('.cpt-power-ripple');
  assert.equal(ripple.animations.length, 0);
  const colors = new Set();
  for (let tier = 0; tier <= 4; tier++) {
    thumb.setAttribute('aria-valuenow', String(tier));
    for (const observer of observers) observer.trigger(thumb);
    colors.add(name.style.getPropertyValue('--cpt-name-end'));
    assert.equal(name.animations.length, tier);
    assert.equal(ripple.animations.length, tier);
  }
  assert.equal(colors.size, 5);
  root.setAttribute('data-fast-mode', 'true');
  for (const observer of observers) observer.trigger(root);
  assert.equal(name.animations.length, 5);
  assert.equal(ripple.animations.length, 5);
  root.setAttribute('data-reduced-motion', 'true');
  thumb.setAttribute('aria-valuenow', '2');
  for (const observer of observers) observer.trigger(root);
  assert.equal(name.animations.length, 5);
  assert.equal(ripple.animations.at(-1).playState, 'idle');
  root.setAttribute('data-locked', 'true');
  for (const observer of observers) observer.trigger(root);
  assert.equal(name.hasAttribute('data-cpt-power-name'), false);
  assert.equal(name.style.getPropertyValue('--cpt-name-end'), '');
  root.removeAttribute('data-locked');
  for (const observer of observers) observer.trigger(root);
  assert.ok(name.hasAttribute('data-cpt-power-name'));
  app.dispose();
  assert.equal(name.hasAttribute('data-cpt-power-name'), false);
  assert.equal(ripple.isConnected, false);
});

test('the native field animates without a thumb and leaves the orbit canvas available', t => {
  const { doc, view, observers, MockCanvas } = composerEnv(t);
  t.mock.method(localStorage, 'getItem', () => null);
  const canvasDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'HTMLCanvasElement');
  Object.defineProperty(globalThis, 'HTMLCanvasElement', { value: MockCanvas, configurable: true });
  t.after(() => {
    if (canvasDescriptor) Object.defineProperty(globalThis, 'HTMLCanvasElement', canvasDescriptor);
    else delete globalThis.HTMLCanvasElement;
  });
  const node = (parent, cls, attrs = {}, tag = 'span') => {
    const el = doc.createElement(tag);
    el.className = cls;
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    parent.append(el);
    return el;
  };
  const root = node(doc.body, '', { 'data-model-picker-power-slider': '', 'data-fast-mode': 'false' });
  const legacyRange = node(node(root, 'Track-legacy'), 'Range-legacy');
  const unrecognizedCanvas = node(legacyRange, '', {}, 'canvas');
  const orbit = node(root, '', { 'data-model-picker-power-slider-orbit-field': '' });
  const range = node(node(orbit, 'native Track-new'), 'native Range-new');
  const field = node(range, 'native Field-new');
  const canvas = node(field, '', {}, 'canvas');
  const ticks = Array.from({ length: 4 }, (_, index) =>
    node(root, 'Tick-native', { 'data-selected': String(index === 0) }));
  const app = installAppearance(view, '', {});
  app.attach();
  try {
    app.sync();
    assert.equal(legacyRange.hasAttribute('data-cpt-power-range'), false);
    assert.equal(range.hasAttribute('data-cpt-power-range'), true);
    assert.deepEqual(unrecognizedCanvas.getContext('webgl'), { kind: 'real', type: 'webgl' });
    assert.deepEqual(canvas.getContext('webgl2'), { kind: 'real', type: 'webgl2' });
    const clip = field.querySelector('.cpt-power-clip');
    const animation = clip.querySelector('.cpt-power-particles-a').animations[0];
    const initialRate = animation.playbackRate;
    ticks[1].setAttribute('data-selected', 'true');
    for (const observer of observers) observer.trigger(ticks[1]);
    const tierRate = animation.playbackRate;
    assert.ok(tierRate > initialRate);
    root.setAttribute('data-fast-mode', 'true');
    for (const observer of observers) observer.trigger(root);
    assert.ok(animation.playbackRate > tierRate);
    assert.equal(field.querySelector('.cpt-power-clip'), clip);

    const thumb = node(root, 'native ThumbScale-new', { role: 'slider', 'aria-valuenow': '2', 'aria-valuemax': '3' });
    app.sync();
    assert.ok(thumb.querySelector('.cpt-power-ripple'));
    assert.equal(animation.playState, 'idle');
    thumb.remove();
    app.sync();
    assert.ok(field.querySelector('.cpt-power-clip'));
    field.remove();
    app.sync();
    assert.equal(root.hasAttribute('data-cpt-power-slider'), false);
    assert.equal(range.hasAttribute('data-cpt-power-range'), false);
  } finally {
    app.dispose();
  }
});

test('power slider updates tier colors, particle speed, GPU transforms, and blocks hidden WebGL', () => {
  const { doc, view, MockMutationObserver, MockCanvas, observers } = createMockEnv();
  const prevDescriptors = Object.fromEntries(
    ['document', 'window', 'localStorage', 'CSSStyleSheet', 'MutationObserver', 'HTMLCanvasElement', 'getComputedStyle', 'matchMedia']
      .map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)])
  );

  for (const [k, v] of Object.entries({
    document: doc,
    window: { addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} },
    CSSStyleSheet: class { replaceSync() {} },
    MutationObserver: MockMutationObserver,
    HTMLCanvasElement: MockCanvas,
    getComputedStyle: () => ({ color: '#367ff5', colorScheme: 'dark', borderRadius: '0px', overflow: 'visible', position: 'relative' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  })) {
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }

  try {
    const app1 = installAppearance(view, '', {}, () => {}, () => {}, null, '/* slider */');
    const app2 = installAppearance(view, '', {}, () => {}, () => {}, null, '/* slider */');
    app1.attach();

    // Build mock Codex power slider DOM
    const container = doc.createElement('div');
    container.setAttribute('data-model-picker-power-slider', '');
    const root = doc.createElement('span');
    root.setAttribute('data-fast-mode', 'false');
    root.setAttribute('data-highlighted', 'false');
    const track = doc.createElement('span');
    track.className = 'Track-eoFI82';
    const range = doc.createElement('span');
    range.className = 'Range-CJS9gM';
    const nativeCanvas = doc.createElement('canvas');
    range.append(nativeCanvas);
    track.append(range);
    const thumbRail = doc.createElement('div');
    thumbRail.className = 'ThumbRail-wSdbev';
    const thumb = doc.createElement('span');
    thumb.className = 'ThumbScale-Hvw8Fr';
    thumb.style.left = 'calc(0% + 13px)';
    const radixWrapper = doc.createElement('span');
    radixWrapper.append(thumb);
    thumbRail.append(radixWrapper);
    const sliderInput = doc.createElement('span');
    sliderInput.className = 'ThumbInput-uGPr52';
    sliderInput.setAttribute('role', 'slider');
    sliderInput.setAttribute('aria-valuemin', '0');
    sliderInput.setAttribute('aria-valuemax', '3');
    sliderInput.setAttribute('aria-valuenow', '0');
    root.append(track, thumbRail, sliderInput);
    container.append(root);
    doc.body.append(container);

    // WebGL is blocked inside the power slider, but allowed elsewhere.
    const otherCanvas = doc.createElement('canvas');
    doc.body.append(otherCanvas);
    assert.equal(nativeCanvas.getContext('webgl'), null);
    assert.deepEqual(otherCanvas.getContext('webgl'), { kind: 'real', type: 'webgl' });

    // Re-injection ordering (new.attach() before prev.dispose()) keeps the WebGL guard intact.
    app2.attach();
    app1.dispose();
    assert.equal(nativeCanvas.getContext('webgl'), null);

    app2.sync();
    assert.equal(root.hasAttribute('data-cpt-power-slider'), true);

    const particlesA = track.querySelector('.cpt-power-particles-a');
    const particlesB = track.querySelector('.cpt-power-particles-b');
    assert.ok(particlesA && particlesB);
    const animA = particlesA.animations[0];
    const animB = particlesB.animations[0];
    assert.ok(animA && animB);

    const clip = track.querySelector('.cpt-power-clip');
    const surface = clip.querySelector('.cpt-power-surface');
    assert.equal(clip.style.transform, 'translate3d(calc(calc(0% + 13px) - 100%),0,0)');
    assert.equal(surface.style.transform, 'translate3d(calc(100% - calc(0% + 13px)),0,0)');

    thumb.style.left = '';
    thumb.style.transform = 'translateX(50px)';
    track.getBoundingClientRect = () => ({ left: 10, width: 100 });
    thumb.getBoundingClientRect = () => ({ left: 50, width: 20 });
    for (const observer of observers) observer.trigger(thumb);
    assert.equal(clip.style.transform, 'translate3d(calc(50% - 100%),0,0)');

    // New picker moves the entire rail, leaving the thumb's inline style unchanged.
    thumb.style.transform = '';
    const haloClip = root.querySelector('.cpt-power-halo').querySelector('.cpt-power-clip');
    let layoutReads = 0;
    thumbRail.getBoundingClientRect = () => ({ width: 80 });
    for (const center of [75, 50, 25]) {
      const pixels = center === 75 ? -3 : 3;
      const percent = (center - 7 - pixels) / 80 * 100;
      thumbRail.style.transform = `translateX(calc(${percent}% ${pixels < 0 ? '-' : '+'} 3px))`;
      thumb.getBoundingClientRect = () => {
        layoutReads++;
        return { left: 10 + center - 14, width: 28 };
      };
      for (const observer of observers) observer.trigger(thumbRail);
      assert.equal(clip.style.transform, `translate3d(calc(${center}% - 100%),0,0)`);
      assert.equal(surface.style.transform, `translate3d(calc(100% - ${center}%),0,0)`);
      assert.equal(haloClip.style.transform, clip.style.transform);
    }

    assert.equal(layoutReads, 1, 'rail animation reuses the first geometry measurement');

    // Stepping through tiers 0 -> 1 -> 2 -> 3 produces distinct colors and strictly faster particles.
    const tierColors = [];
    const tierRates = [];
    for (let i = 0; i <= 3; i++) {
      sliderInput.setAttribute('aria-valuenow', String(i));
      root.setAttribute('data-highlighted', String(i === 3));
      for (const obs of observers) obs.trigger(sliderInput);
      tierColors.push([0, 1, 2, 3].map(k => root.style.getPropertyValue('--cpt-power-c' + k)).join(','));
      tierRates.push(animA.playbackRate);
    }
    assert.equal(new Set(tierColors).size, 4, 'each tier should have a distinct color ramp');
    for (let i = 1; i < tierRates.length; i++) {
      assert.ok(tierRates[i] > tierRates[i - 1], `tier ${i} speed (${tierRates[i]}) should exceed tier ${i - 1} (${tierRates[i - 1]})`);
    }

    // Fast mode further increases particle speed and shifts palette.
    const normalMaxRate = animA.playbackRate;
    const normalMaxColor = tierColors[3];
    root.setAttribute('data-fast-mode', 'true');
    for (const obs of observers) obs.trigger(root);
    assert.ok(animA.playbackRate > normalMaxRate, 'fast mode should accelerate particles');
    const fastMaxColor = [0, 1, 2, 3].map(k => root.style.getPropertyValue('--cpt-power-c' + k)).join(',');
    assert.notEqual(fastMaxColor, normalMaxColor, 'fast mode should shift gradient colors');

    // Reduced motion pauses both particle animations.
    root.setAttribute('data-reduced-motion', 'true');
    for (const obs of observers) obs.trigger(root);
    assert.equal(animA.playState, 'paused');
    assert.equal(animB.playState, 'paused');

    // CSS-driven picker replaces the artwork without replacing the thumb.
    // The native range alone clips the stationary artwork at every position.
    const field = doc.createElement('div');
    field.className = 'Field-native';
    const newTrack = doc.createElement('div');
    newTrack.className = 'Track-native';
    const newRange = doc.createElement('div');
    newRange.className = 'Range-native';
    newRange.append(field);
    newTrack.append(newRange);
    track.remove();
    root.append(newTrack);
    thumbRail.style.transform = '';
    root.style.setProperty('--slider-position', '50%');
    app2.sync();
    const nativeClip = field.querySelector('.cpt-power-clip');
    assert.ok(nativeClip);
    assert.ok(newTrack.hasAttribute('data-cpt-power-glow'));
    assert.equal(root.querySelector('.cpt-power-halo'), null);
    for (const position of ['13px', '50%', 'calc(100% - 13px)']) {
      root.style.setProperty('--slider-position', position);
      app2.sync();
      assert.equal(field.querySelector('.cpt-power-clip'), nativeClip);
      assert.ok(!nativeClip.style.transform);
      assert.ok(!nativeClip.querySelector('.cpt-power-surface').style.transform);
    }

    // Final dispose restores HTMLCanvasElement.prototype.getContext and cleans slider DOM.
    app2.dispose();
    assert.equal(newTrack.hasAttribute('data-cpt-power-glow'), false);
    assert.equal(nativeClip.isConnected, false);
    assert.equal(root.hasAttribute('data-cpt-power-slider'), false);
    assert.deepEqual(nativeCanvas.getContext('webgl'), { kind: 'real', type: 'webgl' });
  } finally {
    for (const [k, desc] of Object.entries(prevDescriptors)) {
      if (desc === undefined) delete globalThis[k];
      else Object.defineProperty(globalThis, k, desc);
    }
  }
});

test('power slider toggle persists, restores native slider when disabled, and respects saved false state', () => {
  const { doc, view, powerSliderSwitch, MockMutationObserver, MockCanvas } = createMockEnv();
  const prevDescriptors = Object.fromEntries(
    ['document', 'window', 'localStorage', 'CSSStyleSheet', 'MutationObserver', 'HTMLCanvasElement', 'getComputedStyle', 'matchMedia']
      .map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)])
  );
  const store = new Map();

  for (const [k, v] of Object.entries({
    document: doc,
    window: { addEventListener() {}, removeEventListener() {} },
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, val) => { store.set(key, String(val)); }
    },
    CSSStyleSheet: class { replaceSync() {} },
    MutationObserver: MockMutationObserver,
    HTMLCanvasElement: MockCanvas,
    getComputedStyle: () => ({ color: '#367ff5', colorScheme: 'dark', borderRadius: '0px', overflow: 'visible', position: 'relative' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  })) {
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }

  try {
    const container = doc.createElement('div');
    container.setAttribute('data-model-picker-power-slider', '');
    const root = doc.createElement('span');
    root.setAttribute('data-fast-mode', 'false');
    root.setAttribute('data-highlighted', 'false');
    const track = doc.createElement('span');
    track.className = 'Track-eoFI82';
    const range = doc.createElement('span');
    range.className = 'Range-CJS9gM';
    const nativeCanvas = doc.createElement('canvas');
    range.append(nativeCanvas);
    track.append(range);
    const thumbRail = doc.createElement('div');
    thumbRail.className = 'VisualThumbRail-hji66C';
    const thumb = doc.createElement('span');
    thumb.className = 'ThumbScale-Hvw8Fr';
    thumb.style.left = 'calc(33% + 4px)';
    thumbRail.append(thumb);
    const sliderInput = doc.createElement('span');
    sliderInput.className = 'ThumbInput-uGPr52';
    sliderInput.setAttribute('role', 'slider');
    sliderInput.setAttribute('aria-valuemin', '0');
    sliderInput.setAttribute('aria-valuemax', '3');
    sliderInput.setAttribute('aria-valuenow', '1');
    root.append(track, thumbRail, sliderInput);
    container.append(root);
    doc.body.append(container);

    const app = installAppearance(view, '', {}, () => {}, () => {}, null, '/* slider */');
    app.attach();
    app.sync();

    assert.equal(powerSliderSwitch.checked, true);
    assert.equal(root.hasAttribute('data-cpt-power-slider'), true);
    assert.equal(nativeCanvas.getContext('webgl'), null);

    // Disable via settings switch
    powerSliderSwitch.checked = false;
    powerSliderSwitch.onchange({ target: powerSliderSwitch });
    assert.equal(root.hasAttribute('data-cpt-power-slider'), false);
    assert.equal(track.querySelector('.cpt-power-clip'), null);
    assert.equal(root.querySelector('.cpt-power-halo'), null);
    assert.deepEqual(nativeCanvas.getContext('webgl'), { kind: 'real', type: 'webgl' });
    assert.deepEqual(app.previewState(), { composer: false, sidebar: false });
    assert.equal(JSON.parse(store.get('codex-powertools.appearance.v1')).powerSlider, false);

    // A fresh instance loading saved powerSlider=false does not guard WebGL or enhance sliders
    app.dispose();
    const appDisabled = installAppearance(view, '', {}, () => {}, () => {}, null, '/* slider */');
    appDisabled.attach();
    appDisabled.sync();
    assert.equal(powerSliderSwitch.checked, false);
    assert.equal(root.hasAttribute('data-cpt-power-slider'), false);
    assert.deepEqual(nativeCanvas.getContext('webgl'), { kind: 'real', type: 'webgl' });

    // Re-enable via settings switch
    powerSliderSwitch.checked = true;
    powerSliderSwitch.onchange({ target: powerSliderSwitch });
    assert.equal(root.hasAttribute('data-cpt-power-slider'), true);
    assert.ok(track.querySelector('.cpt-power-clip'));
    assert.equal(nativeCanvas.getContext('webgl'), null);
    assert.equal(JSON.parse(store.get('codex-powertools.appearance.v1')).powerSlider, true);

    appDisabled.dispose();
  } finally {
    for (const [k, desc] of Object.entries(prevDescriptors)) {
      if (desc === undefined) delete globalThis[k];
      else Object.defineProperty(globalThis, k, desc);
    }
  }
});

test('settings power-slider sample runs inside shadow view, follows visibility, and responds to tier/fast controls', () => {
  const { doc, view, settings, powerSliderGroup, powerSliderSwitch, MockElement, MockMutationObserver, MockCanvas, observers } = createMockEnv();
  const prevDescriptors = Object.fromEntries(
    ['document', 'window', 'localStorage', 'CSSStyleSheet', 'MutationObserver', 'HTMLCanvasElement', 'getComputedStyle', 'matchMedia']
      .map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)])
  );
  const store = new Map([
    ['codex-powertools.appearance.v1', JSON.stringify({ composer: false, sidebar: false, powerSlider: true })]
  ]);

  for (const [k, v] of Object.entries({
    document: doc,
    window: { addEventListener() {}, removeEventListener() {} },
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, val) => { store.set(key, String(val)); }
    },
    CSSStyleSheet: class { replaceSync() {} },
    MutationObserver: MockMutationObserver,
    HTMLCanvasElement: MockCanvas,
    getComputedStyle: () => ({ color: '#367ff5', colorScheme: 'dark', borderRadius: '0px', overflow: 'visible', position: 'relative' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  })) {
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }

  try {
    const sampleShell = new MockElement('div');
    sampleShell.setAttribute('id', 'power-slider-sample');
    sampleShell.setAttribute('data-model-picker-power-slider', '');
    const sampleRoot = new MockElement('span');
    sampleRoot.setAttribute('data-fast-mode', 'false');
    sampleRoot.setAttribute('data-highlighted', 'false');
    const sampleTrack = new MockElement('span');
    sampleTrack.className = 'Track-sample';
    sampleTrack.getBoundingClientRect = () => ({ left: 0, width: 280 });
    const sampleRange = new MockElement('span');
    sampleRange.className = 'Range-sample';
    const tickRail = new MockElement('span');
    tickRail.className = 'TickRail-sample';
    const ticks = Array.from({ length: 4 }, () => {
      const tick = new MockElement('span');
      tick.className = 'Tick-sample';
      tickRail.append(tick);
      return tick;
    });
    sampleTrack.append(sampleRange, tickRail);
    const thumbRail = new MockElement('span');
    thumbRail.className = 'VisualThumbRail-sample';
    const sampleThumb = new MockElement('span');
    sampleThumb.className = 'ThumbScale-sample';
    thumbRail.append(sampleThumb);
    const sampleInput = new MockElement('span');
    sampleInput.className = 'ThumbInput-sample';
    sampleInput.setAttribute('role', 'slider');
    sampleInput.setAttribute('aria-valuemin', '0');
    sampleInput.setAttribute('aria-valuemax', '3');
    sampleInput.setAttribute('aria-valuenow', '2');
    sampleRoot.append(sampleTrack, thumbRail, sampleInput);
    sampleShell.append(sampleRoot);

    const tierButtons = Array.from({ length: 4 }, (_, i) => {
      const btn = new MockElement('button');
      btn.setAttribute('data-power-tier', String(i));
      return btn;
    });
    const fastBtn = new MockElement('button');
    fastBtn.setAttribute('id', 'power-slider-fast');
    fastBtn.setAttribute('aria-pressed', 'false');
    powerSliderGroup.append(sampleShell, ...tierButtons, fastBtn);

    const app = installAppearance(view, '', {}, () => {}, () => {}, null, '/* slider-css */');
    app.attach();

    // Shadow-DOM power slider CSS is injected into view on attach.
    assert.ok(view.querySelectorAll('style').some(el => el.textContent.includes('/* slider-css */')));
    // Default tier 2 positions thumb and native fallback range before enhancement.
    assert.equal(sampleThumb.style.left, 'calc(66.667% - 4.33px)');
    assert.equal(sampleRange.style.width, 'calc(66.667% - 4.33px)');
    assert.equal(ticks.filter(t => t.getAttribute('data-selected') === 'true').length, 3);

    // Hidden settings tab does not run sample particle animations.
    app.sync();
    assert.equal(sampleRoot.hasAttribute('data-cpt-power-slider'), false);

    // Opening settings tab enhances the sample slider.
    view.host.isConnected = true;
    settings.hidden = false;
    app.sync();
    assert.equal(sampleRoot.hasAttribute('data-cpt-power-slider'), true);
    const particlesA = sampleTrack.querySelector('.cpt-power-particles-a');
    assert.ok(particlesA?.animations[0]);
    const tier2Rate = particlesA.animations[0].playbackRate;

    // Clicking tier 3 ("超高") updates attributes, thumb/range geometry, and accelerates particles.
    tierButtons[3].onclick();
    for (const obs of observers) {
      obs.trigger(sampleInput);
      obs.trigger(sampleRoot);
      obs.trigger(sampleThumb);
    }
    assert.equal(sampleInput.getAttribute('aria-valuenow'), '3');
    assert.equal(sampleRoot.getAttribute('data-highlighted'), 'true');
    assert.equal(sampleThumb.style.left, 'calc(100% - 13px)');
    assert.equal(sampleRange.style.width, 'calc(100% - 13px)');
    assert.equal(tierButtons[3].getAttribute('aria-pressed'), 'true');
    const tier3Rate = particlesA.animations[0].playbackRate;
    assert.ok(tier3Rate > tier2Rate);

    // Toggling fast mode updates data-fast-mode, aria-pressed, and further accelerates particles.
    fastBtn.onclick();
    for (const obs of observers) obs.trigger(sampleRoot);
    assert.equal(sampleRoot.getAttribute('data-fast-mode'), 'true');
    assert.equal(fastBtn.getAttribute('aria-pressed'), 'true');
    assert.ok(particlesA.animations[0].playbackRate > tier3Rate);

    // Turning off powerSlider removes particle layers while leaving native sample interactive.
    powerSliderSwitch.checked = false;
    powerSliderSwitch.onchange({ target: powerSliderSwitch });
    assert.equal(sampleRoot.hasAttribute('data-cpt-power-slider'), false);
    assert.equal(sampleTrack.querySelector('.cpt-power-clip'), null);
    tierButtons[1].onclick();
    assert.equal(sampleThumb.style.left, 'calc(33.333% + 4.33px)');
    assert.equal(sampleRange.style.width, 'calc(33.333% + 4.33px)');

    // Re-enabling and then hiding settings tab cleans up sample layers again.
    powerSliderSwitch.checked = true;
    powerSliderSwitch.onchange({ target: powerSliderSwitch });
    assert.equal(sampleRoot.hasAttribute('data-cpt-power-slider'), true);
    settings.hidden = true;
    app.sync();
    assert.equal(sampleRoot.hasAttribute('data-cpt-power-slider'), false);

    app.dispose();
    assert.equal(view.querySelectorAll('style').length, 0);
  } finally {
    for (const [k, desc] of Object.entries(prevDescriptors)) {
      if (desc === undefined) delete globalThis[k];
      else Object.defineProperty(globalThis, k, desc);
    }
  }
});

test('active thread shortcuts follow native rows and persist independently of sidebar effects', t => {
  const { doc, view } = composerEnv(t);
  let stored = '{"sidebar":true,"powerSlider":false}';
  localStorage.getItem = () => stored;
  localStorage.setItem = (_, value) => { stored = value; };
  const toggle = doc.createElement('input');
  toggle.setAttribute('id', 'active-threads');
  view.append(toggle);
  const menu = doc.createElement('div');
  doc.body.append(menu);
  function thread(id) {
    const row = doc.createElement('div');
    row.setAttribute('data-app-action-sidebar-thread-row', '');
    row.setAttribute('data-app-action-sidebar-thread-id', id);
    row.setAttribute('data-app-action-sidebar-thread-title', 'Same title');
    const spinner = doc.createElement('span');
    spinner.setAttribute('role', 'status');
    spinner.setAttribute('aria-label', 'Working');
    row.append(spinner);
    doc.body.append(row);
    return row;
  }
  const first = thread('a');
  const native = doc.createElement('span');
  native.setAttribute('data-thread-title', '');
  native.setAttribute('id', 'original');
  native.cloneNode = () => {
    const copy = doc.createElement('span');
    copy.setAttribute('id', 'original');
    copy.setAttribute('data-thread-title', '');
    return copy;
  };
  first.append(native);
  const duplicate = thread('a');
  const second = thread('b');
  const project = doc.createElement('div');
  project.setAttribute('data-app-action-sidebar-project-id', 'p1');
  project.setAttribute('data-app-action-sidebar-project-label', 'codex-powertools');
  const list = doc.createElement('div');
  list.setAttribute('data-app-action-sidebar-project-list-id', 'p1');
  list.append(duplicate);
  doc.body.append(project, list);
  second.setAttribute('data-app-action-sidebar-project-label', '另一个项目');
  const pill = doc.createElement('span');
  pill.className = 'inline-flex overflow-hidden rounded-full py-0.5 text-chart-green';
  const label = doc.createElement('span');
  label.className = 'truncate';
  label.textContent = '需要审批';
  pill.append(label);
  second.replaceChildren(pill);
  const unread = thread('unread');
  const existingDot = doc.createElement('span');
  existingDot.className = 'bg-unread';
  existingDot.setAttribute('aria-hidden', 'true');
  unread.replaceChildren(existingDot);
  const idle = thread('c');
  idle.children[0].setAttribute('role', 'img');
  const install = () => installAppearance(view, '', {}, null, null, null, '', null, {}, menu);
  let app = install();
  app.attach();
  app.sync();
  assert.equal(toggle.checked, true);
  const group = menu.nextElementSibling;
  assert.equal(group.children.length, 3);
  const [working, waiting, existing] = group.children;
  assert.ok(existing.children[1].hasAttribute('data-unread'));
  assert.equal(existing.children.some(child => child.dataset.cptBeam), false);
  const openedUnread = thread('unread');
  openedUnread.replaceChildren();
  openedUnread.setAttribute('data-app-action-sidebar-thread-active', 'true');
  const currentDot = doc.createElement('span');
  currentDot.className = 'bg-unread';
  currentDot.setAttribute('aria-hidden', 'true');
  openedUnread.append(currentDot);
  app.sync();
  assert.ok(existing.isConnected);
  currentDot.remove();
  app.sync();
  assert.equal(existing.isConnected, false);
  assert.ok(existingDot.isConnected);
  openedUnread.remove();
  app.sync();

  const openedApproval = thread('b');
  openedApproval.setAttribute('data-app-action-sidebar-thread-active', 'true');
  const currentPill = doc.createElement('span');
  currentPill.className = pill.className;
  const currentLabel = doc.createElement('span');
  currentLabel.className = 'truncate';
  currentLabel.textContent = label.textContent;
  currentPill.append(currentLabel);
  openedApproval.replaceChildren(currentPill);
  // Opening a pending conversation preserves its action. A resolved or hidden
  // action on the open row clears it even while the other copy still has it.
  app.sync();
  assert.equal(waiting.children[1].textContent, '需要审批');
  currentPill.setAttribute('hidden', '');
  app.sync();
  assert.equal(waiting.isConnected, false);
  assert.ok(pill.isConnected);
  assert.equal(group.children.length, 2);
  openedApproval.remove();
  app.sync();
  const updatedWaiting = group.children[1];
  const copy = working.querySelector('[data-thread-title]');
  assert.ok(copy && copy !== native);
  assert.equal(copy.getAttribute('id'), null);
  assert.equal(native.getAttribute('id'), 'original');
  const projectName = button => button.children[2].children.map(part => part.textContent).join('');
  assert.equal(projectName(working), 'codex-powertools');
  assert.equal(projectName(updatedWaiting), '另一个项目');
  assert.equal(working.children[3].dataset.cptBeam, 'sidebar');
  const workingIndicator = first.querySelector('[role="status"][aria-label]');
  workingIndicator.checkVisibility = () => false;
  first.setAttribute('data-app-action-sidebar-thread-active', 'true');
  app.sync();
  assert.equal(group.children[0], working);
  assert.equal(working.children[3].dataset.cptBeam, 'sidebar');
  first.removeAttribute('data-app-action-sidebar-thread-active');
  assert.equal(waiting.children[1].textContent, '需要审批');
  assert.ok(waiting.children[1].hasAttribute('data-approval'));
  assert.equal(waiting.children.length, 3);
  const dot = doc.createElement('span');
  dot.className = 'bg-unread';
  duplicate.append(dot);
  app.sync();
  assert.equal(working.children.length, 3);
  assert.ok(working.children[1].hasAttribute('data-unread'));
  assert.equal(first.children.some(child => child.dataset.cptBeam), false);
  dot.remove();
  project.setAttribute('data-app-action-sidebar-project-label', 'renamed');
  first.remove();
  label.textContent = 'Needs input';
  pill.className = 'inline-flex overflow-hidden rounded-full py-0.5 text-accent';
  app.sync();
  assert.equal(group.children[1], working);
  assert.equal(updatedWaiting.children[1].textContent, 'Needs input');
  assert.equal(updatedWaiting.children[1].hasAttribute('data-approval'), false);
  assert.equal(working.children[3].dataset.cptBeam, 'sidebar');
  assert.equal(projectName(working), 'renamed');
  assert.equal(projectName(updatedWaiting), '另一个项目');
  let clicked = false;
  duplicate.click = () => { clicked = true; };
  working.onclick();
  assert.ok(clicked);
  toggle.onchange({ target: { checked: false } });
  assert.equal(group.isConnected, false);
  assert.equal(JSON.parse(stored).activeThreads, false);
  app.dispose();
  app = install();
  app.attach();
  app.sync();
  assert.equal(toggle.checked, false);
  assert.equal(menu.nextElementSibling, second);
  toggle.onchange({ target: { checked: true } });
  assert.equal(menu.nextElementSibling.children.length, 3);
  assert.ok(menu.nextElementSibling.children[2].children[1].hasAttribute('data-unread'));
  existingDot.remove();
  app.sync();
  assert.equal(menu.nextElementSibling.children.length, 2);
  duplicate.replaceChildren(dot);
  pill.remove();
  app.sync();
  assert.equal(menu.nextElementSibling.children.length, 1);
  assert.ok(menu.nextElementSibling.children[0].children[1].hasAttribute('data-unread'));
  dot.remove();
  app.sync();
  assert.equal(menu.nextElementSibling, second);
  app.dispose();
});

test('Antigravity toggle follows detection until explicitly changed and survives remounts', t => {
  const { doc, view } = composerEnv(t);
  let stored = '{"powerSlider":false}';
  localStorage.getItem = () => stored;
  localStorage.setItem = (_, value) => { stored = value; };
  const toggle = doc.createElement('input');
  toggle.setAttribute('id', 'agy-mentions');
  view.append(toggle);
  let enabled;
  const agy = { setEnabled(value) { enabled = value; } };
  function mount(detected, expected) {
    const app = installAppearance(view, '', {}, null, null, null, '', null, {}, null, agy, detected);
    app.attach();
    assert.equal(toggle.checked, expected);
    assert.equal(enabled, expected);
    return app;
  }
  let app = mount(false, false);
  view.querySelector('#sidebar-style').onchange({ target: { value: 'pulse-inner' } });
  assert.equal(JSON.parse(stored).agyMentions, undefined);
  app.dispose();
  app = mount(true, true);
  toggle.onchange({ target: { checked: false } });
  assert.equal(enabled, false);
  assert.equal(JSON.parse(stored).agyMentions, false);
  app.dispose();
  app = mount(true, false);
  toggle.onchange({ target: { checked: true } });
  assert.equal(enabled, true);
  app.dispose();
  mount(false, true).dispose();
});

test('reverse switch follows CDP availability and explains how to enable it', t => {
  const { doc, view } = composerEnv(t);
  const toggle = doc.createElement('input');
  const hint = doc.createElement('small');
  toggle.setAttribute('id', 'codex-mentions');
  hint.setAttribute('id', 'codex-mentions-hint');
  view.append(toggle);
  view.append(hint);
  let saved;
  const agy = {
    setEnabled() {},
    setCodexMentions(enabled, done) {
      saved = enabled;
      done({ available: true, enabled });
    }
  };
  const app = installAppearance(view, '', {}, null, null, null, '', null, {}, null, agy);
  app.attach();
  assert.equal(toggle.disabled, true);
  assert.equal(toggle.checked, false);
  assert.match(hint.textContent, /开启 CDP 端口/);
  app.syncCodexMentions({ available: true, enabled: true });
  assert.equal(toggle.disabled, false);
  assert.equal(toggle.checked, true);
  assert.match(hint.textContent, /@codex-/);
  toggle.checked = false;
  toggle.onchange();
  assert.equal(saved, false);
  app.repaint();
  assert.equal(toggle.checked, false);
  app.syncCodexMentions({ available: false, enabled: true });
  assert.equal(toggle.disabled, true);
  assert.equal(toggle.checked, false);
  assert.match(hint.textContent, /开启 CDP 端口/);
  app.dispose();
});

test('turn timing defaults on for existing settings and remembers the switch across mounts', t => {
  const { doc, view } = composerEnv(t);
  let stored = '{"composer":false,"powerSlider":false}';
  localStorage.getItem = () => stored;
  localStorage.setItem = (_, value) => { stored = value; };
  const toggle = doc.createElement('input');
  toggle.setAttribute('id', 'turn-timing');
  view.append(toggle);
  const root = doc.createElement('div');
  root.setAttribute('data-codex-composer-root', '');
  const input = doc.createElement('div');
  input.setAttribute('data-codex-composer', 'true');
  root.append(input);
  const row = doc.createElement('div');
  row.setAttribute('data-app-action-sidebar-thread-row', '');
  row.setAttribute('data-app-action-sidebar-thread-active', 'true');
  row.setAttribute('data-app-action-sidebar-thread-id', 'a');
  doc.body.append(row, root);
  function mount() {
    const app = installAppearance(view, '', {});
    app.attach();
    app.setTurns({ a:{ completed:Date.now(), duration:2000, speed:30 } });
    app.sync();
    return app;
  }
  let app = mount();
  try {
    assert.equal(toggle.checked, true);
    assert.ok(root.querySelector('.cpt-turn-timing'));
    toggle.onchange({ target:{ checked:false } });
    assert.equal(root.querySelector('.cpt-turn-timing'), null);
    assert.equal(JSON.parse(stored).turnTiming, false);
    app.dispose();
    app = mount();
    assert.equal(toggle.checked, false);
    assert.equal(root.querySelector('.cpt-turn-timing'), null);
    toggle.onchange({ target:{ checked:true } });
    assert.ok(root.querySelector('.cpt-turn-timing'));
    assert.equal(JSON.parse(stored).composer, false);
  } finally { app.dispose(); }
});

test('composer timer follows the active thread and replaces elapsed time with completed metrics', t => {
  const { doc, view } = composerEnv(t);
  t.mock.method(globalThis, 'getComputedStyle', () => ({ borderRadius: '24px', position: 'static' }));
  const events = new EventTarget();
  window.location = { origin:'app://-' };
  window.addEventListener = events.addEventListener.bind(events);
  window.removeEventListener = events.removeEventListener.bind(events);
  function notify(method, params) {
    events.dispatchEvent(Object.assign(new Event('message'), {
      source:window, origin:window.location.origin,
      data:{ type:'mcp-notification', method, params:{ threadId:'a', ...params } }
    }));
  }
  const root = doc.createElement('div');
  root.setAttribute('data-codex-composer-root', '');
  const input = doc.createElement('div');
  input.setAttribute('data-codex-composer', 'true');
  root.append(input);
  const row = doc.createElement('div');
  row.setAttribute('data-app-action-sidebar-thread-row', '');
  row.setAttribute('data-app-action-sidebar-thread-active', 'true');
  row.setAttribute('data-app-action-sidebar-thread-id', 'a');
  const spinner = doc.createElement('span');
  spinner.setAttribute('role', 'status');
  spinner.setAttribute('aria-label', 'Working');
  row.append(spinner);
  doc.body.append(row, root);
  let stats, panelRate;
  const panel = {
    stats: id => id === 'a' ? stats : undefined,
    update(id, speed) { panelRate = speed; },
    close() {}, dispose() {}
  };
  const app = installAppearance(view, '', {}, () => ({ update() {}, dispose() {} }),
    null, null, '', null, {}, null, null, false, {}, () => panel);
  app.attach();
  try {
    t.mock.timers.enable({ apis:['Date','setInterval'], now:Date.now() });
    app.setTurns({ a:{ started:Date.now()-65000 } });
    app.sync();
    const [badge] = root.children;
    const badgeText = () => badge.children.map(node => node.textContent).join('');
    assert.equal(badge.className, 'cpt-turn-timing');
    assert.match(badge.style.cssText, /position:absolute;inset-block-end:calc\(100% \+ 4px\)/);
    assert.equal(root.hasAttribute('data-cpt-timing-anchor'), true);
    assert.match(badgeText(), /1分5秒/);
    const [rate, elapsed] = badge.children;
    assert.equal(badge.tagName, 'DIV');
    assert.equal(elapsed.tagName, 'SPAN');
    assert.equal(rate.tagName, 'BUTTON');
    assert.ok(!rate.hidden && !rate.disabled);
    assert.equal(rate.textContent, '');
    assert.equal(rate.getAttribute('aria-label'), '会话统计');
    const reply = doc.createElement('div');
    reply.setAttribute('data-turn-response', 'answer');
    reply.textContent = '这是一次速度测试';
    doc.body.append(reply);
    // Elapsed clock ticks without frontend token guessing before the first snapshot arrives.
    t.mock.timers.tick(1000);
    assert.equal(badgeText(), ' · 1分6秒');
    assert.equal(rate.hidden, false);
    assert.equal(rate.disabled, false);
    assert.equal(rate.getAttribute('data-pt-level'), null);
    t.mock.timers.tick(1000);
    assert.equal(badgeText(), ' · 1分7秒');
    spinner.remove();
    app.sync();
    assert.equal(app.needsTimingRefresh(), true);
    assert.equal(badge.isConnected, true);
    assert.equal(badgeText(), ' · 总 1分7秒');
    app.setTurns({ a:{ completed:Date.now()-90000, duration:500 } });
    app.sync();
    assert.equal(app.needsTimingRefresh(), true);
    assert.equal(badgeText(), ' · 总 1分7秒');
    app.setTurns({ a:{ completed:Date.now(), duration:66000, first:450, speed:23.46 } });
    app.sync();
    assert.equal(app.needsTimingRefresh(), false);
    assert.equal(badgeText(), '≈23.5 tok/s · 总 1分6秒');
    assert.equal(rate.getAttribute('data-pt-level'), 'low');
    assert.equal(rate.title ?? '', '');
    row.setAttribute('data-app-action-sidebar-thread-id', 'b');
    app.sync();
    assert.equal(badge.isConnected, false);
    assert.equal(root.hasAttribute('data-cpt-timing-anchor'), false);
    t.mock.timers.tick(60000);
    row.setAttribute('data-app-action-sidebar-thread-id', 'a');
    app.sync();
    assert.equal(badge.isConnected, true);
    assert.match(badgeText(), /23\.5 tok\/s/);
    // Next turn holds the last snapshot speed steady alongside the running clock.
    stats = { requests: 1, average: 23.5, recent: [{ speed: 23.46 }] };
    row.append(spinner);
    app.sync();
    assert.equal(badgeText(), '≈23.5 tok/s');
    notify('item/agentMessage/delta', { delta:'开始检查并流式输出' });
    notify('item/plan/delta', { delta:'运行回归测试' });
    reply.textContent += '延迟渲染的旧回复';
    t.mock.timers.tick(1000);
    assert.equal(badgeText(), '≈23.5 tok/s · 1 s');
    // Mid-turn response before a tool call emits tokenUsage and triggers a snapshot refresh.
    const tokenUsage = { total:{ outputTokens:1000 }, last:{ outputTokens:21 } };
    notify('thread/tokenUsage/updated', { tokenUsage });
    assert.equal(badgeText(), '≈23.5 tok/s · 1 s');
    assert.equal(app.needsTimingRefresh(), true);
    // Duplicate tokenUsage does not re-trigger; stale report keeps waiting until requests increments.
    notify('thread/tokenUsage/updated', { tokenUsage });
    app.setTurns({ a:{ started:Date.now()-1000, speed:23.46 } });
    app.sync();
    assert.equal(app.needsTimingRefresh(), true);
    // Once the mid-turn snapshot arrives, speed updates immediately while the clock keeps running.
    t.mock.timers.tick(15000);
    stats = { requests: 2, average: 65.3, recent: [{ speed: 23.46 }, { speed: 62 }] };
    app.setTurns({ a:{ started:Date.now()-16000, speed:62 } });
    app.sync();
    assert.equal(app.needsTimingRefresh(), false);
    assert.equal(badgeText(), '≈62.0 tok/s · 16 s');
    assert.equal(rate.getAttribute('data-pt-level'), 'normal');
    assert.equal(panelRate, 62);
    // Final turn completion replaces running clock with completed turn duration and final snapshot speed.
    spinner.remove();
    stats = { requests: 3, average: 61.2, recent: [{ speed: 23.46 }, { speed: 62 }, { speed: 27 }] };
    app.setTurns({ a:{ completed:Date.now(), duration:16000, speed:27 } });
    app.sync();
    assert.equal(badgeText(), '≈27.0 tok/s · 总 16.00 s');
    assert.equal(rate.getAttribute('data-pt-level'), 'low');
    assert.equal(panelRate, 27);
    // Several short replies can finish between two sidebar probes.
    row.setAttribute('data-app-action-sidebar-thread-id', 'c');
    for (let i = 0; i < 3; i++) {
      row.append(spinner);
      app.sync();
      t.mock.timers.tick(1200);
      spinner.remove();
      app.sync();
      assert.equal(rate.hidden, false);
      assert.equal(rate.disabled, false);
      assert.equal(rate.textContent, '');
      assert.equal(app.needsTimingRefresh(), true);
    }
    app.setTurns({ c:{ completed:Date.now()-1500, duration:1200, speed:8 } });
    app.sync();
    assert.equal(badgeText(), '≈8.0 tok/s · 总 3.60 s');
    assert.equal(app.needsTimingRefresh(), true);
    app.setTurns({ c:{ completed:Date.now(), duration:1190, speed:9 } });
    app.sync();
    assert.equal(badgeText(), '≈9.0 tok/s · 总 1.19 s');
    assert.equal(app.needsTimingRefresh(), false);
    row.setAttribute('data-app-action-sidebar-thread-id', 'b');
    app.sync();
    assert.equal(badge.isConnected, false);
  } finally { app.dispose(); }
});

test('composer timer nudges snapshot refresh on late token usage, refreshes background threads, and clears syncing after expiry', t => {
  const { doc, view } = composerEnv(t);
  t.mock.method(globalThis, 'getComputedStyle', () => ({ borderRadius: '24px', position: 'static' }));
  const events = new EventTarget();
  window.location = { origin:'app://-' };
  window.addEventListener = events.addEventListener.bind(events);
  window.removeEventListener = events.removeEventListener.bind(events);
  function notify(threadId, method, params) {
    events.dispatchEvent(Object.assign(new Event('message'), {
      source:window, origin:window.location.origin,
      data:{ type:'mcp-notification', method, params:{ threadId, ...params } }
    }));
  }
  const root = doc.createElement('div');
  root.setAttribute('data-codex-composer-root', '');
  const input = doc.createElement('div');
  input.setAttribute('data-codex-composer', 'true');
  root.append(input);
  const row = doc.createElement('div');
  row.setAttribute('data-app-action-sidebar-thread-row', '');
  row.setAttribute('data-app-action-sidebar-thread-active', 'true');
  row.setAttribute('data-app-action-sidebar-thread-id', 'short');
  const spinner = doc.createElement('span');
  spinner.setAttribute('role', 'status');
  spinner.setAttribute('aria-label', 'Working');
  doc.body.append(row, root);
  const updates = [];
  let closed = 0;
  const panel = {
    stats: () => undefined,
    update(id, speed, active, syncing) { updates.push({ id, speed, active, syncing }); },
    close() { closed++; }, dispose() {}
  };
  let refreshSignals = 0;
  const app = installAppearance(view, '', {}, () => ({ update() {}, dispose() {} }),
    null, null, '', null, {}, null, null, false, {}, () => panel, () => { refreshSignals++; });
  app.attach();
  try {
    t.mock.timers.enable({ apis:['Date','setInterval','setTimeout'], now:Date.now() });
    // Short reply finishes before tokenUsage arrives.
    row.append(spinner);
    app.sync();
    t.mock.timers.tick(1200);
    spinner.remove();
    app.sync();
    const [badge] = root.children;
    const [rate] = badge.children;
    const badgeText = () => badge.children.map(node => node.textContent).join('');
    assert.equal(refreshSignals, 1);
    assert.equal(rate.hidden, false);
    assert.equal(rate.textContent, '');
    assert.equal(rate.title ?? '', '');
    assert.equal(updates.at(-1).syncing, true);
    // Late tokenUsage nudges a fresh snapshot pull without fabricating a frontend rate.
    t.mock.timers.tick(200);
    notify('short', 'thread/tokenUsage/updated', { tokenUsage:{ total:{ outputTokens:12 }, last:{ outputTokens:12 } } });
    assert.equal(refreshSignals, 2);
    assert.equal(badgeText(), ' · 总 1.20 s');
    // Switching away keeps the finished background thread pending until setTurns satisfies it.
    row.setAttribute('data-app-action-sidebar-thread-id', 'other');
    app.sync();
    assert.equal(app.needsTimingRefresh(), true);
    app.setTurns({ short:{ completed:Date.now(), duration:1200, speed:10.5 } });
    assert.equal(app.needsTimingRefresh(), false);
    // A pending reply that never writes task_complete clears syncing automatically at 30s expiry.
    row.setAttribute('data-app-action-sidebar-thread-id', 'stalled');
    app.setTurns({ stalled:{ completed:Date.now() - 60000, duration:2000, speed:6 } });
    row.append(spinner);
    app.sync();
    t.mock.timers.tick(1000);
    spinner.remove();
    app.sync();
    assert.equal(app.needsTimingRefresh(), true);
    assert.equal(updates.at(-1).syncing, true);
    // Reaching the 30s expiry timer clears syncing without manual interaction.
    t.mock.timers.tick(30000);
    assert.equal(app.needsTimingRefresh(), false);
    assert.equal(updates.at(-1).syncing, false);
    assert.ok(closed >= 1);
  } finally { app.dispose(); }
});

test('composer timer resolves real session id from data-sidebar-archive-thread-id on client-new-thread rows', t => {
  const { doc, view } = composerEnv(t);
  t.mock.method(globalThis, 'getComputedStyle', () => ({ borderRadius: '24px', position: 'static' }));
  const root = doc.createElement('div');
  root.setAttribute('data-codex-composer-root', '');
  const input = doc.createElement('div');
  input.setAttribute('data-codex-composer', 'true');
  root.append(input);
  const row = doc.createElement('div');
  row.setAttribute('data-app-action-sidebar-thread-row', '');
  row.setAttribute('data-app-action-sidebar-thread-active', 'true');
  row.setAttribute('data-app-action-sidebar-thread-id', 'local:client-new-thread:b7947a0d-bcc3-4f20-a947-ff97625cefdb');
  const spinner = doc.createElement('span');
  spinner.setAttribute('role', 'status');
  spinner.setAttribute('aria-label', 'Working');
  doc.body.append(row, root);
  const realId = '01a2b2e9-5685-7182-9bd9-17de305ec758';
  const updates = [];
  const panel = {
    stats: () => undefined,
    update(id, speed, active, syncing) { updates.push({ id, speed, active, syncing }); },
    close() {}, dispose() {}
  };
  let refreshSignals = 0;
  const app = installAppearance(view, '', {}, () => ({ update() {}, dispose() {} }),
    null, null, '', null, {}, null, null, false, {}, () => panel, () => { refreshSignals++; });
  app.attach();
  try {
    t.mock.timers.enable({ apis:['Date','setInterval','setTimeout'], now:Date.now() });
    // New thread starts with provisional client-new-thread id before archive id appears.
    row.append(spinner);
    app.sync();
    t.mock.timers.tick(1500);
    // Archive id appears mid-turn; elapsed timer keeps running and switches to real session id.
    row.setAttribute('data-sidebar-archive-thread-id', realId);
    app.sync();
    const [badge] = root.children;
    const badgeText = () => badge.children.map(node => node.textContent).join('');
    assert.equal(badgeText(), ' · 1 s');
    assert.equal(updates.at(-1).id, realId);
    t.mock.timers.tick(500);
    spinner.remove();
    app.sync();
    assert.equal(refreshSignals, 1);
    assert.equal(app.needsTimingRefresh(), true);
    app.setTurns({ [realId]: { completed: Date.now(), duration: 2000, speed: 2.6 } });
    app.sync();
    assert.equal(badgeText(), '≈2.6 tok/s · 总 2.00 s');
    assert.equal(app.needsTimingRefresh(), false);
    assert.equal(updates.at(-1).syncing, false);

    // Also handle archive id arriving only after the turn finishes.
    const row2 = doc.createElement('div');
    row2.setAttribute('data-app-action-sidebar-thread-row', '');
    row2.setAttribute('data-app-action-sidebar-thread-active', 'true');
    row2.setAttribute('data-app-action-sidebar-thread-id', 'local:client-new-thread:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
    row.setAttribute('data-app-action-sidebar-thread-active', 'false');
    doc.body.append(row2);
    const realId2 = '01a2b2e9-9999-7182-9bd9-17de305ec758';
    row2.append(spinner);
    app.sync();
    t.mock.timers.tick(1000);
    spinner.remove();
    app.sync();
    assert.equal(app.needsTimingRefresh(), true);
    app.setTurns({ [realId2]: { completed: Date.now(), duration: 1000, speed: 4.5 } });
    row2.setAttribute('data-sidebar-archive-thread-id', realId2);
    app.sync();
    assert.equal(badgeText(), '≈4.5 tok/s · 总 1.00 s');
    assert.equal(app.needsTimingRefresh(), false);
    assert.equal(updates.at(-1).syncing, false);
  } finally { app.dispose(); }
});

test('composer timer clears syncing immediately on turn_aborted and accepts completions newer than previous turn', t => {
  const { doc, view } = composerEnv(t);
  t.mock.method(globalThis, 'getComputedStyle', () => ({ borderRadius: '24px', position: 'static' }));
  const root = doc.createElement('div');
  root.setAttribute('data-codex-composer-root', '');
  const input = doc.createElement('div');
  input.setAttribute('data-codex-composer', 'true');
  root.append(input);
  const row = doc.createElement('div');
  row.setAttribute('data-app-action-sidebar-thread-row', '');
  row.setAttribute('data-app-action-sidebar-thread-active', 'true');
  row.setAttribute('data-app-action-sidebar-thread-id', 'local:01a2b2e9-1111-7182-9bd9-17de305ec758');
  const id = '01a2b2e9-1111-7182-9bd9-17de305ec758';
  const spinner = doc.createElement('span');
  spinner.setAttribute('role', 'status');
  spinner.setAttribute('aria-label', 'Working');
  doc.body.append(row, root);
  const updates = [];
  let threadStats = {
    requests: 1,
    tokens: 500,
    recent: [{ speed: 12 }],
    lastTurn: { duration: 2000, first: 400 }
  };
  const panel = {
    stats: () => threadStats,
    update(threadId, speed, active, syncing) { updates.push({ id: threadId, speed, active, syncing }); },
    close() {}, dispose() {}
  };
  const app = installAppearance(view, '', {}, () => ({ update() {}, dispose() {} }),
    null, null, '', null, {}, null, null, false, {}, () => panel, () => {});
  app.attach();
  try {
    t.mock.timers.enable({ apis:['Date','setInterval','setTimeout'], now:Date.now() });
    const prevCompleted = Date.now() - 10000;
    app.setTurns({ [id]: { completed: prevCompleted, duration: 2000, speed: 12 } });
    app.sync();

    // Aborted turn clears syncing immediately once turn_aborted arrives instead of waiting 30s.
    row.append(spinner);
    app.sync();
    t.mock.timers.tick(800);
    spinner.remove();
    app.sync();
    assert.equal(app.needsTimingRefresh(), true);
    assert.equal(updates.at(-1).syncing, true);
    app.setTurns({ [id]: { aborted: Date.now() } });
    app.sync();
    assert.equal(app.needsTimingRefresh(), false);
    assert.equal(updates.at(-1).syncing, false);
    const [badge] = root.children;
    const badgeText = () => badge.children.map(node => node.textContent).join('');
    assert.equal(badgeText(), '≈12.0 tok/s · 总 2.00 s');

    // Follow-up turn whose completed timestamp is slightly before DOM observed still clears syncing
    // as long as it is strictly newer than the previous completed turn.
    app.setTurns({ [id]: { completed: prevCompleted, duration: 2000, speed: 12 } });
    app.sync();
    const completedSlightlyEarly = Date.now() - 50;
    row.append(spinner);
    app.sync();
    spinner.remove();
    app.sync();
    assert.equal(app.needsTimingRefresh(), true);
    app.setTurns({ [id]: { completed: completedSlightlyEarly, duration: 1500, speed: 18 } });
    app.sync();
    assert.equal(app.needsTimingRefresh(), false);
    assert.equal(updates.at(-1).syncing, false);
    assert.equal(badgeText(), '≈18.0 tok/s · 总 1.50 s');
  } finally { app.dispose(); }
});

test('composer timer shows current turn elapsed while working and full thread total duration when idle', t => {
  const { doc, view } = composerEnv(t);
  t.mock.method(globalThis, 'getComputedStyle', () => ({ borderRadius: '24px', position: 'static' }));
  const root = doc.createElement('div');
  root.setAttribute('data-codex-composer-root', '');
  const input = doc.createElement('div');
  input.setAttribute('data-codex-composer', 'true');
  root.append(input);
  const row = doc.createElement('div');
  row.setAttribute('data-app-action-sidebar-thread-row', '');
  row.setAttribute('data-app-action-sidebar-thread-active', 'true');
  const id = '01a2b302-802b-74e2-adca-47545372f33d';
  row.setAttribute('data-app-action-sidebar-thread-id', 'local:' + id);
  const spinner = doc.createElement('span');
  spinner.setAttribute('role', 'status');
  spinner.setAttribute('aria-label', 'Working');
  doc.body.append(row, root);
  let threadStats = {
    turns: 2,
    active: false,
    totalMs: 5188,
    modelMs: 5125,
    toolMs: null,
    requests: 2,
    recent: [{ speed: 3.8 }, { speed: 6.9 }],
    lastTurn: { duration: 1743, first: 1723 }
  };
  const panel = {
    stats: threadId => threadId === id ? threadStats : undefined,
    update() {}, close() {}, dispose() {}
  };
  const app = installAppearance(view, '', {}, () => ({ update() {}, dispose() {} }),
    null, null, '', null, {}, null, null, false, {}, () => panel, () => {});
  app.attach();
  try {
    t.mock.timers.enable({ apis:['Date','setInterval','setTimeout'], now:Date.now() });
    const turn2Completed = Date.now() - 10000;
    app.setTurns({ [id]: { completed: turn2Completed, duration: 1743, speed: 6.9 } });
    app.sync();
    const [badge] = root.children;
    const badgeText = () => badge.children.map(node => node.textContent).join('');
    // Idle multi-turn thread displays total thread duration across all completed turns.
    assert.equal(badgeText(), '≈6.9 tok/s · 总 5.19 s');

    // Turn 3 starts: running timer shows only the current turn elapsed seconds.
    row.append(spinner);
    app.sync();
    t.mock.timers.tick(3000);
    assert.equal(badgeText(), '≈6.9 tok/s · 3 s');
    t.mock.timers.tick(3400);
    assert.equal(badgeText(), '≈6.9 tok/s · 6 s');

    // Turn 3 finishes before report scan arrives: pending fallback adds Turn 3 elapsed to prior total.
    spinner.remove();
    app.sync();
    assert.equal(app.needsTimingRefresh(), true);
    assert.equal(badgeText(), '≈6.9 tok/s · 总 11.59 s');

    // Report scan lands with exact cumulative totalMs across all 3 turns.
    threadStats = {
      turns: 3,
      active: false,
      totalMs: 11579,
      modelMs: 11013,
      toolMs: 483,
      requests: 4,
      recent: [{ speed: 3.8 }, { speed: 6.9 }, { speed: 30.1 }, { speed: 52.7 }],
      lastTurn: { duration: 6391, first: 1274 }
    };
    app.setTurns({ [id]: { completed: Date.now(), duration: 6391, first: 1274, speed: 52.7 } });
    app.sync();
    assert.equal(app.needsTimingRefresh(), false);
    assert.equal(badgeText(), '≈52.7 tok/s · 总 11.58 s');

    // Turn 4 starts and gets aborted: falls back to full thread totalMs rather than only lastTurn.
    row.append(spinner);
    app.sync();
    t.mock.timers.tick(1500);
    assert.equal(badgeText(), '≈52.7 tok/s · 1 s');
    spinner.remove();
    app.sync();
    app.setTurns({ [id]: { aborted: Date.now() } });
    app.sync();
    assert.equal(badgeText(), '≈52.7 tok/s · 总 11.58 s');
  } finally { app.dispose(); }
});

test('composer timer formats multi-minute and multi-hour durations consistently with locale', async t => {
  const { MESSAGES, installI18n } = await import('../desktop/i18n.mjs');
  const { doc, view } = composerEnv(t);
  t.mock.method(globalThis, 'getComputedStyle', () => ({ borderRadius: '24px', position: 'static' }));
  const root = doc.createElement('div');
  root.setAttribute('data-codex-composer-root', '');
  const input = doc.createElement('div');
  input.setAttribute('data-codex-composer', '');
  root.append(input);
  const row = doc.createElement('div');
  row.setAttribute('data-app-action-sidebar-thread-row', '');
  row.setAttribute('data-app-action-sidebar-thread-active', 'true');
  const id = '11111111-2222-3333-4444-555555555555';
  row.setAttribute('data-app-action-sidebar-thread-id', id);
  const spinner = doc.createElement('span');
  spinner.setAttribute('role', 'status');
  spinner.setAttribute('aria-label', 'Working');
  doc.body.append(row, root);
  let threadStats = {
    turns: 12,
    active: false,
    totalMs: 2802800,
    modelMs: 2500000,
    toolMs: 310000,
    requests: 40,
    recent: [{ speed: 34.5 }],
    lastTurn: { duration: 15000, first: 5610 }
  };
  const panel = {
    stats: threadId => threadId === id ? threadStats : undefined,
    update() {}, close() {}, dispose() {}
  };
  const i18n = installI18n(MESSAGES, 'en-US');
  const app = installAppearance(view, '', {}, () => ({ update() {}, dispose() {} }),
    null, null, '', i18n, {}, null, null, false, {}, () => panel, () => {});
  app.attach();
  try {
    t.mock.timers.enable({ apis:['Date','setInterval','setTimeout'], now:Date.now() });
    app.setTurns({ [id]: { completed: Date.now() - 1000, duration: 15000, speed: 34.5 } });
    app.sync();
    const [badge] = root.children;
    const badgeText = () => badge.children.map(node => node.textContent).join('');
    assert.equal(badgeText(), '≈34.5 tok/s · Total 46m 42s');

    threadStats = { ...threadStats, totalMs: 3665000 };
    app.sync();
    assert.equal(badgeText(), '≈34.5 tok/s · Total 1h 1m 5s');

    i18n.setPreference('zh-CN');
    app.repaint();
    assert.equal(badgeText(), '≈34.5 tok/s · 总 1小时1分5秒');

    row.append(spinner);
    app.setTurns({ [id]: { started: Date.now() - 125000, speed: 34.5 } });
    app.sync();
    assert.equal(badgeText(), '≈34.5 tok/s · 2分5秒');

    i18n.setPreference('en');
    app.repaint();
    assert.equal(badgeText(), '≈34.5 tok/s · 2m 5s');
  } finally {
    app.dispose();
    i18n.dispose();
  }
});
