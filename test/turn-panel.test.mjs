import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { installTurnPanel } from '../desktop/turn-panel.mjs';
import { MESSAGES, installI18n } from '../desktop/i18n.mjs';

function createPanelEnv(anchorRect, viewport = { innerWidth: 1000, innerHeight: 700 }) {
  function makeStyle() {
    const props = new Map();
    return {
      cssText: '',
      setProperty(name, value) { props.set(name, value); },
      getPropertyValue(name) { return props.get(name) ?? ''; }
    };
  }
  function makeNode(tag) {
    const attrs = new Map();
    const children = [];
    const node = {
      tagName: tag.toUpperCase(),
      style: makeStyle(),
      dataset: {},
      children,
      isConnected: false,
      textContent: '',
      _html: '',
      set innerHTML(value) { this._html = value; },
      get innerHTML() { return this._html; },
      setAttribute(name, value) { attrs.set(name, String(value)); },
      getAttribute(name) { return attrs.get(name) ?? null; },
      append(...items) {
        for (const item of items) {
          children.push(item);
          if (item && typeof item === 'object') item.isConnected = true;
        }
      },
      replaceChildren() { children.length = 0; this._html = ''; },
      remove() { this.isConnected = false; }
    };
    return node;
  }

  let shadowHtml = '';
  let panelNode;
  const openSnapshots = [];
  const doc = Object.assign(new EventTarget(), {
    body: makeNode('body'),
    createElement(tag) {
      const node = makeNode(tag);
      if (tag === 'div' && !panelNode) {
        panelNode = node;
        let open = false;
        const header = makeNode('header');
        const summary = makeNode('div');
        const trend = makeNode('div');
        const last = makeNode('div');
        const article = makeNode('article');
        const guide = makeNode('path');
        const cacheDot = makeNode('g');
        const speedDot = makeNode('g');
        const figTitle = makeNode('b');
        const figSub = makeNode('span');
        const rateLabel = makeNode('b');
        const cacheLabel = makeNode('b');
        const outSpan = makeNode('span');
        const ttftSpan = makeNode('span');
        const modeSpan = makeNode('span');
        const svg = Object.assign(makeNode('svg'), {
          getBoundingClientRect: () => ({ left: 0, width: 256 }),
          querySelectorAll: selector => selector === 'g' ? [cacheDot, speedDot] : []
        });
        trend.querySelectorAll = selector => {
          if (selector === 'footer b') return [rateLabel, cacheLabel];
          if (selector === 'aside span') return [outSpan, ttftSpan, modeSpan];
          return [];
        };
        const shadowMap = {
          header,
          '#summary': summary,
          '#trend': trend,
          '#last': last,
          article,
          svg,
          '#guide': guide,
          'figcaption b': figTitle,
          'figcaption span': figSub
        };
        node.offsetWidth = 314;
        node.offsetHeight = 260;
        node.attachShadow = () => ({
          set innerHTML(value) { shadowHtml = value; },
          get innerHTML() { return shadowHtml; },
          querySelector: selector => shadowMap[selector] ?? null
        });
        node.matches = selector => selector === ':popover-open' && open;
        node.showPopover = () => {
          openSnapshots.push({
            side: node.dataset.side,
            ox: node.style.getPropertyValue('--ox'),
            maxHeight: article.style.maxHeight,
            summaryHtml: summary.innerHTML
          });
          open = true;
          node.ontoggle?.();
        };
        node.hidePopover = () => {
          open = false;
          node.ontoggle?.();
        };
        node._parts = { article, guide, cacheDot, speedDot, svg, trend, last };
      }
      return node;
    }
  });

  const button = Object.assign(makeNode('button'), {
    parentNode: makeNode('div'),
    getBoundingClientRect: () => anchorRect
  });
  const win = Object.assign(new EventTarget(), viewport);
  const install = runInNewContext('(' + installTurnPanel + ')', {
    document: doc,
    window: win,
    innerWidth: viewport.innerWidth,
    innerHeight: viewport.innerHeight,
    ResizeObserver: class { observe() {} disconnect() {} },
    Intl
  });
  const i18n = { locale: 'zh-CN', intlLocale: 'zh-CN', t: key => key };
  const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact' });
  return { install, button, getPanel: () => panelNode, getShadowHtml: () => shadowHtml, openSnapshots, i18n, compact };
}

