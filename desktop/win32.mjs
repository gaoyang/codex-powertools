import { execFile, spawn } from 'node:child_process';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const WIN32_TASK_NAME = 'CodexPowertoolsAgent';
export const DEFAULT_WIN32_EXE_NAMES = ['Codex.exe', 'ChatGPT.exe'];

const CLI_DIR_PATTERN = /(?:^|\\)(?:resources|bin|node_modules|\.cargo|\.codex|npm|pnpm|volta|yarn|scoop\\shims)(?:\\|$)/i;
const CLI_SUBCOMMAND_PATTERN = /^(?:"[^"]*"|\S+)\s+(?:app-server|exec|mcp-server|mcp|login|logout|resume|sandbox|apply|completion|help|--help|-h|--version|-v)(?:\s|$)/i;

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

async function fileExists(filePath) {
  if (!filePath) return false;
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export function normalizeWindowsPath(value) {
  return String(value ?? '').replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();
}

export function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function escapePowerShellSingleQuoted(value) {
  return String(value).replaceAll("'", "''");
}

export function quoteWindowsArg(arg) {
  const str = String(arg);
  if (!str.length) return '""';
  if (!/[\s"&|<>^()]/.test(str)) return str;
  return '"' + str.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"';
}

export function encodeUtf16LeWithBom(text) {
  return Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(String(text), 'utf16le')]);
}

export function encodeUtf8WithBom(text) {
  return Buffer.from('\uFEFF' + String(text), 'utf8');
}

export function defaultWindowsRuntimeRoot(homeDir = homedir(), env = process.env) {
  const localAppData = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');
  return path.join(localAppData, 'Codex Powertools');
}

export function defaultWindowsLogPath(homeDir = homedir(), env = process.env) {
  return path.join(defaultWindowsRuntimeRoot(homeDir, env), 'logs', 'agent.log');
}

export function buildWindowsStartScript({ nodePath, supervisorPath, daemonArgs = [] }) {
  const argLine = [supervisorPath, ...daemonArgs].map(quoteWindowsArg).join(' ');
  return [
    "$ErrorActionPreference = 'Stop'",
    `$nodePath = '${escapePowerShellSingleQuoted(nodePath)}'`,
    `$argLine = '${escapePowerShellSingleQuoted(argLine)}'`,
    'Start-Process -FilePath $nodePath -ArgumentList $argLine -WindowStyle Hidden',
    ''
  ].join('\r\n');
}

export function buildWindowsTaskXml({
  startScriptPath,
  workingDirectory,
  description = 'Codex Powertools background daemon'
}) {
  const psArgs = `-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${startScriptPath}"`;
  return [
    '<?xml version="1.0" encoding="UTF-16"?>',
    '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">',
    '  <RegistrationInfo>',
    `    <Description>${escapeXml(description)}</Description>`,
    '  </RegistrationInfo>',
    '  <Triggers>',
    '    <LogonTrigger>',
    '      <Enabled>true</Enabled>',
    '    </LogonTrigger>',
    '  </Triggers>',
    '  <Principals>',
    '    <Principal id="Author">',
    '      <LogonType>InteractiveToken</LogonType>',
    '      <RunLevel>LeastPrivilege</RunLevel>',
    '    </Principal>',
    '  </Principals>',
    '  <Settings>',
    '    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>',
    '    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>',
    '    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>',
    '    <AllowHardTerminate>true</AllowHardTerminate>',
    '    <StartWhenAvailable>true</StartWhenAvailable>',
    '    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>',
    '    <IdleSettings>',
    '      <StopOnIdleEnd>false</StopOnIdleEnd>',
    '      <RestartOnIdle>false</RestartOnIdle>',
    '    </IdleSettings>',
    '    <AllowStartOnDemand>true</AllowStartOnDemand>',
    '    <Enabled>true</Enabled>',
    '    <Hidden>true</Hidden>',
    '    <RunOnlyIfIdle>false</RunOnlyIfIdle>',
    '    <WakeToRun>false</WakeToRun>',
    '    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>',
    '    <Priority>7</Priority>',
    '  </Settings>',
    '  <Actions Context="Author">',
    '    <Exec>',
    '      <Command>powershell.exe</Command>',
    `      <Arguments>${escapeXml(psArgs)}</Arguments>`,
    `      <WorkingDirectory>${escapeXml(workingDirectory)}</WorkingDirectory>`,
    '    </Exec>',
    '  </Actions>',
    '</Task>',
    ''
  ].join('\r\n');
}

export function isLikelyWindowsCliProcess(executablePath, commandLine) {
  const normExe = normalizeWindowsPath(executablePath);
  if (normExe && CLI_DIR_PATTERN.test(normExe)) return true;
  if (CLI_SUBCOMMAND_PATTERN.test(String(commandLine ?? '').trim())) return true;
  return false;
}

function parseCreationMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = String(value ?? '').trim();
  if (!text) return Number.NaN;
  const numeric = Number(text);
  if (Number.isFinite(numeric) && numeric > 1e11) return numeric;
  // WMI DMTF timestamp: YYYYMMDDHHMMSS.mmmmmm+ZZZ
  const dmtf = text.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\.\d+([+-])(\d{3})$/);
  if (dmtf) {
    const [, y, mo, d, h, mi, s, sign, offsetMin] = dmtf;
    const utcMs = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
    const offsetMs = Number(offsetMin) * 60 * 1000 * (sign === '+' ? 1 : -1);
    return utcMs - offsetMs;
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function matchesWindowsTarget(proc, target) {
  const normExe = normalizeWindowsPath(proc.executablePath);
  const procName = String(proc.name || (normExe ? normExe.split('\\').pop() : '')).toLowerCase();

  if (target?.kind === 'exe' && target.executablePath) {
    const targetNorm = normalizeWindowsPath(target.executablePath);
    if (normExe) return normExe === targetNorm;
    const targetName = targetNorm.split('\\').pop();
    return Boolean(targetName && procName === targetName);
  }

  if (target?.kind === 'msix') {
    if (target.executablePath && normExe === normalizeWindowsPath(target.executablePath)) return true;
    const relExe = normalizeWindowsPath(target.relativeExecutable || target.exeName || '');
    const pkgName = String(target.packageName || '').toLowerCase();
    if (normExe && pkgName && relExe) {
      const marker = `\\windowsapps\\${pkgName}_`;
      if (normExe.includes(marker) && normExe.endsWith('\\' + relExe)) return true;
    }
    const pfn = String(target.packageFamilyName || '').toLowerCase();
    if (normExe && pfn.includes('_') && relExe) {
      const [prefix, publisherId] = pfn.split('_');
      if (normExe.includes(`\\windowsapps\\${prefix}_`)
        && normExe.includes(`__${publisherId}\\`)
        && normExe.endsWith('\\' + relExe)) {
        return true;
      }
    }
    return false;
  }

  if (!DEFAULT_WIN32_EXE_NAMES.some(name => name.toLowerCase() === procName)) return false;
  if (isLikelyWindowsCliProcess(proc.executablePath, proc.commandLine)) return false;
  if (normExe && normExe.includes('\\windowsapps\\')) {
    return normExe.includes('\\windowsapps\\openai.');
  }
  return true;
}

export function findWindowsCodexProcesses(rawInput, target = null, nowMs = Date.now()) {
  let rows;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    rows = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
  } else if (Array.isArray(rawInput)) {
    rows = rawInput;
  } else if (rawInput && typeof rawInput === 'object') {
    rows = [rawInput];
  } else {
    return [];
  }

  const processes = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const pid = Number(row.pid ?? row.ProcessId);
    const command = String(row.commandLine ?? row.CommandLine ?? '').trim();
    const executablePath = String(row.executablePath ?? row.ExecutablePath ?? '').trim();
    const name = String(row.name ?? row.Name ?? '').trim();
    if (!Number.isInteger(pid) || pid <= 0 || !command) continue;

    // Exclude Chromium / Electron helper subprocesses (renderer, gpu-process, utility, crashpad).
    if (/(?:^|\s)--type(?:=|\s)/i.test(command)) continue;
    // Exclude isolated preview windows.
    if (/(?:^|\s)--user-data-dir(?:=|\s|$)/i.test(command)) continue;
    if (isLikelyWindowsCliProcess(executablePath, command)) continue;
    if (!matchesWindowsTarget({ name, executablePath, commandLine: command }, target)) continue;

    const portMatch = command.match(/(?:^|\s)--remote-debugging-port(?:=|\s)(\d+)(?:\s|$)/i);
    const creationMs = parseCreationMs(row.creationMs ?? row.CreationDate);
    const elapsedSeconds = Number.isFinite(creationMs)
      ? Math.max(0, Math.floor((nowMs - creationMs) / 1000))
      : Number.POSITIVE_INFINITY;

    processes.push({
      pid,
      name,
      executablePath,
      elapsedSeconds,
      command,
      hasCdp: Boolean(portMatch),
      cdpPort: portMatch ? portMatch[1] : undefined
    });
  }
  return processes;
}

