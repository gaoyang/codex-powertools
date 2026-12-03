import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepareInstall, resolveStableNodePath } from '../desktop/agent.mjs';
import { readActivePort, readActivePorts, resolveCodexEndpoint } from '../desktop/cdp.mjs';
import {
  buildWindowsStartScript,
  buildWindowsTaskXml,
  encodeUtf16LeWithBom,
  encodeUtf8WithBom,
  findWindowsCodexProcesses,
  parseMsixDiscoveryOutput,
  quoteWindowsArg
} from '../desktop/win32.mjs';
import { runSupervisor } from '../desktop/win32-supervisor.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));

test('findWindowsCodexProcesses filters Electron helpers, preview profiles, and Codex CLI binaries', () => {
  const nowMs = Date.parse('2026-12-03T10:00:10.000Z');
  const raw = JSON.stringify([
    {
      pid: 1001,
      name: 'Codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe"',
      creationMs: nowMs - 4000
    },
    {
      pid: 1002,
      name: 'Codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe" --type=renderer --field-trial-handle=1',
      creationMs: nowMs - 4000
    },
    {
      pid: 1003,
      name: 'Codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe" --type=gpu-process',
      creationMs: nowMs - 4000
    },
    {
      pid: 1004,
      name: 'codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\resources\\codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\resources\\codex.exe" app-server',
      creationMs: nowMs - 3000
    },
    {
      pid: 1005,
      name: 'codex.exe',
      executablePath: 'C:\\Users\\Alice\\.cargo\\bin\\codex.exe',
      commandLine: 'codex.exe exec "fix tests"',
      creationMs: nowMs - 2000
    },
    {
      pid: 1006,
      name: 'Codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe" --user-data-dir=C:\\Temp\\preview --remote-debugging-port=9222',
      creationMs: nowMs - 2000
    },
    {
      pid: 1007,
      name: 'Codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe" --remote-debugging-address=127.0.0.1 --remote-debugging-port=0',
      creationMs: nowMs - 8000
    }
  ]);

  const procs = findWindowsCodexProcesses(raw, null, nowMs);
  assert.deepEqual(
    procs.map(p => ({ pid: p.pid, hasCdp: p.hasCdp, cdpPort: p.cdpPort, elapsed: p.elapsedSeconds })),
    [
      { pid: 1001, hasCdp: false, cdpPort: undefined, elapsed: 4 },
      { pid: 1007, hasCdp: true, cdpPort: '0', elapsed: 8 }
    ]
  );
});

test('findWindowsCodexProcesses matches MSIX package across version updates and handles single JSON object', () => {
  const target = {
    kind: 'msix',
    packageName: 'OpenAI.Codex',
    packageFamilyName: 'OpenAI.Codex_2p2nqsd0c76g0',
    relativeExecutable: 'app\\Codex.exe',
    executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
    exeName: 'Codex.exe'
  };
  const nowMs = Date.parse('2026-12-03T10:00:20.000Z');
  // PowerShell 5.1 can emit a single JSON object when only one process matches.
  const singleJson = JSON.stringify({
    pid: 2048,
    name: 'Codex.exe',
    executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.4.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
    commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.4.0_x64__2p2nqsd0c76g0\\app\\Codex.exe" --remote-debugging-port=9222',
    CreationDate: '20261203100015.000000+000'
  });

  const procs = findWindowsCodexProcesses(singleJson, target, nowMs);
  assert.equal(procs.length, 1);
  assert.equal(procs[0].pid, 2048);
  assert.equal(procs[0].hasCdp, true);
  assert.equal(procs[0].cdpPort, '9222');
  assert.equal(procs[0].elapsedSeconds, 5);
});

