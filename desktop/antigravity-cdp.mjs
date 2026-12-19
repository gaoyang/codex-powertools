import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { createPageListener, updatePage } from './cdp.mjs';
import { installAgyMentions } from './agy-mentions.mjs';
import { defaultHome } from './history.mjs';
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

export function createAntigravityBridge(home = defaultHome(), {
  discover = antigravityTargets, evaluate = updatePage, createListener = createPageListener, now = Date.now
} = {}) {
  const instance = randomUUID();
  const preference = path.join(home, 'codex-references', 'enabled.json');
  let available = false, enabled = false, closed = false, next = 0;
  let targets = [], pending;
  const snapshot = () => ({ available, enabled: available && enabled });
  const listen = createListener(function exchange(reply, expected) {
    const bridge = window[Symbol.for('codex-powertools.antigravity')];
    if (bridge?.instance === expected) return bridge.exchange(reply);
  }, async ({ token, id }) => {
    if (closed || !available || !enabled) return { token, error: true };
    const result = await codexReference(id, home);
    return { token, ...(closed || !available || !enabled ? { error: true } : result) };
  }, WebSocket, instance);
  const probe = '(' + mount.toString() + ')(' + JSON.stringify(instance);
  const remove = 'window[Symbol.for("codex-powertools.antigravity")]?.dispose()';

  async function syncPage({ webSocketDebuggerUrl: url }) {
    try {
      if (closed || !enabled) return;
      const ready = await evaluate(url, probe + ')') ||
        (!closed && enabled && await evaluate(url, probe + ',' + installAgyMentions.toString() + ')'));
      if (ready && !closed && enabled) listen(url);
      else if (ready && !enabled) await evaluate(url, remove);
    } catch { /* One window may close while other windows remain available. */ }
  }

  async function refresh() {
    try { targets = await discover(); } catch { targets = []; }
    available = targets.length > 0;
    if (closed || !available) return;
    const wasEnabled = enabled;
    // The daemon also runs without Codex. Keep the user's choice separate
    // from transient port availability and read it before mounting anything.
    try { enabled = (await readFile(preference, 'utf8')).trim() === 'true'; }
    catch (err) { enabled = err.code === 'ENOENT'; }
    if (enabled) await Promise.all(targets.map(syncPage));
    else if (wasEnabled) await detach(targets);
  }

  async function detach(pages) {
    await Promise.allSettled(pages.map(page => evaluate(page.webSocketDebuggerUrl, remove)));
  }

  return {
    snapshot,
    tick() {
      if (pending || closed || now() < next) return pending;
      next = now() + 4000;
      pending = refresh().finally(() => { pending = null; });
      return pending;
    },
    async setEnabled(value) {
      if (closed || typeof value !== 'boolean' || !available) return snapshot();
      try {
        await mkdir(path.dirname(preference), { recursive: true, mode: 0o700 });
        const temp = preference + '.' + randomUUID();
        await writeFile(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
        await rename(temp, preference);
      } catch { return { ...snapshot(), error: true }; }
      enabled = value;
      if (enabled) await Promise.all(targets.map(syncPage));
      else await detach(targets);
      return snapshot();
    },
    close() {
      closed = true;
      listen.close();
    }
  };
}
