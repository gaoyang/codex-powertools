import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { DEFAULT_APP_PATH, listCodexProcesses, relaunchCodexProcess, runDaemon } from './daemon.mjs';
import { createUpdates } from './updates.mjs';

export async function start({ root, store, health }) {
  const { values } = parseArgs({ options: { app: { type: 'string' }, home: { type: 'string' }, port: { type: 'string' } } });
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
  const updates = createUpdates({ root, store, version, restart: () => process.exit(0) });
  const { restartPid } = store.read();
  if (restartPid) {
    store.save({ restartPid: null });
    const app = values.app ?? (process.platform === 'darwin' ? DEFAULT_APP_PATH : undefined);
    if ((await listCodexProcesses(app)).some(p => p.pid === restartPid)) {
      if (!await relaunchCodexProcess(restartPid, app, values.port)) throw Error('等待 Codex 退出超时');
    }
  }
  await runDaemon({ ...values, updates, health(phase) {
    if (phase === 'attached' && store.read().previous) updates.applied();
    health(phase);
  } });
}
