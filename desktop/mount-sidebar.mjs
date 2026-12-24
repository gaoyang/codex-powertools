import { installQuotaRing } from './quota-ring.mjs';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { defaultHome } from './history.mjs';
import { buildReport } from './report.mjs';
import { readBuildInfo } from './release-format.mjs';
import { antigravityReference, hasAntigravityClient, readAntigravity } from './antigravity.mjs';
import { createAntigravityBridge } from './antigravity-cdp.mjs';
import { installAgyMentions } from './agy-mentions.mjs';
import { createPageListener, runOnCodexPages } from './cdp.mjs';
import { installSidebar, installUpdateControls, installUpdateToast, mountEntry } from './renderer.mjs';
import { installRecords } from './requests-quota.mjs';
import { customPeriod, presetDateRange } from './custom-period.mjs';
import { installTurnPanel } from './turn-panel.mjs';
import { installAppearance } from './appearance.mjs';
import { MESSAGES, installI18n, readCodexLocale, readCodexLanguageSetting } from './i18n.mjs';
import { createCycleRunner } from './quota-cycle.mjs';
import { installLiveQuota } from './live-quota.mjs';
import { mountComposerBeam } from './composer-beam.mjs';
import { mountComposerBuddy } from './composer-buddy.mjs';
import { mountComposerParticles } from './composer-particles.mjs';
import { createBeamProgram } from './vendor/agy/composer-gl.mjs';

async function localHomes(current, home) {
  const root = tmpdir();
  const entries = await readdir(root, { withFileTypes: true });
  const others = await Promise.all(entries
    .filter(entry => entry.isDirectory() && /^codex-powertools-[a-z0-9]{6}$/i.test(entry.name))
    .map(async entry => {
      const dir = path.join(root, entry.name);
      const codex = path.join(dir, 'codex');
      const [data, profile] = await Promise.all([codex, path.join(dir, 'profile')]
        .map(file => lstat(file).catch(() => null)));
      return data?.isDirectory() && profile?.isDirectory() ? codex : null;
    }));
  return [home, current, ...others.filter(Boolean)];
}

export function probeSidebar(expected) {
  const existing = window[Symbol.for('codex-powertools.sidebar')];
  if (!existing || existing.instance !== expected.instance) {
    return { mounted: false, visible: false, upToDate: false };
  }
  const upToDate = existing.generatedAt === expected.generatedAt
    && existing.currentGeneratedAt === expected.currentGeneratedAt;
  existing.syncLocale?.(expected.codexLocale);
  existing.syncCodexMentions?.(expected.codexMentions);
  const action = existing.syncUpdates?.(expected.updates);
  return { mounted: true, visible: existing.visible(), upToDate, refreshTiming: existing.needsTimingRefresh?.(), action, cycle: existing.syncCycle?.(expected.cycleResult) };
}

