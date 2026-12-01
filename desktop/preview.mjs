// Launch the tested macOS client with its own Electron profile, then attach the normal watcher.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { startPreviewResponses } from './preview-responses.mjs';

async function preview() {
  const { values } = parseArgs({ options:{
    home:{ type:'string' }, offline:{ type:'boolean' },
    'local-model':{ type:'string' }, 'local-url':{ type:'string' }
  } });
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
    await launchPreview(profile, codex, values.home || (fixture || localUrl ? codex : undefined));
  } finally {
    fixture?.server.close();
  }
}

async function launchPreview(profile, codex, reportHome) {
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
    console.log('测试配置目录',path.dirname(profile));
    watcher = spawn(process.execPath,[fileURLToPath(new URL('./sidebar.mjs',import.meta.url)),'--watch','--port',port,
      ...(reportHome ? ['--home',reportHome] : [])],{stdio:'inherit'});
    await new Promise((resolve,reject) => {
      watcher.once('error',reject);
      watcher.once('exit',code => code ? reject(Error('面板进程已退出')) : resolve());
    });
  }
  try { await Promise.race([attach(), done]); }
  finally { stop(); }
}
preview().catch(err => { console.error(err.message); process.exitCode = 1; });