export function getTargetProcessNames(target) {
  const names = new Set();
  if (target?.exeName) names.add(target.exeName);
  if (target?.executablePath) {
    const base = target.executablePath.replaceAll('/', '\\').split('\\').pop();
    if (base) names.add(base);
  }
  if (!names.size) {
    for (const name of DEFAULT_WIN32_EXE_NAMES) names.add(name);
  }
  return [...names].filter(name => /^[\w .-]+\.exe$/i.test(name));
}

export function describeWindowsTarget(target) {
  if (!target) return '自动检测（Codex / ChatGPT）';
  if (target.kind === 'msix') {
    const via = target.executionAliasPath ? 'AppExecutionAlias' : 'MSIX DesktopPackage';
    return `${target.packageFamilyName} (${via})`;
  }
  return target.executablePath || target.displayName || '自动检测';
}

const POWERSHELL_EXE = 'powershell.exe';

async function runPowerShell(script, envPatch = {}, timeout = 15000) {
  const { stdout } = await execFileAsync(
    POWERSHELL_EXE,
    ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', script],
    {
      env: { ...process.env, ...envPatch },
      timeout,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true
    }
  );
  return stdout;
}

const MSIX_DISCOVERY_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$filter = $env:PT_MSIX_FILTER
$pkgs = @(Get-AppxPackage | Where-Object {
  if ($filter) {
    $_.PackageFamilyName -ieq $filter -or $_.Name -ieq $filter -or $_.Name -ilike "$filter*"
  } else {
    $_.Name -ilike 'OpenAI.Codex*' -or $_.Name -ilike 'OpenAI.ChatGPT*'
  }
})
$results = @()
foreach ($pkg in $pkgs) {
  $manifest = Get-AppxPackageManifest -Package $pkg.PackageFullName
  $apps = @($manifest.Package.Applications.Application)
  $app = $apps | Select-Object -First 1
  $appId = if ($app -and $app.Id) { [string]$app.Id } else { 'App' }
  $relExe = if ($app -and $app.Executable) { [string]$app.Executable } else { '' }
  $alias = ''
  if ($app -and $app.Extensions -and $app.Extensions.Extension) {
    foreach ($ext in @($app.Extensions.Extension)) {
      if ($ext.Category -eq 'windows.appExecutionAlias' -and $ext.AppExecutionAlias -and $ext.AppExecutionAlias.ExecutionAlias) {
        $aliasNode = @($ext.AppExecutionAlias.ExecutionAlias) | Select-Object -First 1
        if ($aliasNode -and $aliasNode.Alias) { $alias = [string]$aliasNode.Alias; break }
      }
    }
  }
  $results += [PSCustomObject]@{
    packageName = [string]$pkg.Name
    packageFamilyName = [string]$pkg.PackageFamilyName
    installLocation = [string]$pkg.InstallLocation
    appId = $appId
    relativeExecutable = $relExe
    executionAlias = $alias
  }
}
ConvertTo-Json -InputObject @($results) -Compress
`;

export function parseMsixDiscoveryOutput(rawJson, { localAppData } = {}) {
  const trimmed = String(rawJson ?? '').trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed);
  const items = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
  const targets = [];
  for (const item of items) {
    if (!item?.packageFamilyName) continue;
    const relativeExecutable = String(item.relativeExecutable ?? '').replaceAll('/', '\\').replace(/^\\+/, '');
    const installLocation = String(item.installLocation ?? '').replaceAll('/', '\\').replace(/\\+$/, '');
    const executablePath = installLocation && relativeExecutable
      ? `${installLocation}\\${relativeExecutable}`
      : '';
    const exeName = relativeExecutable ? relativeExecutable.split('\\').pop() : '';
    const aliasName = String(item.executionAlias ?? '').trim();
    const executionAliasPath = aliasName && localAppData
      ? path.join(localAppData, 'Microsoft', 'WindowsApps', aliasName)
      : '';
    targets.push({
      kind: 'msix',
      packageName: String(item.packageName ?? ''),
      packageFamilyName: String(item.packageFamilyName),
      installLocation,
      appId: String(item.appId || 'App'),
      relativeExecutable,
      executablePath,
      exeName,
      executionAlias: aliasName || undefined,
      executionAliasPath: executionAliasPath || undefined
    });
  }
  // Prefer OpenAI.Codex over OpenAI.ChatGPT.
  targets.sort((a, b) => {
    const aCodex = /^openai\.codex/i.test(a.packageName) ? 0 : 1;
    const bCodex = /^openai\.codex/i.test(b.packageName) ? 0 : 1;
    return aCodex - bCodex;
  });
  return targets;
}

export function defaultWindowsExeCandidates(homeDir = homedir(), env = process.env) {
  const localAppData = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');
  const programFiles = env.ProgramFiles || 'C:\\Program Files';
  return [
    path.join(localAppData, 'Programs', 'Codex', 'Codex.exe'),
    path.join(localAppData, 'OpenAI', 'Codex', 'Codex.exe'),
    path.join(localAppData, 'Codex', 'Codex.exe'),
    path.join(programFiles, 'Codex', 'Codex.exe'),
    path.join(localAppData, 'Programs', 'ChatGPT', 'ChatGPT.exe'),
    path.join(programFiles, 'ChatGPT', 'ChatGPT.exe')
  ];
}

export async function discoverWindowsCodexTarget(appSpec, { homeDir = homedir(), env = process.env } = {}) {
  const localAppData = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');

  if (appSpec && typeof appSpec === 'object' && appSpec.kind) {
    return appSpec;
  }

  const spec = typeof appSpec === 'string' ? appSpec.trim() : '';
  if (spec) {
    const isMsixSpec = /^msix:/i.test(spec) || (!/[\\/]/.test(spec) && !/\.exe$/i.test(spec) && /^OpenAI\./i.test(spec));
    if (isMsixSpec) {
      const filter = spec.replace(/^msix:/i, '');
      const stdout = await runPowerShell(MSIX_DISCOVERY_SCRIPT, { PT_MSIX_FILTER: filter }).catch(() => '');
      const matches = parseMsixDiscoveryOutput(stdout, { localAppData });
      for (const target of matches) {
        if (target.executionAliasPath && !(await fileExists(target.executionAliasPath))) {
          target.executionAliasPath = undefined;
        }
        return target;
      }
      return null;
    }
    const resolved = path.resolve(spec);
    if (!(await fileExists(resolved))) return null;
    return {
      kind: 'exe',
      executablePath: resolved,
      exeName: path.basename(resolved),
      displayName: resolved
    };
  }

  // Auto-discover MSIX first, then standard .exe installations.
  try {
    const stdout = await runPowerShell(MSIX_DISCOVERY_SCRIPT);
    const msixTargets = parseMsixDiscoveryOutput(stdout, { localAppData });
    if (msixTargets.length) {
      const chosen = msixTargets[0];
      if (chosen.executionAliasPath && !(await fileExists(chosen.executionAliasPath))) {
        chosen.executionAliasPath = undefined;
      }
      return chosen;
    }
  } catch {}

  for (const candidate of defaultWindowsExeCandidates(homeDir, env)) {
    if (await fileExists(candidate)) {
      return {
        kind: 'exe',
        executablePath: candidate,
        exeName: path.basename(candidate),
        displayName: candidate
      };
    }
  }

  return null;
}

const SINGLE_QUERY_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$names = @($env:PT_PROC_NAMES -split ';' | Where-Object { $_ })
if ($names.Count -eq 0) { '[]'; exit 0 }
$filter = ($names | ForEach-Object { "Name='" + $_.Replace("'", "''") + "'" }) -join ' OR '
$procs = @(Get-CimInstance Win32_Process -Filter $filter | ForEach-Object {
  [PSCustomObject]@{
    pid = [int]$_.ProcessId
    name = [string]$_.Name
    executablePath = [string]$_.ExecutablePath
    commandLine = [string]$_.CommandLine
    creationMs = if ($_.CreationDate) { [DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds() } else { $null }
  }
})
ConvertTo-Json -InputObject @($procs) -Compress
`;