test('serialized turn panel prepares direction and origin before opening and defines enter/exit popover transitions', () => {
  const anchor = { left: 820, right: 940, top: 620, bottom: 642 };
  const env = createPanelEnv(anchor);
  const stats = {
    turns: 2,
    requests: 3,
    tokens: 1200,
    average: 48.2,
    peak: 64.5,
    cache: 0.5,
    modelMs: 2400,
    toolMs: 800,
    lastTurn: { first: 320 },
    recent: [
      { number: 1, time: 1700000000000, speed: 30, cache: 0.4, output: 300, duration: 10000, first: 400, streamed: true },
      { number: 2, time: 1700000010000, speed: 60, cache: 0.6, output: 600, duration: 10000, first: 300, streamed: false }
    ]
  };
  const api = env.install(env.button, env.i18n, () => stats, env.compact);
  const panel = env.getPanel();
  const css = env.getShadowHtml();

  assert.match(css, /transition:display \.14s allow-discrete,overlay \.14s allow-discrete/);
  assert.match(css, /@starting-style/);
  assert.match(css, /:host\(\[data-side="bottom"\]\)/);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)/);

  api.update('thread-1', 60, false, false);
  env.button.onclick({ stopPropagation() {} });

  // Direction, origin and content must be ready before showPopover() so @starting-style animates from the right edge.
  assert.equal(env.openSnapshots.length, 1);
  assert.equal(env.openSnapshots[0].side, 'top');
  assert.equal(env.openSnapshots[0].ox, '254px');
  assert.ok(env.openSnapshots[0].summaryHtml.length > 0);
  assert.equal(api.isOpen(), true);
  assert.equal(env.button.getAttribute('aria-expanded'), 'true');
  assert.equal(panel.style.left, '626px');
  assert.equal(panel.style.top, '352px');

  // Inspecting the chart moves markers via CSS transforms and fades the guide in/out smoothly.
  const { guide, speedDot, cacheDot, svg } = panel._parts;
  assert.equal(guide.style.opacity, '0');
  assert.match(speedDot.style.transform, /^translate\(/);
  assert.match(cacheDot.style.transform, /^translate\(/);
  svg.onkeydown({ key: 'ArrowLeft', preventDefault() {} });
  assert.equal(guide.style.opacity, '.45');
  assert.equal(guide.style.transform, 'translate(7px,0)');
  svg.onpointerleave();
  assert.equal(guide.style.opacity, '0');

  // Clicking again closes the popover cleanly.
  env.button.onclick({ stopPropagation() {} });
  assert.equal(api.isOpen(), false);
  assert.equal(env.button.getAttribute('aria-expanded'), 'false');

  // When the trigger sits near the top edge, the panel flips downward before opening.
  anchor.top = 36;
  anchor.bottom = 58;
  env.button.onclick({ stopPropagation() {} });
  assert.equal(env.openSnapshots[1].side, 'bottom');
  assert.equal(panel.dataset.side, 'bottom');
  assert.equal(panel.style.top, '66px');

  api.dispose();
});

test('turn panel formats sub-minute, minute, hour, and day durations consistently with i18n.formatDuration', () => {
  const anchor = { left: 820, right: 940, top: 620, bottom: 642 };
  const env = createPanelEnv(anchor);
  const store = new Map();
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: k => store.has(k) ? store.get(k) : null,
      setItem: (k, v) => store.set(k, String(v))
    }
  });
  let i18n;
  try {
    i18n = installI18n(MESSAGES, 'en-US');
    let stats = {
      turns: 2,
      requests: 3,
      tokens: 1200,
      average: 48.2,
      peak: 64.5,
      cache: 0.5,
      modelMs: 2500000,
      toolMs: 310000,
      lastTurn: { first: 5610 },
      recent: []
    };
    const api = env.install(env.button, i18n, () => stats, env.compact);
    const { last } = env.getPanel()._parts;

    api.update('thread-1', 34.5, false, false);
    env.button.onclick({ stopPropagation() {} });
    assert.match(last.innerHTML, /<b>41m 40s<\/b>/);
    assert.match(last.innerHTML, /<b>5m 10s<\/b>/);
    assert.match(last.innerHTML, /<b>5\.61 s<\/b>/);

    stats = { ...stats, modelMs: 3665000, toolMs: 2400, lastTurn: { first: 75000 } };
    api.update('thread-1', 34.5, false, false);
    assert.match(last.innerHTML, /<b>1h 1m 5s<\/b>/);
    assert.match(last.innerHTML, /<b>2\.40 s<\/b>/);
    assert.match(last.innerHTML, /<b>1m 15s<\/b>/);

    i18n.setPreference('zh-CN');
    api.update('thread-1', 34.5, false, false);
    assert.match(last.innerHTML, /<b>1小时1分5秒<\/b>/);
    assert.match(last.innerHTML, /<b>2\.40 s<\/b>/);
    assert.match(last.innerHTML, /<b>1分15秒<\/b>/);

    api.dispose();
  } finally {
    i18n?.dispose();
    if (prevStorage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, 'localStorage', prevStorage);
  }
});