export async function createSidebarMounter(values = {}) {
  const [template, beamCss, powerSliderCss, buildInfo, agyDetected] = await Promise.all([
    readFile(new URL('./overview.html', import.meta.url), 'utf8'),
    readFile(new URL('./vendor/agy/sidebar-beam.css', import.meta.url), 'utf8'),
    readFile(new URL('./power-slider.css', import.meta.url), 'utf8'),
    values.build ? Promise.resolve(values.build) : readBuildInfo(fileURLToPath(new URL('../', import.meta.url))),
    values.watch ? hasAntigravityClient() : false
  ]);
  const instance = randomUUID();
  const helpers = [installRecords, installAppearance, mountComposerBeam, createBeamProgram, customPeriod, presetDateRange, installI18n, installLiveQuota, mountComposerParticles, mountComposerBuddy, installUpdateControls, installUpdateToast, installQuotaRing, installAgyMentions, installTurnPanel, mountEntry];
  const listen = values.watch ? createPageListener(function exchange(reply) {
    return window[Symbol.for('codex-powertools.sidebar')]?.agy?.exchange(reply);
  }, async ({ token, id, codexMentions }) => {
    if (typeof codexMentions === 'boolean') {
      return { token, codexMentions: await values.antigravity?.setEnabled(codexMentions) };
    }
    return { token, ...await (id === null ? readAntigravity() : antigravityReference(id, currentHome)) };
  }) : undefined;
  const runPages = values.runOnPages ?? runOnCodexPages;
  const build = values.buildReport ?? buildReport;
  const resolveHomes = values.localHomes ?? localHomes;
  async function detectLocale() {
    const readHint = values.readCodexLocale ?? readCodexLocale;
    const setting = values.readCodexLocale
      ? { locale: await readHint(currentHome) }
      : await readCodexLanguageSetting(currentHome);
    if (setting.explicit) return setting;
    // The main profile can only provide a hint for a separate preview window.
    return setting.locale ?? (path.resolve(currentHome) !== path.resolve(home) ? await readHint(home) : null);
  }
  const nowFn = values.now ?? (() => new Date());
  const cache = values.cache === false ? undefined : new Map();
  const currentCache = values.cache === false ? undefined : new Map();
  const home = values.home ?? defaultHome();
  const currentHome = values['preview-home'] ?? home;
  const cycles = values.watch && !values.offline ? createCycleRunner(currentHome, values.app) : null;
  const tickCycles = results => cycles?.tick(results.map(r => r.cycle));
  let report, currentReport;
  let refreshPromise;
  let lastMountedKey = '';
  async function ensureReports(force = false) {
    if (!force && report && nowFn().getTime() - Date.parse(report.generatedAt) < 30000) return;
    if (!refreshPromise) {
      refreshPromise = (async () => {
        const homes = await resolveHomes(currentHome, home);
        const uniqueHomes = [...new Set(homes.map(dir => path.resolve(dir)))];
        const resolvedCurrent = path.resolve(currentHome);
        const now = nowFn();
        if (uniqueHomes.length === 1 && uniqueHomes[0] === resolvedCurrent) {
          report = await build({ homes: uniqueHomes, cache, now });
          currentReport = report;
          currentCache?.clear();
        } else {
          [report, currentReport] = await Promise.all([
            build({ homes: uniqueHomes, cache, now }),
            build({ home:currentHome, cache:currentCache, now })
          ]);
        }
      })().finally(() => { refreshPromise = undefined; });
    }
    await refreshPromise;
  }
  async function mountOnce(port = values.port) {
    await ensureReports();
    const codexLocale = await detectLocale();
    const reportKey = () => `${report.generatedAt}|${currentReport.generatedAt}`;
    if (lastMountedKey === reportKey()) {
      const probe = await runPages(port, probeSidebar, {
        instance,
        generatedAt: report.generatedAt,
        currentGeneratedAt: currentReport.generatedAt,
        codexMentions: values.antigravity?.snapshot(),
        cycleResult: cycles?.result,
        updates: values.updates?.snapshot(),
        codexLocale
      }, [], listen);
      for (const result of probe) {
        if (result.action) void values.updates?.action(result.action.command, result.action.target);
      }
      if (probe.some(r => r.refreshTiming)) await ensureReports(true);
      else if (probe.length && probe.every(r => r.upToDate)) { tickCycles(probe); return probe; }
    }
    const payload = {
      instance,
      template,
      beamCss,
      powerSliderCss,
      messages: MESSAGES,
      codexLocale,
      report,
      ...(currentReport !== report ? { currentReport } : {}),
      updates: values.updates?.snapshot(),
      build: buildInfo,
      agyAvailable: Boolean(listen),
      agyDetected,
      codexMentions: values.antigravity?.snapshot(),
      cycleAvailable: Boolean(cycles),
      cycleResult: cycles?.result,
      offline: values.offline
    };
    const results = await runPages(port, installSidebar, payload, helpers, listen);
    for (const result of results) {
      if (result.action) void values.updates?.action(result.action.command, result.action.target);
    }
    tickCycles(results);
    lastMountedKey = reportKey();
    return results;
  }
  mountOnce.warmup = () => ensureReports().catch(() => {});
  mountOnce.close = () => listen?.close();
  return mountOnce;
}

export async function mountSidebar(values) {
  if (values.remove) {
    for (const r of await runOnCodexPages(values.port,installSidebar,null)) console.log(r.removed ? '已移除 Powertools' : '此页面未挂载 Powertools');
    return;
  }
  const antigravity = values.watch && !values['preview-home'] ? createAntigravityBridge(values.home) : null;
  const mountOnce = await createSidebarMounter({ ...values, antigravity, cache: Boolean(values.watch) });
  let status = '';
  try {
    do {
      void antigravity?.tick();
      let interval = 5000;
      try {
        const results = await mountOnce(values.port);
        const message = results.some(r => r.visible) ? 'Codex Powertools 入口已显示' : '等待 Codex 侧栏出现';
        if (message !== status) console.log(message);
        status = message;
      } catch (err) {
        if (!values.watch) throw err;
        interval = 2000;
        if (status !== err.message) console.error(err.message + ' · 等待重新连接');
        status = err.message;
      }
      if (values.watch) await delay(interval);
    } while (values.watch);
  } finally {
    antigravity?.close();
    mountOnce.close?.();
  }
}