test('parseMsixDiscoveryOutput prefers OpenAI.Codex and resolves execution alias paths', () => {
  const raw = JSON.stringify([
    {
      packageName: 'OpenAI.ChatGPT-Desktop',
      packageFamilyName: 'OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0',
      installLocation: 'C:\\Program Files\\WindowsApps\\OpenAI.ChatGPT-Desktop_1.0.0_x64__2p2nqsd0c76g0',
      appId: 'ChatGPT',
      relativeExecutable: 'app\\ChatGPT.exe',
      executionAlias: ''
    },
    {
      packageName: 'OpenAI.Codex',
      packageFamilyName: 'OpenAI.Codex_2p2nqsd0c76g0',
      installLocation: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3_x64__2p2nqsd0c76g0',
      appId: 'App',
      relativeExecutable: 'app\\Codex.exe',
      executionAlias: 'CodexDesktop.exe'
    }
  ]);

  const targets = parseMsixDiscoveryOutput(raw, { localAppData: 'C:\\Users\\Alice\\AppData\\Local' });
  assert.equal(targets.length, 2);
  assert.equal(targets[0].packageName, 'OpenAI.Codex');
  assert.equal(targets[0].executablePath, 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3_x64__2p2nqsd0c76g0\\app\\Codex.exe');
  assert.equal(targets[0].exeName, 'Codex.exe');
  assert.equal(targets[0].executionAliasPath, path.join('C:\\Users\\Alice\\AppData\\Local', 'Microsoft', 'WindowsApps', 'CodexDesktop.exe'));
  assert.equal(targets[1].packageName, 'OpenAI.ChatGPT-Desktop');
  assert.equal(targets[1].executionAliasPath, undefined);
});

test('buildWindowsStartScript and buildWindowsTaskXml safely escape Unicode paths and quotes', () => {
  assert.equal(quoteWindowsArg('simple'), 'simple');
  assert.equal(quoteWindowsArg('C:\\Users\\高阳\\Codex Powertools\\supervisor.mjs'), '"C:\\Users\\高阳\\Codex Powertools\\supervisor.mjs"');
  assert.equal(quoteWindowsArg('a&b'), '"a&b"');

  const script = buildWindowsStartScript({
    nodePath: "C:\\Program Files\\nodejs\\node.exe",
    supervisorPath: "C:\\Users\\O'Brien\\AppData\\Local\\Codex Powertools\\supervisor.mjs",
    daemonArgs: ['--port', '0', '--home', 'C:\\Users\\高阳\\.codex']
  });
  assert.match(script, /Start-Process -FilePath \$nodePath -ArgumentList \$argLine -WindowStyle Hidden/);
  assert.match(script, /O''Brien/);
  assert.match(script, /--port 0 --home C:\\Users\\高阳\\\.codex/);

  const utf8Bom = encodeUtf8WithBom(script);
  assert.deepEqual([...utf8Bom.subarray(0, 3)], [0xEF, 0xBB, 0xBF]);

  const xml = buildWindowsTaskXml({
    startScriptPath: 'C:\\Users\\A&B\\AppData\\Local\\Codex Powertools\\start-agent.ps1',
    workingDirectory: 'C:\\Users\\A&B\\AppData\\Local\\Codex Powertools'
  });
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-16"\?>/);
  assert.match(xml, /<LogonType>InteractiveToken<\/LogonType>/);
  assert.match(xml, /<RunLevel>LeastPrivilege<\/RunLevel>/);
  assert.match(xml, /<ExecutionTimeLimit>PT0S<\/ExecutionTimeLimit>/);
  assert.match(xml, /<DisallowStartIfOnBatteries>false<\/DisallowStartIfOnBatteries>/);
  assert.match(xml, /<StopIfGoingOnBatteries>false<\/StopIfGoingOnBatteries>/);
  assert.match(xml, /<Hidden>true<\/Hidden>/);
  assert.match(xml, /A&amp;B/);

  const utf16Bom = encodeUtf16LeWithBom(xml);
  assert.deepEqual([...utf16Bom.subarray(0, 2)], [0xFF, 0xFE]);
  assert.equal(utf16Bom.subarray(2).toString('utf16le'), xml);
});

test('readActivePorts discovers Windows AppData and MSIX virtualized DevToolsActivePort files', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-win32-cdp-'));
  t.after(() => rm(home, { recursive: true, force: true }));

  const env = {
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local')
  };

  assert.equal(await readActivePort(home, { platform: 'win32', env }), undefined);

  const msixDir = path.join(env.LOCALAPPDATA, 'Packages', 'OpenAI.Codex_2p2nqsd0c76g0', 'LocalCache', 'Roaming', 'Codex');
  await mkdir(msixDir, { recursive: true });
  await writeFile(path.join(msixDir, 'DevToolsActivePort'), '51234\n/devtools/browser/msix\n');
  assert.equal(await readActivePort(home, { platform: 'win32', env }), '51234');

  const roamingDir = path.join(env.APPDATA, 'Codex');
  await mkdir(roamingDir, { recursive: true });
  await writeFile(path.join(roamingDir, 'DevToolsActivePort'), '52345\n/devtools/browser/roaming\n');

  const older = new Date('2026-11-01T00:00:00Z');
  const newer = new Date('2026-12-01T00:00:00Z');
  await utimes(path.join(roamingDir, 'DevToolsActivePort'), older, older);
  await utimes(path.join(msixDir, 'DevToolsActivePort'), newer, newer);

  assert.deepEqual(await readActivePorts(home, { platform: 'win32', env }), ['51234', '52345']);

  const resolved = await resolveCodexEndpoint(undefined, {
    homeDir: home,
    platform: 'win32',
    env,
    fetchImpl: async url => {
      if (url.includes(':51234/')) throw Error('ECONNREFUSED');
      return {
        ok: true,
        json: async () => [
          { type: 'page', url: 'app://-/codex', webSocketDebuggerUrl: 'ws://127.0.0.1:52345/devtools/page/1' }
        ]
      };
    }
  });
  assert.equal(resolved.port, '52345');
  assert.equal(resolved.targets.length, 1);
});

