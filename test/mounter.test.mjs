import assert from 'node:assert/strict';
import test from 'node:test';
import { createSidebarMounter, probeSidebar } from '../desktop/mount-sidebar.mjs';
import { installSidebar } from '../desktop/renderer.mjs';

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
    runOnPages: async (_port, fn, arg) => {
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
});

