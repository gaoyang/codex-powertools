// Launch the tested macOS client with its own Electron profile, then attach the normal watcher.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';

async function preview() {
  const { values } = parseArgs({ options:{ home:{ type:'string' } } });
  if (process.platform !== 'darwin') throw Error('自动启动测试窗口目前支持 macOS。其他平台可使用 npm run desktop -- --port 端口。');
  const dir = await mkdtemp(path.join(tmpdir(),'codex-powertools-'));
  const profile = path.join(dir,'profile'), codex = path.join(dir,'codex');
  await Promise.all([mkdir(profile), mkdir(codex)]);
  const app = spawn('/Applications/ChatGPT.app/Contents/MacOS/ChatGPT', [
    '--user-data-dir='+profile,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'
  ], { env:{ ...process.env,CODEX_HOME:codex,CODEX_ELECTRON_USER_DATA_PATH:profile }, stdio:'ignore' });
  let watcher;
  const stop = () => { watcher?.kill(); app.kill(); };
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  const done = new Promise((resolve,reject) => {
    app.once('error',reject);
    app.once('exit',resolve);
  });
  async function attach() {
    let port;
    for (let i = 0; i < 160 && app.exitCode === null && !app.killed; i++) {
      try { [port] = (await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/); }
      catch (err) { if (err.code !== 'ENOENT') throw err; }
      if (port) break;
      await delay(250);
    }
    if (app.killed || app.exitCode !== null) return;
    if (!port) throw Error('测试窗口未在 40 秒内建立本机调试端口');
    console.log('测试配置目录',dir);
    watcher = spawn(process.execPath,[fileURLToPath(new URL('./sidebar.mjs',import.meta.url)),'--watch','--port',port,
      ...(values.home ? ['--home',values.home] : [])],{stdio:'inherit'});
    await new Promise((resolve,reject) => {
      watcher.once('error',reject);
      watcher.once('exit',code => code ? reject(Error('面板进程已退出')) : resolve());
    });
  }
  try { await Promise.race([attach(), done]); }
  finally { stop(); }
}
preview().catch(err => { console.error(err.message); process.exitCode = 1; });