const PERSISTENT_QUERY_SCRIPT = `
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $names = @($line -split ';' | Where-Object { $_ })
  if ($names.Count -eq 0) { [Console]::Out.WriteLine('[]'); continue }
  $filter = ($names | ForEach-Object { "Name='" + $_.Replace("'", "''") + "'" }) -join ' OR '
  $procs = @(Get-CimInstance Win32_Process -Filter $filter | ForEach-Object {
    [PSCustomObject]@{
      pid = [int]$_.ProcessId
      name = [string]$_.Name
      executablePath = [string]$_.ExecutablePath
      commandLine = [string]$_.CommandLine
      creationMs = if ($_.CreationDate) { [DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds() } else { $null }
    }
  })
  $json = ConvertTo-Json -InputObject @($procs) -Compress
  if (-not $json) { $json = '[]' }
  [Console]::Out.WriteLine($json)
}
`;

export function createWindowsProcessQueryClient() {
  let child = null;
  let reader = null;
  let closed = false;
  let queue = Promise.resolve();
  let pending = null;

  function teardown(err) {
    if (pending) {
      const current = pending;
      pending = null;
      current.reject(err ?? Error('PowerShell 进程查询会话已关闭'));
    }
    try { reader?.close(); } catch {}
    reader = null;
    if (child && child.exitCode === null) {
      try { child.kill(); } catch {}
    }
    child = null;
  }

  function ensureWorker() {
    if (closed) throw Error('进程查询会话已停止');
    if (child && child.exitCode === null) return;
    child = spawn(
      POWERSHELL_EXE,
      ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', PERSISTENT_QUERY_SCRIPT],
      { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }
    );
    reader = createInterface({ input: child.stdout, crlfDelay: Infinity });
    reader.on('line', line => {
      if (!pending) return;
      const current = pending;
      pending = null;
      current.resolve(line);
    });
    child.once('exit', () => teardown(Error('PowerShell 进程查询会话已退出')));
    child.once('error', err => teardown(err));
  }

  function queryRaw(names, timeoutMs = 6000) {
    const run = async () => {
      ensureWorker();
      const payload = names.join(';');
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          teardown(Error('查询 Windows 进程超时'));
        }, timeoutMs);
        pending = {
          resolve(value) {
            clearTimeout(timer);
            resolve(value);
          },
          reject(err) {
            clearTimeout(timer);
            reject(err);
          }
        };
        child.stdin.write(payload + '\n', err => {
          if (err && pending) {
            clearTimeout(timer);
            const current = pending;
            pending = null;
            current.reject(err);
          }
        });
      });
    };
    const next = queue.then(run, run);
    queue = next.catch(() => {});
    return next;
  }

  return {
    async listProcesses(target = null) {
      const names = getTargetProcessNames(target);
      const raw = await queryRaw(names);
      return findWindowsCodexProcesses(raw, target, Date.now());
    },
    close() {
      closed = true;
      teardown();
    }
  };
}

