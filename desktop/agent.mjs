import { randomUUID } from 'node:crypto';
import { bootStore, writeJson } from './launcher.mjs';
import { digest, pack, stage, versionParts } from './release-format.mjs';
import { execFile } from 'node:child_process';
import { access, copyFile, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { resolveCodexEndpoint, runOnCodexPages } from './cdp.mjs';
import { DEFAULT_APP_PATH, DEFAULT_CDP_PORT, listCodexProcesses, relaunchCodexProcess } from './daemon.mjs';
import { installSidebar } from './renderer.mjs';

const execFileAsync = promisify(execFile);

export const AGENT_LABEL = 'com.codex-powertools.agent';

export function defaultPlistPath(homeDir = homedir()) {
  return path.join(homeDir, 'Library/LaunchAgents', AGENT_LABEL + '.plist');
}

export function defaultLogPath(homeDir = homedir()) {
  return path.join(homeDir, 'Library/Logs/codex-powertools/agent.log');
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function buildLaunchAgentPlist({
  label = AGENT_LABEL,
  nodePath,
  daemonPath,
  daemonArgs = [],
  logPath
}) {
  const args = [nodePath, daemonPath, ...daemonArgs]
    .map(arg => `    <string>${escapeXml(arg)}</string>`)
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${escapeXml(label)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    args,
    '  </array>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <true/>',
    '  <key>ProcessType</key>',
    '  <string>Background</string>',
    '  <key>EnvironmentVariables</key>',
    '  <dict>',
    '    <key>PATH</key>',
    '    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>',
    '  </dict>',
    '  <key>StandardOutPath</key>',
    `  <string>${escapeXml(logPath)}</string>`,
    '  <key>StandardErrorPath</key>',
    `  <string>${escapeXml(logPath)}</string>`,
    '</dict>',
    '</plist>',
    ''
  ].join('\n');
}

function guiDomain() {
  if (typeof process.getuid !== 'function') throw Error('当前环境不支持 macOS LaunchAgent。');
  return `gui/${process.getuid()}`;
}

async function launchctl(...args) {
  return execFileAsync('/bin/launchctl', args);
}

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function isEphemeralNodePath(filePath) {
  return /(?:^|\/)fnm_multishells(?:\/|$)/.test(filePath)
    || /^\/(?:private\/)?(?:var\/folders|tmp)\//.test(filePath);
}

export async function resolveStableNodePath(execPath = process.execPath, {
  realpathImpl = realpath,
  stableCandidates = ['/opt/homebrew/bin/node', '/usr/local/bin/node']
} = {}) {
  const realExec = await realpathImpl(execPath).catch(() => execPath);
  for (const candidate of stableCandidates) {
    const realCandidate = await realpathImpl(candidate).catch(() => null);
    if (realCandidate && realCandidate === realExec) return candidate;
  }
  if (isEphemeralNodePath(execPath)) return realExec;
  return execPath;
}

async function isAgentLoaded(serviceTarget) {
  try {
    await launchctl('print', serviceTarget);
    return true;
  } catch {
    return false;
  }
}

async function bootoutAndWait(serviceTarget, timeoutMs = 5000) {
  await launchctl('bootout', serviceTarget).catch(() => {});
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await isAgentLoaded(serviceTarget))) return true;
    await delay(150);
  }
  return !(await isAgentLoaded(serviceTarget));
}

const runtimeRoot = path.join(homedir(), 'Library/Application Support/Codex Powertools');

export async function prepareInstall(root, source) {
  const bytes = await pack(source);
  const { version } = JSON.parse(await readFile(path.join(source, 'package.json')));
  versionParts(version);
  const active = await stage(root, bytes, { version, bytes: bytes.length, sha256: digest(bytes) });
  const launcher = path.join(root, 'launcher.mjs');
  const temporary = launcher + '.' + randomUUID();
  await copyFile(path.join(root, 'versions', active, 'desktop/launcher.mjs'), temporary);
  const publicKey = path.join(source, 'release.pub');
  return async () => {
    if (await fileExists(publicKey)) await copyFile(publicKey, path.join(root, 'release.pub'));
    await rename(temporary, launcher);
    const boot = path.join(root, 'boot.json');
    const state = { active, previous: null, started: false, restartPid: null, deferred: false, staged: null, available: null, lastCheck: 0, notice: '' };
    if (await fileExists(boot)) bootStore(root).save(state);
    else writeJson(boot, state);
  };
}

