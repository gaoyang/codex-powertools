// Runs inside the Codex Electron renderer. Keep self-contained (no module-scope references).
export function installLiveQuota(enabled = true) {
  function windowInfo(w) {
    if (!w || typeof w !== 'object' || !Number.isFinite(w.used_percent)) return null;
    const minutes = Number.isFinite(w.window_minutes)
      ? w.window_minutes
      : Number.isFinite(w.limit_window_seconds)
        ? Math.round(w.limit_window_seconds / 60)
        : null;
    const resetsAt = Number.isFinite(w.reset_at)
      ? w.reset_at
      : Number.isFinite(w.resets_at)
        ? w.resets_at
        : null;
    return { used: w.used_percent, minutes, resetsAt };
  }

  function toSample(block, at, fallbackId) {
    if (!block || typeof block !== 'object') return null;
    const rl = block.rate_limit && typeof block.rate_limit === 'object' ? block.rate_limit : block;
    const primary = windowInfo(rl.primary_window ?? rl.primary);
    const secondary = windowInfo(rl.secondary_window ?? rl.secondary);
    if (!primary && !secondary) return null;
    const limitId = block.metered_feature || block.limit_id || block.limit_name || rl.limit_id || fallbackId || null;
    return { at, limitId, primary, secondary, live: true };
  }

  function extractFromQueries(queries) {
    if (!Array.isArray(queries) || !queries.length) return [];
    let activeAccountId = null;
    let activeUserId = null;
    for (const q of queries) {
      const key = q?.queryKey;
      if (Array.isArray(key) && key[0] === 'vscode' && key[1] === 'account-info'
        && q.state?.status === 'success' && q.state?.data && typeof q.state.data === 'object') {
        activeAccountId = q.state.data.accountId || null;
        activeUserId = q.state.data.userId || null;
        break;
      }
    }

    let best = null;
    for (const q of queries) {
      const key = q?.queryKey;
      if (!Array.isArray(key) || key[0] !== 'rate-limit-status' || key[1] === 'image-generation') continue;
      if (q.state?.status !== 'success') continue;
      const data = q.state?.data;
      if (!data || typeof data !== 'object') continue;
      const updatedMs = q.state?.dataUpdatedAt;
      if (!Number.isFinite(updatedMs) || updatedMs <= 0) continue;

      const at = new Date(updatedMs).toISOString();
      const byId = new Map();
      const addSample = sample => {
        if (!sample) return;
        const id = sample.limitId || 'codex';
        if (!byId.has(id)) byId.set(id, sample);
      };
      addSample(toSample(data.rate_limit, at, 'codex'));
      addSample(toSample(data.code_review_rate_limit, at, 'code_review'));
      if (Array.isArray(data.additional_rate_limits)) {
        for (const item of data.additional_rate_limits) {
          const extra = toSample(item, at, null);
          if (extra?.limitId) addSample(extra);
        }
      }
      if (!byId.size) continue;

      const matchesAccount = (!activeAccountId || data.account_id === activeAccountId || key.includes(activeAccountId))
        && (!activeUserId || data.user_id === activeUserId || key.includes(activeUserId));
      const candidate = { matchesAccount: Boolean((activeAccountId || activeUserId) && matchesAccount), updatedMs, samples: [...byId.values()] };
      if (!best
        || (candidate.matchesAccount && !best.matchesAccount)
        || (candidate.matchesAccount === best.matchesAccount && candidate.updatedMs > best.updatedMs)) {
        best = candidate;
      }
    }
    return best ? best.samples : [];
  }

  function merge(baseQuota, baseLimits, liveSamples) {
    const map = new Map();
    const ingest = (sample, preferOnTie) => {
      if (!sample || typeof sample !== 'object') return;
      const key = sample.limitId || 'codex';
      const existing = map.get(key);
      const nextTime = Date.parse(sample.at);
      const prevTime = existing ? Date.parse(existing.at) : Number.NEGATIVE_INFINITY;
      if (!existing || (Number.isFinite(nextTime) && (preferOnTie ? nextTime >= prevTime : nextTime > prevTime))) {
        map.set(key, sample);
      }
    };
    if (Array.isArray(baseLimits)) for (const sample of baseLimits) ingest(sample, false);
    if (baseQuota) ingest(baseQuota, false);
    if (Array.isArray(liveSamples)) for (const sample of liveSamples) ingest(sample, true);
    const limits = [...map.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    const quota = map.get('codex') || limits[0] || baseQuota || null;
    return { quota, limits };
  }

  function findQueryClient() {
    if (typeof document === 'undefined') return null;
    const roots = new Set();
    const byId = document.getElementById?.('root');
    if (byId) roots.add(byId);
    if (document.body?.firstElementChild) roots.add(document.body.firstElementChild);
    if (document.body?.children) {
      for (const child of document.body.children) roots.add(child);
    }
    const queue = [];
    for (const el of roots) {
      let keys;
      try { keys = Object.keys(el); } catch { continue; }
      for (const k of keys) {
        if (k.startsWith('__reactContainer') || k.startsWith('__reactFiber')) {
          const node = el[k];
          if (node) queue.push(node);
        }
      }
    }
    const seen = new Set();
    let head = 0;
    while (head < queue.length && seen.size < 2000) {
      const fiber = queue[head++];
      if (!fiber || seen.has(fiber)) continue;
      seen.add(fiber);
      const props = fiber.memoizedProps;
      if (props && typeof props === 'object') {
        if (props.client && typeof props.client.getQueryCache === 'function') return props.client;
        if (props.value && typeof props.value.getQueryCache === 'function') return props.value;
      }
      if (fiber.stateNode?.current && !seen.has(fiber.stateNode.current)) queue.push(fiber.stateNode.current);
      if (fiber.child && !seen.has(fiber.child)) queue.push(fiber.child);
      if (fiber.sibling && !seen.has(fiber.sibling)) queue.push(fiber.sibling);
    }
    return null;
  }

  let client = null;
  let unsubscribe = null;
  let samples = [];
  let signature = '';
  const listeners = new Set();

  function readFromClient() {
    if (!client) return false;
    let next = [];
    try {
      const queries = client.getQueryCache?.()?.getAll?.();
      next = extractFromQueries(queries);
    } catch {
      return false;
    }
    const nextSig = JSON.stringify(next);
    if (nextSig === signature) return false;
    signature = nextSig;
    samples = next;
    for (const fn of listeners) {
      try { fn(samples); } catch {}
    }
    return true;
  }

  function isRelevantQuery(query) {
    const key = query?.queryKey;
    if (!Array.isArray(key)) return false;
    return (key[0] === 'rate-limit-status' && key[1] !== 'image-generation')
      || (key[0] === 'vscode' && key[1] === 'account-info');
  }

  function sync(forceRead = false) {
    if (!enabled) return false;
    let newlyAttached = false;
    if (!client) {
      try { client = findQueryClient(); } catch { client = null; }
      if (!client) return false;
      newlyAttached = true;
      try {
        const cache = client.getQueryCache?.();
        if (typeof cache?.subscribe === 'function') {
          unsubscribe = cache.subscribe(event => {
            if (!event?.query || isRelevantQuery(event.query)) readFromClient();
          });
        }
      } catch {}
    }
    return (newlyAttached || forceRead) ? readFromClient() : false;
  }

  sync(true);

  return {
    cycleAccount() {
      const queries = client?.getQueryCache()?.getAll() ?? [];
      const info = queries.find(q => q.queryKey?.[0] === 'vscode' && q.queryKey[1] === 'account-info'
        && q.state?.status === 'success')?.state.data;
      if (!info?.accountId || !info?.userId) return null;
      const query = queries.filter(q => {
        const key = q.queryKey, data = q.state?.data;
        return key?.[0] === 'rate-limit-status' && key[1] !== 'image-generation'
          && q.state.status === 'success' && data
          && (data.account_id ?? (key.includes(info.accountId) && info.accountId)) === info.accountId
          && (data.user_id ?? (key.includes(info.userId) && info.userId)) === info.userId;
      }).sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0];
      const sample = toSample(query?.state.data.rate_limit, '', 'codex');
      const five = [sample?.primary, sample?.secondary].find(w => w?.minutes === 300);
      return { accountId: info.accountId, userId: info.userId, five };
    },
    get samples() { return samples; },
    merge,
    extractFromQueries,
    sync,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    dispose() {
      try { unsubscribe?.(); } catch {}
      unsubscribe = null;
      client = null;
      listeners.clear();
    }
  };
}
