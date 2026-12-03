import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { maxBytes, newer, stage, verifyRelease } from './release-format.mjs';

const upstream = 'https://github.com/gaoyang/codex-powertools/releases';
const day = 86400000;

async function get(url, limit, optional = false) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (optional && response.status === 404) return null;
  if (!response.ok) throw Error('更新服务返回 HTTP ' + response.status);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw Error('更新文件超过大小限制');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parseNotes(body) {
  if (typeof body !== 'string' || !body.trim()) return;
  const sections = {};
  let locale;
  let fence;
  for (const line of body.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    const heading = !fence && /^##\s+(中文更新说明|English Release Notes)\s*$/i.exec(line);
    if (heading) {
      locale = heading[1] === '中文更新说明' ? 'zh-CN' : 'en';
      sections[locale] ??= [];
      continue;
    }
    if (locale) sections[locale].push(line);
    if (marker && !fence) fence = marker;
    else if (marker && marker.startsWith(fence) && line.trim() === marker) fence = undefined;
  }
  if (!Object.keys(sections).length) return { default: body.trim() };
  return Object.fromEntries(Object.entries(sections).map(([key, lines]) =>
    [key, lines.join('\n').trim().replace(/(?:^|\n)(?:---|\* \* \*)$/, '').trim()]));
}

export function createUpdates({ root, store, version, restart, download = get, now = Date.now }) {
  const initial = store.read();
  let candidate = initial.available && newer(initial.available.version, version) ? initial.available : undefined;
  let busy = false;
  let message = initial.notice || (initial.staged ? '更新已就绪' : candidate ? '有新版本可用' : '');
  let messageKey = initial.notice ? undefined : (initial.staged ? 'ready' : candidate ? 'available' : undefined);
  let pid;
  let nextCheck = Math.max(now() + 30000, (store.read().lastCheck || 0) + day);

  function setStatus(text, key) {
    message = text;
    messageKey = key;
  }

  async function check() {
    setStatus('正在检查更新…', 'checking');
    const bytes = await download(upstream + '/latest/download/release.json', 65536, true);
    const previousCandidate = candidate;
    candidate = undefined;
    if (bytes) {
      const keyPath = path.join(root, 'release.pub');
      let key;
      try { key = await readFile(keyPath); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      // Pre-release source installs bootstrap the key from the maintainer's repository.
      const trustedKey = key ?? await download('https://raw.githubusercontent.com/gaoyang/codex-powertools/HEAD/release.pub', 4096);
      const release = verifyRelease(JSON.parse(bytes), trustedKey);
      if (!key) await writeFile(keyPath, trustedKey, { flag: 'wx' });
      if (newer(release.version, version)) {
        const tag = 'v' + release.version;
        let localizedNotes = previousCandidate?.version === release.version ? previousCandidate.localizedNotes : undefined;
        try {
          const metadata = JSON.parse(await download('https://api.github.com/repos/gaoyang/codex-powertools/releases/tags/' + tag, 512 * 1024));
          if (metadata.tag_name === tag) localizedNotes = parseNotes(metadata.body);
        } catch { /* Keep the signed summary available when GitHub is unreachable. */ }
        candidate = { ...release, localizedNotes };
      }
    }
    store.save({ lastCheck: now(), available: candidate ?? null });
    nextCheck = now() + day;
    if (candidate) setStatus('有新版本可用', 'available');
    else if (bytes) setStatus('已是最新版本', 'upToDate');
    else setStatus('暂无公开更新', 'noReleases');
    if (candidate && !store.read().deferred && store.read().auto !== false && store.read().staged?.version !== candidate.version) await fetchPackage();
  }
  async function fetchPackage() {
    const release = candidate;
    setStatus('正在下载并校验…', 'downloading');
    const bytes = await download(upstream + '/download/v' + release.version + '/powertools.json', Math.min(maxBytes, release.bytes));
    const active = await stage(root, bytes, release);
    store.save({ staged: { ...release, active }, deferred: false });
    setStatus('更新已就绪', 'ready');
  }
  function apply(restartPid = null) {
    const { staged, active } = store.read();
    store.save({ active: staged.active, previous: active, started: false, staged: null, available: null,
      deferred: false, restartPid, notice: '正在验证新版挂载' });
    restart();
  }
  function snapshot() {
    const s = store.read();
    const release = !s.deferred && candidate && (!s.staged || newer(candidate.version, s.staged.version)) ? candidate : s.staged;
    const ready = release && release === s.staged;
    const activeKey = s.previous ? 'validating' : messageKey;
    return { version, auto: s.auto !== false, busy, message: s.previous ? '等待新版挂载验证' : message,
      ...(activeKey ? { messageKey: activeKey } : {}),
      target: release?.version, notes: release?.notes, localizedNotes: (candidate?.version === release?.version ? candidate?.localizedNotes : undefined) ?? release?.localizedNotes, size: release?.bytes, activation: release?.activation,
      ready: Boolean(ready), deferred: Boolean(s.deferred), trial: Boolean(s.previous) };
  }
  async function action(command, target) {
    if (busy || store.read().previous) return;
    busy = true;
    try {
      const s = snapshot();
      if (command === 'check') await check();
      else if (command === 'auto' || command === 'ask') {
        store.save({ auto: command === 'auto' });
        if (command === 'auto' && candidate && !s.ready) await fetchPackage();
      } else if (target && target === s.target) {
        if (command === 'download' && candidate && !s.ready) await fetchPackage();
        if (command === 'apply' && s.ready && s.activation === 'reload') apply();
        if (command === 'defer' && s.ready && s.activation === 'restart') {
          store.save({ deferred: true });
          setStatus('退出 Codex 后将应用更新', 'deferred');
        }
        if (command === 'restart' && s.ready && s.activation === 'restart' && pid) apply(pid);
      }
    } catch (error) {
      setStatus(error.message, undefined);
      console.error('软件更新：' + message);
      nextCheck = now() + 3600000;
    } finally { busy = false; }
  }
  function tick(decision) {
    pid = decision.action === 'attach' ? decision.pid : null;
    const state = store.read();
    if (busy || state.previous) return;
    if (decision.action === 'idle' && state.deferred && state.staged) apply();
    else if (now() >= nextCheck) void action('check');
  }
  return { snapshot, action, tick, applied() { setStatus('更新已应用', 'applied'); } };
}
