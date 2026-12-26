import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { scan } from '../desktop/history.mjs';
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

test('event-driven timing refresh updates reports immediately via the page listener and survives scan errors', async () => {
  let clock = Date.parse('2026-12-02T00:00:00Z');
  let failBuild = false;
  let pageState = null;
  let respond;
  const calls = [];
  const mount = await createSidebarMounter({
    watch: true,
    home: '/tmp/codex-single',
    localHomes: async home => [home],
    readCodexLocale: async () => 'zh-CN',
    now: () => new Date(clock),
    createListener: (_exchange, handler) => {
      respond = handler;
      const fn = () => {};
      fn.close = () => {};
      return fn;
    },
    buildReport: async ({ now }) => {
      if (failBuild) throw Error('disk busy');
      return { generatedAt: now.toISOString(), latestTurns: { a: { completed: +now, speed: 12 } } };
    },
    runOnPages: async (_port, fn, arg) => {
      calls.push(fn.name);
      if (fn === probeSidebar) {
        const upToDate = pageState?.generatedAt === arg.generatedAt
          && pageState?.currentGeneratedAt === arg.currentGeneratedAt;
        return [{ mounted: true, visible: true, upToDate }];
      }
      pageState = { generatedAt: arg.report.generatedAt, currentGeneratedAt: arg.report.generatedAt };
      return [{ mounted: true, visible: true }];
    }
  });

  await mount('9222');
  assert.deepEqual(calls, ['installSidebar']);

  // Turn completes 200ms later: listener pushes fresh report immediately without waiting for 5s poll.
  clock += 200;
  const reply = await respond({ timingRefresh: true });
  assert.equal(reply.timingRefresh, true);
  assert.equal(reply.report.generatedAt, '2026-12-02T00:00:00.200Z');
  assert.equal('currentReport' in reply, false);
  // Simulate renderer applying reply.report via api.update().
  pageState = { generatedAt: reply.report.generatedAt, currentGeneratedAt: reply.report.generatedAt };

  // Next 5s poll only needs lightweight probeSidebar because lastMountedKey and pageState both match.
  clock += 5000;
  await mount('9222');
  assert.deepEqual(calls, ['installSidebar', 'probeSidebar']);

  // Transient scan error returns an error payload instead of throwing and closing the listener socket.
  failBuild = true;
  const failed = await respond({ timingRefresh: true });
  assert.deepEqual(failed, { timingRefresh: true, error: true });
  mount.close();
});

test('watch mode mounts immediately while initial scan is slow and pushes the real report once ready', async () => {
  let clock = Date.parse('2026-12-26T14:50:00Z');
  let resolveBuild;
  let buildCount = 0;
  let pageState = null;
  const calls = [];

  const mount = await createSidebarMounter({
    watch: true,
    reportGraceMs: 5,
    home: '/tmp/codex-slow',
    localHomes: async home => [home],
    readCodexLocale: async () => 'zh-CN',
    now: () => new Date(clock),
    createListener: () => {
      const fn = () => {};
      fn.close = () => {};
      return fn;
    },
    buildReport: ({ now }) => {
      buildCount++;
      const generatedAt = now.toISOString();
      return new Promise(resolve => {
        resolveBuild = () => resolve({ generatedAt, tag: buildCount });
      });
    },
    runOnPages: async (_port, fn, arg) => {
      calls.push({ fn: fn.name, pendingReport: Boolean(arg.pendingReport), tag: arg.report?.tag });
      if (fn === probeSidebar) {
        const upToDate = Boolean(arg.pendingReport) || (
          !pageState?.pendingReport
          && pageState?.generatedAt === arg.generatedAt
          && pageState?.currentGeneratedAt === arg.currentGeneratedAt
        );
        return [{ mounted: Boolean(pageState), visible: Boolean(pageState), upToDate }];
      }
      assert.equal(fn, installSidebar);
      if (arg.pendingReport) {
        assert.ok(arg.report.periods?.today?.cells?.length > 0);
        assert.ok(arg.report.periods?.rolling?.cells?.length > 0);
        assert.deepEqual(arg.report.requests, []);
        assert.deepEqual(arg.report.turnStats, {});
      }
      pageState = {
        instance: arg.instance,
        pendingReport: Boolean(arg.pendingReport),
        generatedAt: arg.report.generatedAt,
        currentGeneratedAt: (arg.currentReport ?? arg.report).generatedAt
      };
      return [{ mounted: true, visible: true }];
    }
  });

  mount.warmup();
  const ready = mount.waitReady();
  assert.ok(ready);

  // Initial mount must not block on the slow scan.
  const first = await mount('9222');
  assert.deepEqual(first, [{ mounted: true, visible: true }]);
  assert.equal(buildCount, 1);
  assert.deepEqual(calls, [{ fn: 'installSidebar', pendingReport: true, tag: undefined }]);

  // Poll while still scanning uses lightweight probe only without re-injecting.
  clock += 5000;
  const second = await mount('9222');
  assert.deepEqual(second, [{ mounted: true, visible: true, upToDate: true }]);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].fn, 'probeSidebar');

  // Even if the slow cold scan finishes after > 30s, waitReady resolves and pushes the report without re-scanning.
  clock += 55000;
  resolveBuild();
  await ready;
  assert.equal(mount.waitReady(), null);

  const third = await mount('9222');
  assert.deepEqual(third, [{ mounted: true, visible: true }]);
  assert.equal(buildCount, 1);
  assert.deepEqual(calls.at(-1), { fn: 'installSidebar', pendingReport: false, tag: 1 });

  // Next poll sees the real report is up to date and uses lightweight probe.
  clock += 5000;
  const fourth = await mount('9222');
  assert.deepEqual(fourth, [{ mounted: true, visible: true, upToDate: true }]);
  assert.equal(calls.at(-1).fn, 'probeSidebar');
  mount.close();
});

