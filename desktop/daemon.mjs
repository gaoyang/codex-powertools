import { execFile } from 'node:child_process';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { createSidebarMounter } from './mount-sidebar.mjs';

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

export async function listCodexProcesses(appPath = DEFAULT_APP_PATH) {
  const { stdout } = await execFileAsync('/bin/ps', ['-axo', 'pid=,etime=,command='], { maxBuffer: 4 * 1024 * 1024 });
  return findCodexProcesses(stdout, appPath);
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

export async function launchCodexWithCdp(appPath = DEFAULT_APP_PATH, port = DEFAULT_CDP_PORT) {
  await execFileAsync('/usr/bin/open', [
    '-a', appPath,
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

export async function relaunchCodexProcess(pid, appPath = DEFAULT_APP_PATH, port = DEFAULT_CDP_PORT) {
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
  await launchCodexWithCdp(appPath, port);
  return true;
}

function log(message) {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

export async function runDaemon(options = {}) {
  if (process.platform !== 'darwin') {
    throw Error('无感后台守护模式目前仅支持 macOS。');
  }
  const appPath = options.app ? path.resolve(options.app) : DEFAULT_APP_PATH;
  const cdpPort = options.port ?? DEFAULT_CDP_PORT;
  if (!/^\d+$/.test(String(cdpPort)) || Number(cdpPort) < 0 || Number(cdpPort) > 65535) {
    throw Error('--port 必须是 0 到 65535 之间的整数（0 表示自动分配随机空闲端口）。');
  }

  const mountOnce = await createSidebarMounter({ home: options.home, cache: true, updates: options.updates });
  mountOnce.warmup();
  const state = {
    ignoredPids: new Set(),
    handledPids: new Set(),
    lastRelaunchAt: 0
  };

  // Snapshot already-running plain Codex instances at startup so we never interrupt active chats.
  for (const proc of await listCodexProcesses(appPath)) {
    if (!proc.hasCdp) state.ignoredPids.add(proc.pid);
  }

  let running = true;
  const stop = () => { running = false; };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  let status = '';
  const setStatus = next => {
    if (next !== status) {
      log(next);
      status = next;
    }
  };

  setStatus(`Codex Powertools 守护已启动（目标应用：${appPath}，端口模式：${cdpPort === '0' ? '自动随机' : cdpPort}）`);

  try {
    while (running) {
      let interval = 1000;
      try {
        const processes = await listCodexProcesses(appPath);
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
          const ok = await relaunchCodexProcess(decision.pid, appPath, cdpPort);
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
      if (running) await delay(interval);
    }
  } finally {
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
