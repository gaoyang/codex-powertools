import { execFile } from 'node:child_process';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { createAntigravityBridge } from './antigravity-cdp.mjs';
import { createSidebarMounter } from './mount-sidebar.mjs';
import {
  createWindowsProcessQueryClient,
  describeWindowsTarget,
  discoverWindowsCodexTarget,
  launchWindowsCodexWithCdp,
  listWindowsCodexProcesses,
  normalizeWindowsPath,
  relaunchWindowsCodexProcess
} from './win32.mjs';

const execFileAsync = promisify(execFile);

export const DEFAULT_APP_PATH = '/Applications/ChatGPT.app';
export const DEFAULT_CDP_PORT = '0';

export function parseEtimeSeconds(etime) {
  const value = String(etime ?? '').trim();
  const match = value.match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
  if (!match) return Number.POSITIVE_INFINITY;
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3]);
  const seconds = Number(match[4]);
  return (((days * 24) + hours) * 60 + minutes) * 60 + seconds;
}

export function findCodexProcesses(psOutput, appPath = DEFAULT_APP_PATH) {
  const macosPrefix = path.join(appPath, 'Contents/MacOS') + path.sep;
  const processes = [];
  for (const line of String(psOutput ?? '').split(/\r?\n/)) {
    const match = line.match(/^\s*(\d+)\s+(\S+)\s+(.+)$/);
    if (!match) continue;
    const pid = Number(match[1]);
    const etime = match[2];
    const command = match[3].trim();
    if (!command.startsWith(macosPrefix)) continue;
    if (/(?:^|\s)--user-data-dir(?:=|\s|$)/.test(command)) continue;
    const portMatch = command.match(/(?:^|\s)--remote-debugging-port(?:=|\s)(\d+)(?:\s|$)/);
    processes.push({
      pid,
      etime,
      elapsedSeconds: parseEtimeSeconds(etime),
      command,
      hasCdp: Boolean(portMatch),
      cdpPort: portMatch ? portMatch[1] : undefined
    });
  }
  return processes;
}

export function decideDaemonAction(processes, state, options = {}) {
  if (!processes.length) return { action: 'idle' };
  const cdpProc = processes.find(proc => proc.hasCdp);
  if (cdpProc) {
    return {
      action: 'attach',
      pid: cdpProc.pid,
      port: cdpProc.cdpPort && cdpProc.cdpPort !== '0' ? cdpProc.cdpPort : undefined
    };
  }
  const plain = processes[0];
  const now = options.now ?? Date.now();
  const maxFreshSeconds = options.maxFreshSeconds ?? 15;
  const cooldownMs = options.cooldownMs ?? 10000;
  if (state.ignoredPids.has(plain.pid) || state.handledPids.has(plain.pid)) {
    return { action: 'wait_restart', pid: plain.pid, reason: 'existing' };
  }
  if (plain.elapsedSeconds > maxFreshSeconds) {
    return { action: 'wait_restart', pid: plain.pid, reason: 'stale' };
  }
  if (state.lastRelaunchAt && now - state.lastRelaunchAt < cooldownMs) {
    return { action: 'wait_restart', pid: plain.pid, reason: 'cooldown' };
  }
  return { action: 'relaunch', pid: plain.pid };
}

export async function listCodexProcesses(appPath = process.platform === 'darwin' ? DEFAULT_APP_PATH : undefined, options = {}) {
  if (process.platform === 'win32') {
    const target = (appPath && typeof appPath === 'object' && appPath.kind)
      ? appPath
      : (appPath ? await discoverWindowsCodexTarget(appPath) : null);
    return listWindowsCodexProcesses(target, options);
  }
  const { stdout } = await execFileAsync('/bin/ps', ['-axo', 'pid=,etime=,command='], { maxBuffer: 4 * 1024 * 1024 });
  return findCodexProcesses(stdout, appPath ?? DEFAULT_APP_PATH);
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

export async function launchCodexWithCdp(appPath = process.platform === 'darwin' ? DEFAULT_APP_PATH : undefined, port = DEFAULT_CDP_PORT) {
  if (process.platform === 'win32') {
    await launchWindowsCodexWithCdp(appPath, port);
    return;
  }
  await execFileAsync('/usr/bin/open', [
    '-a', appPath ?? DEFAULT_APP_PATH,
    '--args',
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=' + String(port)
  ]);
}

export function pruneTrackedPids(state, processes) {
  const active = new Set(processes.map(proc => proc.pid));
  for (const pid of state.ignoredPids) if (!active.has(pid)) state.ignoredPids.delete(pid);
  for (const pid of state.handledPids) if (!active.has(pid)) state.handledPids.delete(pid);
}

export async function relaunchCodexProcess(pid, appPath = process.platform === 'darwin' ? DEFAULT_APP_PATH : undefined, port = DEFAULT_CDP_PORT) {
  if (process.platform === 'win32') {
    return relaunchWindowsCodexProcess(pid, appPath, port);
  }
  try {
    process.kill(pid, 'SIGTERM');
  } catch (err) {
    if (err.code !== 'ESRCH') throw err;
  }
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) break;
    await delay(150);
  }
  if (isProcessAlive(pid)) return false;
  await delay(200);
  await launchCodexWithCdp(appPath ?? DEFAULT_APP_PATH, port);
  return true;
}