export async function listWindowsCodexProcesses(target = null, { queryClient } = {}) {
  if (queryClient) return queryClient.listProcesses(target);
  const names = getTargetProcessNames(target);
  const stdout = await runPowerShell(SINGLE_QUERY_SCRIPT, { PT_PROC_NAMES: names.join(';') });
  return findWindowsCodexProcesses(stdout, target, Date.now());
}

export async function launchWindowsCodexWithCdp(targetOrSpec, port = '0', options = {}) {
  const target = (targetOrSpec && typeof targetOrSpec === 'object' && targetOrSpec.kind)
    ? targetOrSpec
    : await discoverWindowsCodexTarget(targetOrSpec, options);
  if (!target) {
    throw Error('未找到 Codex / ChatGPT Windows 桌面应用，请通过 --app 指定 .exe 路径或 MSIX 包名。');
  }
  const cdpArgs = [
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=' + String(port)
  ];

  if (target.kind === 'msix') {
    if (target.executionAliasPath && await fileExists(target.executionAliasPath)) {
      const child = spawn(target.executionAliasPath, cdpArgs, {
        detached: true,
        stdio: 'ignore'
      });
      child.unref();
      return { method: 'alias', target };
    }
    const command = target.relativeExecutable || target.exeName || target.executablePath;
    if (target.packageFamilyName && command) {
      try {
        await runPowerShell(
          'Invoke-CommandInDesktopPackage -PackageFamilyName $env:PT_PFN -AppId $env:PT_APP_ID -Command $env:PT_CMD -Args $env:PT_ARGS',
          {
            PT_PFN: target.packageFamilyName,
            PT_APP_ID: target.appId || 'App',
            PT_CMD: command,
            PT_ARGS: cdpArgs.join(' ')
          },
          10000
        );
        return { method: 'desktop-package', target };
      } catch (err) {
        if (!target.executablePath || !(await fileExists(target.executablePath))) {
          throw Error(`无法通过 MSIX 容器带调试参数启动 ${target.packageFamilyName}：${err.message}`);
        }
      }
    }
  }

  if (!target.executablePath) {
    throw Error('无法确定 Codex 桌面端可执行文件路径。');
  }
  const child = spawn(target.executablePath, cdpArgs, {
    detached: true,
    stdio: 'ignore'
  });
  child.unref();
  return { method: 'exe', target };
}

