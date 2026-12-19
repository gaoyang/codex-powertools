import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { createPageListener, updatePage } from './cdp.mjs';
import { installAgyMentions } from './agy-mentions.mjs';
import { codexReference } from './codex-references.mjs';

function activePortFile() {
  const base = process.platform === 'darwin' ? path.join(homedir(), 'Library/Application Support')
    : process.platform === 'win32' ? process.env.APPDATA || path.join(homedir(), 'AppData/Roaming')
    : process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config');
  return path.join(base, 'Antigravity', 'DevToolsActivePort');
}

// Only attach to the running desktop client. Do not probe arbitrary ports,
// embedded browser tabs, or unrelated processes that reused a stale port.
export async function antigravityTargets(file = activePortFile(), fetchImpl = fetch) {
  const [port, browser] = (await readFile(file, 'utf8')).trim().split(/\r?\n/);
  if (!/^[1-9]\d{0,4}$/.test(port) || +port > 65535 || !/^\/devtools\/browser\/[\w-]+$/.test(browser)) return [];
  const host = '127.0.0.1:' + port;
  async function get(endpoint) {
    const res = await fetchImpl('http://' + host + '/json/' + endpoint, { redirect: 'error', signal: AbortSignal.timeout(1500) });
    if (!res.ok) throw Error('CDP unavailable');
    return res.json();
  }
  const version = await get('version');
  if (!/\bAntigravity\//i.test(version['User-Agent']) || version.webSocketDebuggerUrl !== 'ws://' + host + browser) return [];
  return (await get('list')).filter(page => page.type === 'page' &&
    /^http:\/\/127\.0\.0\.1:\d+\//.test(page.url) && /^[\w-]+$/.test(page.id) &&
    page.webSocketDebuggerUrl === 'ws://' + host + '/devtools/page/' + page.id);
}

function mount(instance, install) {
  if (!window.electronNative || !/^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin) ||
      !Array.from(document.scripts).some(script => script.src.split('?')[0] === location.origin + '/main.js')) return false;
  const key = Symbol.for('codex-powertools.antigravity');
  const previous = window[key];
  if (previous?.instance === instance) {
    previous.renew();
    return true;
  }
  if (!install || !Array.from(document.querySelectorAll('[data-lexical-editor]'))
    .some(editor => editor.__lexicalEditor?._nodes?.has('contextScopeItemMention'))) return false;
  previous?.dispose();
  const mentions = install({ locale: document.documentElement.lang || navigator.language }, true);
  let timeout;
  const api = window[key] = {
    instance, exchange: mentions.exchange,
    renew() {
      clearTimeout(timeout);
      timeout = setTimeout(api.dispose, 30000);
    },
    dispose() {
      clearTimeout(timeout);
      mentions.dispose();
      if (window[key] === api) delete window[key];
    }
  };
  api.renew();
  mentions.setEnabled(true);
  return true;
}

export function createAntigravityBridge(home) {
  const instance = randomUUID();
  const listen = createPageListener(function exchange(reply, expected) {
    const bridge = window[Symbol.for('codex-powertools.antigravity')];
    if (bridge?.instance === expected) return bridge.exchange(reply);
  }, async ({ token, id }) => ({ token, ...await codexReference(id, home) }), WebSocket, instance);
  const probe = '(' + mount.toString() + ')(' + JSON.stringify(instance);
  let pending = false, closed = false, next = 0;
  return {
    async tick() {
      if (pending || closed || Date.now() < next) return;
      pending = true;
      next = Date.now() + 4000;
      try {
        const targets = await antigravityTargets();
        for (const { webSocketDebuggerUrl: url } of targets) {
          if (closed) break;
          try {
            const ready = await updatePage(url, probe + ')') ||
              (!closed && await updatePage(url, probe + ',' + installAgyMentions.toString() + ')'));
            if (ready && !closed) listen(url);
          } catch { /* One window may close while other windows remain available. */ }
        }
      } catch { /* Missing client, closed port, or navigation. Retry on the next tick. */ }
      finally { pending = false; }
    },
    close() {
      closed = true;
      listen.close();
    }
  };
}
