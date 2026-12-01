// Launch the tested macOS client with its own Electron profile, then attach the normal watcher.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { startPreviewResponses } from './preview-responses.mjs';

async function preview() {
  const { values } = parseArgs({ options:{
    home:{ type:'string' }, offline:{ type:'boolean' }, port:{ type:'string' },
    'local-model':{ type:'string' }, 'local-url':{ type:'string' }
  } });
  const port = Number(values.port ?? 0);
  if (values.port !== undefined && (!/^\d+$/.test(values.port) || port < 1 || port > 65535)) {
    throw Error('--port 必须是 1 到 65535 之间的整数。');
  }
  const model = values['local-model'];
  const baseUrl = values['local-url'];
  if (values.offline && (model !== undefined || baseUrl !== undefined)) {
    throw Error('--offline 与 --local-model、--local-url 不能同时使用。');
  }
  let localUrl;
  if (model !== undefined || baseUrl !== undefined) {
    if (!model?.trim() || !baseUrl) throw Error('请同时指定 --local-model 模型名和 --local-url 本地接口地址。');
    if (/[\x00-\x1f\x7f]/.test(model)) throw Error('--local-model 不能包含控制字符。');
    localUrl = URL.canParse(baseUrl) ? new URL(baseUrl) : null;
    if (!localUrl || !['http:', 'https:'].includes(localUrl.protocol) ||
        !['127.0.0.1', 'localhost', '[::1]'].includes(localUrl.hostname) ||
        localUrl.username || localUrl.password || localUrl.search || localUrl.hash) {
      throw Error('--local-url 必须是本机回环地址，例如 http://127.0.0.1:11434/v1。');
    }
  }
  if (process.platform !== 'darwin') throw Error('自动启动测试窗口目前支持 macOS。其他平台可使用 npm run desktop -- --port 端口。');
  if (port) await checkPort(port);
  const dir = await mkdtemp(path.join(tmpdir(),'codex-powertools-'));
  const profile = path.join(dir,'profile'), codex = path.join(dir,'codex');
  await Promise.all([mkdir(profile), mkdir(codex)]);
  const fixture = values.offline ? await startPreviewResponses() : undefined;
  try {
    if (fixture || localUrl) {
      const previewModel = fixture?.model ?? model;
      const catalogPath = path.join(codex, 'models.json');
      await writeFile(catalogPath, JSON.stringify({ models: [{
        slug: previewModel,
        display_name: fixture ? 'Powertools 本地测试' : previewModel,
        base_instructions: 'Help the user with coding tasks in the local Codex preview.',
        supported_reasoning_levels: [],
        shell_type: 'shell_command',
        visibility: 'list',
        supported_in_api: true,
        priority: 0,
        support_verbosity: false,
        truncation_policy: { mode: 'tokens', limit: 10000 },
        experimental_supported_tools: []
      }] }));
      await writeFile(path.join(codex, 'config.toml'), [
        `model = ${JSON.stringify(previewModel)}`,
        `model_catalog_json = ${JSON.stringify(catalogPath)}`,
        'model_provider = "local-preview"',
        'web_search = "disabled"',
        '[model_providers.local-preview]',
        'name = "Local Preview"',
        `base_url = ${JSON.stringify(fixture?.url ?? localUrl.href.replace(/\/+$/, ''))}`,
        'wire_api = "responses"',
        'requires_openai_auth = false',
        ''
      ].join('\n'));
    }
    await launchPreview(profile, codex, values.home, Boolean(fixture || localUrl), port);
  } finally {
    fixture?.server.close();
  }
}

async function checkPort(port) {
  const probe = createServer().listen(port, '127.0.0.1');
  try { await once(probe, 'listening'); }
  catch (err) {
    if (err.code === 'EADDRINUSE') throw portInUse(port);
    throw err;
  }
  await new Promise((resolve, reject) => probe.close(err => err ? reject(err) : resolve()));
}

function portInUse(port) {
  return Error('CDP 端口 ' + port + ' 已被占用。省略 --port 可自动分配空闲端口，也可以指定其他端口。');
}

async function launchPreview(profile, codex, reportHome, offline, requestedPort) {
  const app = spawn('/Applications/ChatGPT.app/Contents/MacOS/ChatGPT', [
    '--user-data-dir='+profile,'--remote-debugging-address=127.0.0.1','--remote-debugging-port='+requestedPort
  ], { env:{ ...process.env,CODEX_HOME:codex,CODEX_ELECTRON_USER_DATA_PATH:profile }, stdio:['ignore','ignore','pipe'] });
  let watcher;
  let stopping = false;
  const stop = () => { stopping = true; watcher?.kill(); app.kill(); };
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  const done = new Promise((resolve,reject) => {
    app.once('error',err => reject(Error('无法启动 macOS Codex 应用：' + err.message)));
    app.once('exit',(code, signal) => resolve({ code, signal }));
  });
  const lines = createInterface({ input: app.stderr });
  const ready = new Promise((resolve, reject) => {
    // Use the endpoint announced by this child, even if another process races to bind the port.
    lines.on('line', line => {
      const match = line.match(/^DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\/devtools\/browser\//);
      if (match) resolve(Number(match[1]));
      if (requestedPort && /bind\(\) failed: Address already in use/i.test(line)) reject(portInUse(requestedPort));
    });
  });
  try {
    const port = await Promise.race([
      ready,
      done.then(({ code, signal }) => {
        if (stopping) return;
        throw Error('Codex 在调试端口就绪前退出（' + (signal || '退出码 ' + code) + '）。');
      }),
      delay(40000, null, { ref:false })
    ]);
    if (stopping) return;
    if (!port) throw Error('等待 Codex 建立本机调试端口超时（40 秒）。');
    if (requestedPort && port !== requestedPort) throw Error('测试窗口报告的 CDP 端口与 --port 不符。');
    console.log('测试配置目录',path.dirname(profile));
    console.log('CDP 端口', '127.0.0.1:' + port);
    watcher = spawn(process.execPath,[fileURLToPath(new URL('./sidebar.mjs',import.meta.url)),'--watch','--port',String(port),
      '--preview-home',codex, ...(offline ? ['--offline'] : []),
      ...(reportHome ? ['--home',reportHome] : [])],{stdio:'inherit'});
    await Promise.race([done, new Promise((resolve,reject) => {
      watcher.once('error',reject);
      watcher.once('exit',code => code && !stopping ? reject(Error('面板进程已退出')) : resolve());
    })]);
  } finally {
    stop();
    process.removeListener('SIGINT',stop);
    process.removeListener('SIGTERM',stop);
    lines.close();
  }
}
preview().catch(err => { console.error(err.message); process.exitCode = 1; });
