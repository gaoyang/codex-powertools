import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

function formatEvalError(reply) {
  const detail = reply.error?.message
    || reply.result?.exceptionDetails?.exception?.description
    || reply.result?.exceptionDetails?.text;
  return detail ? '页面脚本执行失败：' + detail : '页面脚本执行失败';
}

async function updatePage(url, expression) {
  const socket = new WebSocket(url);
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error('页面调试连接超时')), 5000);
      socket.onclose = () => reject(Error('页面已关闭'));
      socket.onerror = () => reject(Error('无法连接页面调试端点'));
      socket.onopen = () => socket.send(JSON.stringify({
        id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true }
      }));
      socket.onmessage = ({ data }) => {
        let reply;
        try { reply = JSON.parse(data); }
        catch { reject(Error('无法解析页面调试响应')); return; }
        if (reply.id !== 1) return;
        if (reply.error || reply.result?.exceptionDetails) reject(Error(formatEvalError(reply)));
        else resolve(reply.result?.result?.value);
      };
    });
  } finally {
    clearTimeout(timer);
    socket.close();
  }
}

export async function readActivePorts(homeDir = homedir()) {
  const candidates = [
    path.join(homeDir, 'Library/Application Support/Codex/DevToolsActivePort'),
    path.join(homeDir, 'Library/Application Support/ChatGPT/DevToolsActivePort')
  ];
  const found = [];
  for (const [priority, file] of candidates.entries()) {
    try {
      const [content, info] = await Promise.all([readFile(file, 'utf8'), stat(file)]);
      const port = content.split(/\r?\n/)[0]?.trim();
      if (port && /^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65535) {
        found.push({ port, mtimeMs: info.mtimeMs, priority });
      }
    } catch {}
  }
  found.sort((a, b) => b.mtimeMs - a.mtimeMs || a.priority - b.priority);
  return [...new Set(found.map(item => item.port))];
}

export async function readActivePort(homeDir = homedir()) {
  return (await readActivePorts(homeDir))[0];
}

export async function listCodexTargets(port, fetchImpl = fetch) {
  if (!/^\d+$/.test(String(port)) || Number(port) < 1 || Number(port) > 65535) throw Error('无效的端口');
  const host = '127.0.0.1:' + Number(port);
  const response = await fetchImpl('http://' + host + '/json/list', { redirect: 'error', signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw Error('无法枚举桌面页面');
  const pages = await response.json();
  if (!Array.isArray(pages)) throw Error('无法枚举桌面页面');
  const targets = pages.filter(t => t && t.type === 'page'
    && typeof t.url === 'string' && t.url.startsWith('app://-/')
    && typeof t.webSocketDebuggerUrl === 'string');
  return { host, targets };
}

export async function resolveCodexEndpoint(port, { homeDir = homedir(), fetchImpl = fetch } = {}) {
  const ports = port === undefined ? await readActivePorts(homeDir) : [port];
  if (!ports.length) throw Error('没有找到默认配置的 CDP 端口。启动调试实例或用 --port 指定其端口。');
  let lastError;
  for (const candidate of ports) {
    try {
      const { host, targets } = await listCodexTargets(candidate, fetchImpl);
      if (targets.length) return { port: String(Number(candidate)), host, targets };
      lastError = Error('没有找到 Codex 桌面页面');
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export async function runOnCodexPages(port, pageFunction, argument, rendererHelpers = []) {
  const { host, targets } = await resolveCodexEndpoint(port);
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
