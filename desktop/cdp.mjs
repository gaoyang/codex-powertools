import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

async function updatePage(url, expression) {
  const socket = new WebSocket(url);
  try {
    return await new Promise((resolve, reject) => {
      const abort = AbortSignal.timeout(5000);
      abort.onabort = () => reject(Error('页面调试连接超时'));
      socket.onclose = () => reject(Error('页面已关闭'));
      socket.onerror = () => reject(Error('无法连接页面调试端点'));
      socket.onopen = () => socket.send(JSON.stringify({
        id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true }
      }));
      socket.onmessage = ({ data }) => {
        const reply = JSON.parse(data);
        if (reply.id !== 1) return;
        if (reply.error || reply.result?.exceptionDetails) reject(Error('页面未能应用样式'));
        else resolve(reply.result.result.value);
      };
    });
  } finally {
    socket.close();
  }
}

export async function readActivePort(homeDir = homedir()) {
  const candidates = [
    path.join(homeDir, 'Library/Application Support/Codex/DevToolsActivePort'),
    path.join(homeDir, 'Library/Application Support/ChatGPT/DevToolsActivePort')
  ];
  for (const file of candidates) {
    try {
      const port = (await readFile(file, 'utf8')).split(/\r?\n/)[0]?.trim();
      if (port && /^\d+$/.test(port)) return port;
    } catch {}
  }
  return undefined;
}

export async function runOnCodexPages(port, pageFunction, argument, rendererHelpers = []) {
  if (port === undefined) {
    port = await readActivePort();
    if (!port) throw Error('没有找到默认配置的 CDP 端口。启动调试实例或用 --port 指定其端口。');
  }
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw Error('无效的端口');
  const host = '127.0.0.1:' + Number(port);
  const response = await fetch('http://' + host + '/json/list', { redirect: 'error', signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw Error('无法枚举桌面页面');
  const targets = (await response.json()).filter(t => t.type === 'page' && t.url.startsWith('app://-/'));
  if (!targets.length) throw Error('没有找到 Codex 桌面页面');
  const results = [];
  for (const target of targets) {
    const url = new URL(target.webSocketDebuggerUrl);
    if (url.protocol !== 'ws:' || url.host !== host || !url.pathname.startsWith('/devtools/page/')) throw Error('页面端点不匹配');
    const args = [JSON.stringify(argument), ...rendererHelpers.map(fn => fn.toString())];
    const expression = '(' + pageFunction.toString() + ')(' + args.join(',') + ')';
    results.push(await updatePage(url.href, expression));
  }
  return results;
}