test('resolveStableNodePath unwraps Windows ephemeral fnm_multishells and Temp node paths', async () => {
  const map = new Map([
    ['C:\\Users\\Alice\\AppData\\Local\\Temp\\fnm_multishells\\1234_5678\\node.exe', 'C:\\Users\\Alice\\AppData\\Roaming\\fnm\\node-versions\\v22.15.0\\installation\\node.exe'],
    ['C:\\Program Files\\nodejs\\node.exe', 'C:\\Program Files\\nodejs\\node.exe']
  ]);
  const realpathImpl = async p => {
    if (!map.has(p)) throw Object.assign(Error('ENOENT'), { code: 'ENOENT' });
    return map.get(p);
  };

  assert.equal(
    await resolveStableNodePath('C:\\Users\\Alice\\AppData\\Local\\Temp\\fnm_multishells\\1234_5678\\node.exe', {
      realpathImpl,
      stableCandidates: []
    }),
    'C:\\Users\\Alice\\AppData\\Roaming\\fnm\\node-versions\\v22.15.0\\installation\\node.exe'
  );
  assert.equal(
    await resolveStableNodePath('C:\\Program Files\\nodejs\\node.exe', {
      realpathImpl,
      stableCandidates: []
    }),
    'C:\\Program Files\\nodejs\\node.exe'
  );
});

test('prepareInstall stages supervisor.mjs alongside launcher.mjs and runSupervisor respawns on clean exit', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codex-supervisor-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const activate = await prepareInstall(root, repo);
  await activate();

  const stagedSupervisor = await readFile(path.join(root, 'supervisor.mjs'), 'utf8');
  assert.match(stagedSupervisor, /runSupervisor/);

  // Exercise supervisor respawn loop with a lightweight fake launcher.
  const counterFile = path.join(root, 'runs.txt');
  const stopFile = path.join(root, 'stop.signal');
  const fakeLauncher = path.join(root, 'fake-launcher.mjs');
  await writeFile(fakeLauncher, [
    "import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';",
    `appendFileSync(${JSON.stringify(counterFile)}, 'run\\n');`,
    `const count = readFileSync(${JSON.stringify(counterFile)}, 'utf8').trim().split('\\n').length;`,
    "console.log('boot #' + count);",
    `if (count >= 2) writeFileSync(${JSON.stringify(stopFile)}, 'done');`,
    'process.exit(0);'
  ].join('\n'));

  await runSupervisor({
    root,
    launcherPath: fakeLauncher,
    logPath: path.join(root, 'logs', 'agent.log'),
    pidFile: path.join(root, 'supervisor.pid'),
    stopFile,
    daemonArgs: []
  });

  // Give filesystem handles a beat to flush if needed.
  await delay(20);
  const runs = (await readFile(counterFile, 'utf8')).trim().split('\n');
  assert.equal(runs.length, 2);
  const logText = await readFile(path.join(root, 'logs', 'agent.log'), 'utf8');
  assert.match(logText, /boot #1/);
  assert.match(logText, /boot #2/);
});