test('probeSidebar treats pending page state as stale once the real report is ready', () => {
  const key = Symbol.for('codex-powertools.sidebar');
  const prevWindow = globalThis.window;
  globalThis.window = {
    [key]: {
      instance: 'inst-1',
      pendingReport: true,
      generatedAt: '2026-12-26T00:00:00.000Z',
      currentGeneratedAt: '2026-12-26T00:00:00.000Z',
      visible: () => true
    }
  };
  try {
    const whilePending = probeSidebar({
      instance: 'inst-1',
      pendingReport: true,
      generatedAt: '2026-12-26T00:00:00.000Z',
      currentGeneratedAt: '2026-12-26T00:00:00.000Z'
    });
    assert.equal(whilePending.upToDate, true);

    const onceReady = probeSidebar({
      instance: 'inst-1',
      generatedAt: '2026-12-26T00:00:00.000Z',
      currentGeneratedAt: '2026-12-26T00:00:00.000Z'
    });
    assert.equal(onceReady.upToDate, false);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('closing mounter aborts in-flight scan signal without polluting file cache', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-abort-scan-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const sessions = path.join(home, 'sessions');
  await mkdir(sessions, { recursive: true });
  const id = '11111111-1111-4111-8111-111111111111';
  await writeFile(path.join(sessions, `rollout-2026-12-26-${id}.jsonl`), JSON.stringify({
    timestamp: '2026-12-26T00:00:00Z',
    type: 'session_meta',
    payload: { id, cwd: '/tmp/demo' }
  }) + '\n');

  const controller = new AbortController();
  controller.abort();
  const cache = new Map();
  await assert.rejects(scan({ home, cache, signal: controller.signal }));
  assert.equal(cache.size, 0);

  let seenSignal;
  const mount = await createSidebarMounter({
    watch: true,
    reportGraceMs: 0,
    home,
    localHomes: async dir => [dir],
    readCodexLocale: async () => 'zh-CN',
    createListener: () => {
      const fn = () => {};
      fn.close = () => {};
      return fn;
    },
    buildReport: ({ signal }) => {
      seenSignal = signal;
      return new Promise(() => {});
    },
    runOnPages: async () => [{ mounted: true, visible: true }]
  });
  mount.warmup();
  const ready = mount.waitReady();
  await mount('9222');
  assert.equal(seenSignal?.aborted, false);
  mount.close();
  assert.equal(seenSignal?.aborted, true);
  await ready;
});

test('forced timing refresh queues a fresh follow-up scan when another scan is already in flight', async () => {
  let clock = Date.parse('2026-12-26T15:00:00Z');
  let respond;
  let buildCount = 0;
  let releaseFirst;
  const mount = await createSidebarMounter({
    watch: true,
    reportGraceMs: 0,
    home: '/tmp/codex-inflight',
    localHomes: async home => [home],
    readCodexLocale: async () => 'zh-CN',
    now: () => new Date(clock),
    createListener: (_exchange, handler) => {
      respond = handler;
      const fn = () => {};
      fn.close = () => {};
      return fn;
    },
    buildReport: async ({ now }) => {
      buildCount++;
      if (buildCount === 1) await new Promise(resolve => { releaseFirst = resolve; });
      return { generatedAt: now.toISOString(), latestTurns: { a: { completed: +now, speed: 15 } } };
    },
    runOnPages: async () => [{ mounted: true, visible: true }]
  });

  await mount('9222');
  assert.equal(buildCount, 1);

  clock += 200;
  const pendingReply = respond({ timingRefresh: true });
  releaseFirst();
  const reply = await pendingReply;

  assert.equal(buildCount, 2);
  assert.equal(reply.timingRefresh, true);
  assert.equal(reply.report.generatedAt, '2026-12-26T15:00:00.200Z');
  mount.close();
});
