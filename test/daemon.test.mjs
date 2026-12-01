import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildLaunchAgentPlist } from '../desktop/agent.mjs';
import { readActivePort } from '../desktop/cdp.mjs';
import { decideDaemonAction, findCodexProcesses, parseEtimeSeconds } from '../desktop/daemon.mjs';

test('parseEtimeSeconds handles mm:ss, hh:mm:ss and dd-hh:mm:ss formats', () => {
  assert.equal(parseEtimeSeconds('00:05'), 5);
  assert.equal(parseEtimeSeconds('01:30'), 90);
  assert.equal(parseEtimeSeconds('02:03:04'), 7384);
  assert.equal(parseEtimeSeconds('1-02:03:04'), 93784);
  assert.equal(parseEtimeSeconds('invalid'), Number.POSITIVE_INFINITY);
});

test('findCodexProcesses matches main app only and ignores helpers and preview profiles', () => {
  const psOutput = [
    '  101 00:03 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT',
    '  102 00:03 /Applications/ChatGPT.app/Contents/Frameworks/ChatGPT Helper (Renderer).app/Contents/MacOS/ChatGPT Helper (Renderer)',
    '  103 00:02 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT --user-data-dir=/tmp/preview --remote-debugging-port=9222',
    '  104 00:10 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT --remote-debugging-address=127.0.0.1 --remote-debugging-port=0',
    '  105 00:12 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT --remote-debugging-port=9222'
  ].join('\n');

  const procs = findCodexProcesses(psOutput);
  assert.deepEqual(
    procs.map(p => ({ pid: p.pid, hasCdp: p.hasCdp, cdpPort: p.cdpPort, elapsed: p.elapsedSeconds })),
    [
      { pid: 101, hasCdp: false, cdpPort: undefined, elapsed: 3 },
      { pid: 104, hasCdp: true, cdpPort: '0', elapsed: 10 },
      { pid: 105, hasCdp: true, cdpPort: '9222', elapsed: 12 }
    ]
  );
});

test('decideDaemonAction protects existing sessions and relaunches fresh plain launches with cooldown', () => {
  const state = { ignoredPids: new Set([200]), handledPids: new Set(), lastRelaunchAt: 0 };

  assert.deepEqual(decideDaemonAction([], state, { now: 1000 }), { action: 'idle' });

  // Existing session snapshotted at startup must never be killed.
  assert.deepEqual(
    decideDaemonAction([{ pid: 200, hasCdp: false, elapsedSeconds: 2 }], state, { now: 1000 }),
    { action: 'wait_restart', pid: 200, reason: 'existing' }
  );

  // Stale session running longer than threshold must not be killed.
  assert.deepEqual(
    decideDaemonAction([{ pid: 201, hasCdp: false, elapsedSeconds: 45 }], state, { now: 1000 }),
    { action: 'wait_restart', pid: 201, reason: 'stale' }
  );

  // Fresh launch triggers seamless relaunch.
  assert.deepEqual(
    decideDaemonAction([{ pid: 202, hasCdp: false, elapsedSeconds: 2 }], state, { now: 50000 }),
    { action: 'relaunch', pid: 202 }
  );

  // Cooldown prevents rapid relaunch loops.
  state.lastRelaunchAt = 50000;
  assert.deepEqual(
    decideDaemonAction([{ pid: 203, hasCdp: false, elapsedSeconds: 1 }], state, { now: 52000 }),
    { action: 'wait_restart', pid: 203, reason: 'cooldown' }
  );

  // Random port 0 resolves via DevToolsActivePort (undefined), explicit port passes through.
  assert.deepEqual(
    decideDaemonAction([{ pid: 204, hasCdp: true, cdpPort: '0', elapsedSeconds: 4 }], state, { now: 55000 }),
    { action: 'attach', pid: 204, port: undefined }
  );
  assert.deepEqual(
    decideDaemonAction([{ pid: 205, hasCdp: true, cdpPort: '9222', elapsedSeconds: 4 }], state, { now: 55000 }),
    { action: 'attach', pid: 205, port: '9222' }
  );
});

test('buildLaunchAgentPlist emits valid escaped LaunchAgent XML', () => {
  const plist = buildLaunchAgentPlist({
    label: 'com.codex-powertools.agent',
    nodePath: '/opt/homebrew/bin/node',
    daemonPath: '/Users/a&b/codex-powertools/desktop/daemon.mjs',
    daemonArgs: ['--port', '0'],
    logPath: "/Users/a&b/Library/Logs/codex-powertools/agent's.log"
  });
  assert.match(plist, /<string>com\.codex-powertools\.agent<\/string>/);
  assert.match(plist, /<string>\/Users\/a&amp;b\/codex-powertools\/desktop\/daemon\.mjs<\/string>/);
  assert.match(plist, /<string>--port<\/string>\n    <string>0<\/string>/);
  assert.match(plist, /<string>\/Users\/a&amp;b\/Library\/Logs\/codex-powertools\/agent&apos;s\.log<\/string>/);
  assert.match(plist, /<key>RunAtLoad<\/key>\n  <true\/>/);
  assert.match(plist, /<key>ProcessType<\/key>\n  <string>Background<\/string>/);
});

test('readActivePort prefers Codex DevToolsActivePort and falls back to ChatGPT', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-cdp-port-'));
  t.after(() => rm(home, { recursive: true, force: true }));

  assert.equal(await readActivePort(home), undefined);

  const chatgptDir = path.join(home, 'Library/Application Support/ChatGPT');
  await mkdir(chatgptDir, { recursive: true });
  await writeFile(path.join(chatgptDir, 'DevToolsActivePort'), '54321\n/devtools/browser/abc\n');
  assert.equal(await readActivePort(home), '54321');

  const codexDir = path.join(home, 'Library/Application Support/Codex');
  await mkdir(codexDir, { recursive: true });
  await writeFile(path.join(codexDir, 'DevToolsActivePort'), '61234\n/devtools/browser/def\n');
  assert.equal(await readActivePort(home), '61234');
});