function log(message) {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

export async function runDaemon(options = {}) {
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';
  if (!isMac && !isWin) {
    throw Error('无感后台守护模式目前支持 macOS 与 Windows。');
  }
  const cdpPort = options.port ?? DEFAULT_CDP_PORT;
  if (!/^\d+$/.test(String(cdpPort)) || Number(cdpPort) < 0 || Number(cdpPort) > 65535) {
    throw Error('--port 必须是 0 到 65535 之间的整数（0 表示自动分配随机空闲端口）。');
  }

  const macAppPath = isMac ? (options.app ? path.resolve(options.app) : DEFAULT_APP_PATH) : undefined;
  let winTarget = isWin ? await discoverWindowsCodexTarget(options.app) : null;
  const winQueryClient = isWin ? createWindowsProcessQueryClient() : null;

  const listProcesses = () => isWin
    ? listWindowsCodexProcesses(winTarget, { queryClient: winQueryClient })
    : listCodexProcesses(macAppPath);

  const antigravity = createAntigravityBridge(options.home);
  const mountOnce = await createSidebarMounter({ antigravity, home: options.home, app: macAppPath ?? options.app, watch: true, cache: true, updates: options.updates });
  mountOnce.warmup();
  const state = {
    ignoredPids: new Set(),
    handledPids: new Set(),
    lastRelaunchAt: 0
  };

  // Snapshot already-running plain Codex instances at startup so we never interrupt active chats.
  for (const proc of await listProcesses()) {
    if (!proc.hasCdp) state.ignoredPids.add(proc.pid);
  }

  let running = true;
  const stopController = new AbortController();
  const stop = () => {
    running = false;
    stopController.abort();
    antigravity.close();
    mountOnce.close?.();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  let status = '';
  const setStatus = next => {
    if (next !== status) {
      log(next);
      status = next;
    }
  };

  const targetLabel = isWin ? describeWindowsTarget(winTarget) : macAppPath;
  setStatus(`Codex Powertools 守护已启动（目标应用：${targetLabel}，端口模式：${cdpPort === '0' ? '自动随机' : cdpPort}）`);

  try {
    while (running) {
      void antigravity.tick();
      let interval = isWin ? 1500 : 1000;
      try {
        const processes = await listProcesses();
        pruneTrackedPids(state, processes);
        const decision = decideDaemonAction(processes, state, { now: Date.now() });

        options.updates?.tick(decision);
        options.health?.(decision.action === 'attach' ? 'attaching' : 'waiting');
        if (decision.action === 'idle') {
          setStatus('等待 Codex 启动');
        } else if (decision.action === 'wait_restart') {
          state.ignoredPids.add(decision.pid);
          setStatus(`检测到已打开的 Codex（PID ${decision.pid}）未启用调试端口，退出并重新打开 Codex 后将自动接管`);
          interval = 3000;
        } else if (decision.action === 'relaunch') {
          state.handledPids.add(decision.pid);
          state.lastRelaunchAt = Date.now();
          setStatus(`检测到新启动的 Codex（PID ${decision.pid}），正在无感启用调试端口`);
          let ok;
          if (isWin) {
            const matched = processes.find(proc => proc.pid === decision.pid);
            if (!winTarget || (matched?.executablePath && winTarget.executablePath
              && normalizeWindowsPath(matched.executablePath) !== normalizeWindowsPath(winTarget.executablePath))) {
              const refreshed = await discoverWindowsCodexTarget(options.app);
              if (refreshed) winTarget = refreshed;
            }
            const relaunchTarget = winTarget ?? (matched?.executablePath
              ? { kind: 'exe', executablePath: matched.executablePath, exeName: path.basename(matched.executablePath) }
              : options.app);
            ok = await relaunchWindowsCodexProcess(decision.pid, relaunchTarget, cdpPort);
          } else {
            ok = await relaunchCodexProcess(decision.pid, macAppPath, cdpPort);
          }
          if (!ok) {
            state.ignoredPids.add(decision.pid);
            setStatus(`等待 Codex（PID ${decision.pid}）退出超时，已跳过本次自动重启`);
          }
          interval = 1500;
        } else if (decision.action === 'attach') {
          try {
            const results = await mountOnce(decision.port);
            if (results.length && results.every(r => r.visible)) options.health?.('attached');
            if (results.some(r => r.visible)) {
              setStatus('Codex Powertools 入口已显示');
              interval = 5000;
            } else {
              setStatus('等待 Codex 侧栏出现');
              interval = 1500;
            }
          } catch (err) {
            setStatus(`等待 Codex 调试端点就绪（${err.message}）`);
            interval = 1500;
          }
        }
      } catch (err) {
        setStatus(`守护轮询异常：${err.message}`);
        interval = 3000;
      }
      if (running) {
        const ready = mountOnce.waitReady?.();
        if (ready) {
          const wait = new AbortController();
          const onAbort = () => wait.abort();
          stopController.signal.addEventListener('abort', onAbort, { once: true });
          try {
            await Promise.race([
              delay(interval, undefined, { signal: wait.signal }).catch(() => {}),
              ready
            ]);
          } finally {
            wait.abort();
            stopController.signal.removeEventListener('abort', onAbort);
          }
        } else {
          await delay(interval, undefined, { signal: stopController.signal }).catch(() => {});
        }
      }
    }
  } finally {
    antigravity.close();
    mountOnce.close?.();
    winQueryClient?.close();
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      app: { type: 'string' },
      port: { type: 'string' },
      home: { type: 'string' }
    }
  });
  await runDaemon(values);
}

function isEntryPoint() {
  if (!process.argv[1]) return false;
  const left = path.resolve(process.argv[1]);
  const right = fileURLToPath(import.meta.url);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

if (isEntryPoint()) {
  main().catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