async function installAgent(values) {
  if (process.platform !== 'darwin') {
    throw Error('一键无感安装目前仅支持 macOS。');
  }
  const appPath = values.app ? path.resolve(values.app) : DEFAULT_APP_PATH;
  const homePath = values.home
    ? path.resolve(values.home)
    : (process.env.CODEX_HOME ? path.resolve(process.env.CODEX_HOME) : undefined);
  const port = values.port ?? DEFAULT_CDP_PORT;
  if (!/^\d+$/.test(String(port)) || Number(port) < 0 || Number(port) > 65535) {
    throw Error('--port 必须是 0 到 65535 之间的整数（0 表示自动分配随机空闲端口）。');
  }
  if (!(await fileExists(appPath))) {
    throw Error(`未找到目标应用：${appPath}。可用 --app 指定应用路径。`);
  }

  const activate = await prepareInstall(runtimeRoot, fileURLToPath(new URL('../', import.meta.url)));
  const daemonPath = path.join(runtimeRoot, 'launcher.mjs');
  const plistPath = defaultPlistPath();
  const logPath = defaultLogPath();
  const nodePath = await resolveStableNodePath();
  const daemonArgs = [];
  if (values.app) daemonArgs.push('--app', appPath);
  if (values.port !== undefined) daemonArgs.push('--port', String(values.port));
  if (homePath) daemonArgs.push('--home', homePath);

  await Promise.all([
    mkdir(path.dirname(plistPath), { recursive: true }),
    mkdir(path.dirname(logPath), { recursive: true })
  ]);
  const plist = buildLaunchAgentPlist({
    label: AGENT_LABEL,
    nodePath,
    daemonPath,
    daemonArgs,
    logPath
  });
  await writeFile(plistPath, plist, 'utf8');

  const domain = guiDomain();
  const serviceTarget = `${domain}/${AGENT_LABEL}`;
  await launchctl('enable', serviceTarget).catch(() => {});
  if (await isAgentLoaded(serviceTarget)) {
    if (!await bootoutAndWait(serviceTarget)) throw Error('旧版守护尚未退出');
  }
  await activate();
  await launchctl('bootstrap', domain, plistPath);

  let loaded = false;
  for (let i = 0; i < 15; i++) {
    if (await isAgentLoaded(serviceTarget)) { loaded = true; break; }
    await delay(150);
  }
  if (!loaded) {
    throw Error(`LaunchAgent 加载未生效，请检查日志：${logPath}`);
  }

  console.log('已安装并启动 Codex Powertools 后台守护');
  console.log('配置文件：' + plistPath);
  console.log('日志文件：' + logPath);

  try {
    const processes = await listCodexProcesses(appPath);
    const plain = processes.find(proc => !proc.hasCdp);
    if (plain) {
      if (values.relaunch) {
        const ok = await relaunchCodexProcess(plain.pid, appPath, port);
        console.log(ok
          ? '已优雅重启当前 Codex 并自动启用调试端口，面板将自动挂载。'
          : '等待当前 Codex 退出超时，请手动退出并重新打开 Codex。');
      } else {
        console.log('提示：当前已打开的 Codex 尚未启用调试端口。退出并重新打开 Codex 即会自动生效，或运行 npm run setup -- --relaunch 立即重启生效。');
      }
      return;
    }
  } catch {}
  console.log('以后直接照常打开 Codex 即可，Powertools 会自动无感接入。');
}

async function uninstallAgent(values) {
  if (process.platform !== 'darwin') {
    throw Error('卸载命令目前仅支持 macOS。');
  }
  const plistPath = defaultPlistPath();
  const domain = guiDomain();
  const serviceTarget = `${domain}/${AGENT_LABEL}`;
  if (!await bootoutAndWait(serviceTarget)) throw Error('后台守护尚未退出');
  await rm(runtimeRoot, { recursive: true, force: true });
  await rm(plistPath, { force: true });
  await runOnCodexPages(values.port, installSidebar, null).catch(() => {});
  console.log('已停止并移除 Codex Powertools 后台守护。');
}

async function showStatus(values) {
  if (process.platform !== 'darwin') {
    throw Error('状态检查目前仅支持 macOS。');
  }
  const appPath = values.app ? path.resolve(values.app) : DEFAULT_APP_PATH;
  const plistPath = defaultPlistPath();
  const logPath = defaultLogPath();
  const installed = await fileExists(plistPath);
  if (await fileExists(path.join(runtimeRoot, 'boot.json'))) {
    const state = bootStore(runtimeRoot).read();
    const pkg = JSON.parse(await readFile(path.join(runtimeRoot, 'versions', state.active, 'package.json')));
    console.log('Powertools v' + pkg.version + (state.previous ? ' · 等待首次挂载验证' : ''));
    if (state.notice) console.log(state.notice);
  }
  console.log('后台守护配置：' + (installed ? '已安装' : '未安装') + ` (${plistPath})`);

  try {
    const { stdout } = await launchctl('print', `${guiDomain()}/${AGENT_LABEL}`);
    const pidMatch = stdout.match(/\bpid = (\d+)/);
    const stateMatch = stdout.match(/\bstate = ([^\n]+)/);
    console.log('守护运行状态：' + (stateMatch ? stateMatch[1].trim() : '已加载') + (pidMatch ? ` (PID ${pidMatch[1]})` : ''));
  } catch {
    console.log('守护运行状态：未运行');
  }

  let processes = [];
  try {
    processes = await listCodexProcesses(appPath);
    if (!processes.length) {
      console.log('Codex 进程状态：未运行');
    } else {
      for (const proc of processes) {
        console.log(`Codex 进程状态：PID ${proc.pid} · ${proc.hasCdp ? '已启用 CDP' : '未启用 CDP'}`);
      }
    }
  } catch (err) {
    console.log('Codex 进程状态：无法检测（' + err.message + '）');
  }

  const cdpProc = processes.find(proc => proc.hasCdp);
  const probePort = values.port ?? (cdpProc?.cdpPort && cdpProc.cdpPort !== '0' ? cdpProc.cdpPort : undefined);
  if (values.port !== undefined || cdpProc) {
    try {
      const endpoint = await resolveCodexEndpoint(probePort);
      console.log(`当前调试端口：127.0.0.1:${endpoint.port}（可用，${endpoint.targets.length} 个 Codex 页面）`);
    } catch (err) {
      console.log(`当前调试端口：暂不可用（${err.message}）`);
    }
  }
  console.log('日志文件：' + logPath);
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      app: { type: 'string' },
      port: { type: 'string' },
      home: { type: 'string' },
      relaunch: { type: 'boolean' }
    }
  });
  const command = positionals[0] ?? 'status';
  if (command === 'install') await installAgent(values);
  else if (command === 'uninstall') await uninstallAgent(values);
  else if (command === 'status') await showStatus(values);
  else throw Error('未知命令：' + command + '。可用命令：install、uninstall、status。');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