export async function relaunchWindowsCodexProcess(pid, targetOrSpec, port = '0', options = {}) {
  // Send WM_CLOSE via taskkill without /F so Electron shuts down gracefully.
  try {
    await execFileAsync('taskkill.exe', ['/PID', String(pid)], { windowsHide: true });
  } catch {
    if (isProcessAlive(pid)) {
      // Ignore transient taskkill errors only if the process actually exits during the grace window.
    }
  }
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) break;
    await delay(150);
  }
  if (isProcessAlive(pid)) return false;
  await delay(250);
  await launchWindowsCodexWithCdp(targetOrSpec, port, options);
  return true;
}

export async function readWindowsSupervisorState(runtimeRoot) {
  const pidFile = path.join(runtimeRoot, 'supervisor.pid');
  try {
    const state = JSON.parse(await readFile(pidFile, 'utf8'));
    const supervisorAlive = isProcessAlive(state.supervisorPid);
    const childAlive = isProcessAlive(state.childPid);
    return { ...state, supervisorAlive, childAlive, running: supervisorAlive || childAlive };
  } catch {
    return { supervisorPid: null, childPid: null, supervisorAlive: false, childAlive: false, running: false };
  }
}

export async function stopWindowsSupervisor(runtimeRoot, taskName = WIN32_TASK_NAME, timeoutMs = 6000) {
  const stopFile = path.join(runtimeRoot, 'stop.signal');
  await mkdir(runtimeRoot, { recursive: true }).catch(() => {});
  await writeFile(stopFile, String(Date.now()), 'utf8').catch(() => {});

  await execFileAsync('schtasks.exe', ['/End', '/TN', taskName], { windowsHide: true }).catch(() => {});

  const state = await readWindowsSupervisorState(runtimeRoot);
  const pids = [state.childPid, state.supervisorPid].filter(pid => Number.isInteger(pid) && pid > 0);

  const graceDeadline = Date.now() + Math.min(2000, timeoutMs);
  while (Date.now() < graceDeadline) {
    if (pids.every(pid => !isProcessAlive(pid))) break;
    await delay(150);
  }

  for (const pid of pids) {
    if (isProcessAlive(pid)) {
      await execFileAsync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
    }
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pids.every(pid => !isProcessAlive(pid))) break;
    await delay(150);
  }

  const stillAlive = pids.some(pid => isProcessAlive(pid));
  await rm(path.join(runtimeRoot, 'supervisor.pid'), { force: true }).catch(() => {});
  await rm(stopFile, { force: true }).catch(() => {});
  return !stillAlive;
}

