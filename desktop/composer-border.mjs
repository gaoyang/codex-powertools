// Only the local Codex application renderer receives this fixed stylesheet.
import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

function updateBorder(remove) {
  const id = 'codex-powertools-composer-border';
  const root = '[data-codex-composer-root]';
  const editor = ':is([contenteditable="true"], textarea)';
  const frame = '[data-composer-input]';
  const selector = [
    root + ' ' + frame + ':has(' + editor + ')',
    root + ':not(:has(' + frame + ')) ' + editor
  ].join(', ');
  let style = document.getElementById(id);
  if (remove) {
    style?.remove();
    return { removed: Boolean(style) };
  }
  if (!style) {
    style = document.createElement('style');
    style.id = id;
    document.head.append(style);
  }
  style.textContent = selector + ' { outline: 3px solid #00d4ff !important; outline-offset: -3px !important; }';
  const visible = [...document.querySelectorAll(selector)].filter(el => el.checkVisibility() && el.getBoundingClientRect().width > 0);
  return { visible: visible.length, outlined: visible.filter(el => {
    const css = getComputedStyle(el);
    return css.outlineColor === 'rgb(0, 212, 255)' && css.outlineWidth === '3px' && css.outlineStyle === 'solid';
  }).length };
}

async function updatePage(url, remove) {
  const socket = new WebSocket(url);
  const expression = '(' + updateBorder.toString() + ')(' + JSON.stringify(remove) + ')';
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

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, remove: { type: 'boolean' } } });
  let port = values.port;
  if (port === undefined) {
    const file = path.join(homedir(), 'Library/Application Support/Codex/DevToolsActivePort');
    try { port = (await readFile(file, 'utf8')).split(/\r?\n/)[0]; }
    catch { throw Error('没有找到默认配置的 CDP 端口。启动调试实例或用 --port 指定其端口。'); }
  }
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw Error('无效的端口');
  const host = '127.0.0.1:' + Number(port);
  const response = await fetch('http://' + host + '/json/list', { redirect: 'error', signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw Error('无法枚举桌面页面');
  const targets = (await response.json()).filter(t => t.type === 'page' && t.url.startsWith('app://-/'));
  if (!targets.length) throw Error('没有找到 Codex 桌面页面');
  for (const target of targets) {
    const url = new URL(target.webSocketDebuggerUrl);
    if (url.protocol !== 'ws:' || url.host !== host || !url.pathname.startsWith('/devtools/page/')) throw Error('页面端点不匹配');
    const result = await updatePage(url.href, Boolean(values.remove));
    if (values.remove) console.log(result.removed ? '已移除边框' : '页面上没有实验样式');
    else if (result.visible === 0) console.log('样式已就绪，当前页面尚无可见 Codex 输入框');
    else if (result.outlined !== result.visible) throw Error('已找到输入框，但未能确认边框颜色');
    else console.log('已验证亮青色 3px 边框，可见输入区域数量：' + result.outlined);
  }
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
