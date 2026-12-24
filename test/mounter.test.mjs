import assert from 'node:assert/strict';
import test from 'node:test';
import { createSidebarMounter, probeSidebar } from '../desktop/mount-sidebar.mjs';
import { installSidebar, mountEntry } from '../desktop/renderer.mjs';

test('createSidebarMounter probes lightly within cache TTL and reinjects on reload or refresh', async () => {
  let clock = Date.parse('2026-12-02T00:00:00Z');
  let pageState = null;
  const calls = [];

  const mountOnce = await createSidebarMounter({
    home: '/tmp/home-a',
    'preview-home': '/tmp/home-b',
    localHomes: async () => ['/tmp/home-a', '/tmp/home-b'],
    now: () => new Date(clock),
    buildReport: async ({ now }) => ({ generatedAt: now.toISOString() }),
    runOnPages: async (_port, fn, arg, helpers) => {
      calls.push(fn.name);
      if (fn === probeSidebar) {
        if (!pageState || pageState.instance !== arg.instance) {
          return [{ mounted: false, visible: false, upToDate: false }];
        }
        const upToDate = pageState.generatedAt === arg.generatedAt
          && pageState.currentGeneratedAt === arg.currentGeneratedAt;
        return [{ mounted: true, visible: true, upToDate }];
      }
      assert.equal(fn, installSidebar);
      assert.equal(helpers.at(-1), mountEntry);
      pageState = {
        instance: arg.instance,
        generatedAt: arg.report.generatedAt,
        currentGeneratedAt: (arg.currentReport ?? arg.report).generatedAt
      };
      return [{ mounted: true, visible: true }];
    }
  });

  // First mount pushes full installSidebar payload.
  const first = await mountOnce('9222');
  assert.deepEqual(first, [{ mounted: true, visible: true }]);
  assert.deepEqual(calls, ['installSidebar']);

  // Second poll 5s later uses lightweight probe only (no full installSidebar).
  clock += 5000;
  const second = await mountOnce('9222');
  assert.deepEqual(second, [{ mounted: true, visible: true, upToDate: true }]);
  assert.deepEqual(calls, ['installSidebar', 'probeSidebar']);

  // Page reload clears pageState -> probe sees upToDate:false -> reinjects installSidebar.
  pageState = null;
  clock += 5000;
  const afterReload = await mountOnce('9222');
  assert.deepEqual(afterReload, [{ mounted: true, visible: true }]);
  assert.deepEqual(calls, ['installSidebar', 'probeSidebar', 'probeSidebar', 'installSidebar']);

  // After 30s TTL expires -> new generatedAt -> pushes updated report directly.
  clock += 31000;
  const refreshed = await mountOnce('9222');
  assert.deepEqual(refreshed, [{ mounted: true, visible: true }]);
  assert.deepEqual(calls, ['installSidebar', 'probeSidebar', 'probeSidebar', 'installSidebar', 'installSidebar']);
});

test('createSidebarMounter scans once and omits duplicate currentReport when homes match', async () => {
  let buildCount = 0;
  let capturedPayload;

  const mountOnce = await createSidebarMounter({
    home: '/tmp/codex-single',
    localHomes: async () => ['/tmp/codex-single', '/tmp/codex-single/'],
    now: () => new Date('2026-12-02T01:00:00Z'),
    buildReport: async ({ now }) => {
      buildCount++;
      return { generatedAt: now.toISOString(), tag: buildCount };
    },
    runOnPages: async (_port, _fn, arg) => {
      capturedPayload = arg;
      return [{ mounted: true, visible: true }];
    }
  });

  await mountOnce('9222');
  assert.equal(buildCount, 1);
  assert.equal(capturedPayload.report.tag, 1);
  assert.equal('currentReport' in capturedPayload, false);
  assert.equal(typeof capturedPayload.build?.version, 'string');
  assert.match(capturedPayload.build?.commit ?? '', /^[a-f0-9]{4,40}(?:-dirty)?$/i);
});


test('managed windows receive update status and forward panel actions even when reports are cached', async () => {
  const actions = [];
  const status = { version: '0.1.0', target: '0.2.0' };
  const mount = await createSidebarMounter({
    home: '/tmp/sample', localHomes: async home => [home],
    buildReport: async ({ now }) => ({ generatedAt: now.toISOString() }),
    updates: { snapshot: () => status, action: (...args) => actions.push(args) },
    runOnPages: async (_port, fn, arg) => {
      assert.deepEqual(arg.updates, status);
      if (fn === installSidebar) return [{ visible: true }, { visible: true }];
      return [{ visible: true, upToDate: true }, { visible: true, upToDate: true,
        action: { command: 'download', target: status.target } }];
    }
  });
  await mount();
  await mount();
  assert.deepEqual(actions, [['download', '0.2.0']]);
});

test('sidebar entry follows More across rerenders and falls back to the last destination', () => {
  const mount = new Function('return (' + mountEntry.toString() + ')')();
  const placements = [];
  function item(textContent, destination = false) {
    return {
      className: 'native-row', closest: () => null, getAttribute: () => null,
      hasAttribute: key => destination && key === 'data-sidebar-destination',
      querySelector: () => ({ textContent }),
      after(button) { this.nextElementSibling = button; placements.push(textContent); }
    };
  }
  const entry = {
    toggleAttribute() {}, removeAttribute() {},
    replaceChildren(child) { this.firstElementChild = child; }
  };
  const row = { replaceChildren(...children) { this.children = children; } };
  const menuRow = {
    prepend(button) { button.parentElement = this; },
    remove() { this.removed = true; }
  };
  const entryIcon = {}, label = {};
  const plugins = item('Plugins', true);
  let items = [plugins, item('More')];
  const sidebar = { querySelectorAll: () => items };
  const sync = () => mount({ sidebar, entry, row, label, entryIcon, menuRow, hideTip() {} });
  sync();
  sync();
  assert.deepEqual(row.children, [entryIcon, label]);
  assert.equal(entry.className, 'native-row');
  assert.equal(items[1].nextElementSibling, menuRow);
  assert.equal(entry.parentElement, menuRow);
  items = [plugins, item('更多'), entry];
  sync();
  items = [plugins, entry];
  sync();
  assert.deepEqual(placements, ['More', '更多', 'Plugins']);
  const anchor = { ...item('Sites'), matches: () => true };
  mount({ rail: { querySelector: () => anchor }, entry, row, label, entryIcon, menuRow, hideTip() {} });
  assert.equal(menuRow.removed, true);
  assert.equal(anchor.nextElementSibling, entry);
  assert.equal(entry.firstElementChild, entryIcon);
});

test('turn completion refreshes the report on the next probe and resumes normal caching', async () => {
  let clock = Date.parse('2026-12-02T00:00:00Z');
  let refreshTiming = false;
  const sent = [];
  const mount = await createSidebarMounter({
    home: '/tmp/codex-single',
    localHomes: async home => [home],
    readCodexLocale: async () => 'en',
    now: () => new Date(clock),
    buildReport: async ({ now }) => ({ generatedAt: now.toISOString() }),
    runOnPages: async (_port, fn, payload) => {
      if (fn === probeSidebar) return [{ upToDate:true, refreshTiming }];
      sent.push(payload.report.generatedAt);
      refreshTiming = false;
      return [{ mounted:true }];
    }
  });
  await mount();
  clock += 5000;
  refreshTiming = true;
  await mount();
  clock += 5000;
  await mount();
  assert.deepEqual(sent, ['2026-12-02T00:00:00.000Z', '2026-12-02T00:00:05.000Z']);
});