export async function registerWindowsTask({
  taskName = WIN32_TASK_NAME,
  xmlPath,
  startScriptPath,
  workingDirectory,
  nodePath,
  supervisorPath,
  daemonArgs = []
}) {
  await mkdir(path.dirname(startScriptPath), { recursive: true });
  await mkdir(path.dirname(xmlPath), { recursive: true });
  const scriptContent = buildWindowsStartScript({ nodePath, supervisorPath, daemonArgs });
  const xmlContent = buildWindowsTaskXml({ startScriptPath, workingDirectory });
  await writeFile(startScriptPath, encodeUtf8WithBom(scriptContent));
  await writeFile(xmlPath, encodeUtf16LeWithBom(xmlContent));
  await execFileAsync('schtasks.exe', ['/Create', '/TN', taskName, '/XML', xmlPath, '/F'], { windowsHide: true });
}

export async function unregisterWindowsTask(taskName = WIN32_TASK_NAME) {
  await execFileAsync('schtasks.exe', ['/Delete', '/TN', taskName, '/F'], { windowsHide: true }).catch(() => {});
}

export async function queryWindowsTask(taskName = WIN32_TASK_NAME) {
  try {
    const { stdout } = await execFileAsync('schtasks.exe', ['/Query', '/TN', taskName, '/FO', 'LIST'], { windowsHide: true });
    return { registered: true, output: stdout };
  } catch {
    return { registered: false, output: '' };
  }
}

export async function startWindowsSupervisor({
  nodePath,
  supervisorPath,
  daemonArgs = [],
  runtimeRoot
}) {
  await rm(path.join(runtimeRoot, 'stop.signal'), { force: true }).catch(() => {});
  const child = spawn(nodePath, [supervisorPath, ...daemonArgs], {
    cwd: runtimeRoot,
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.unref();

  for (let i = 0; i < 20; i++) {
    const state = await readWindowsSupervisorState(runtimeRoot);
    if (state.running) return state;
    await delay(150);
  }
  return readWindowsSupervisorState(runtimeRoot);
}
