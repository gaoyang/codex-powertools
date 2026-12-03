import assert from 'node:assert/strict';
import test from 'node:test';
import { MESSAGES, installI18n } from '../desktop/i18n.mjs';
import { installLiveQuota } from '../desktop/live-quota.mjs';
import { installRecords } from '../desktop/requests-quota.mjs';

function withGlobals(overrides, fn) {
  const keys = Object.keys(overrides);
  const prev = Object.fromEntries(keys.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(overrides)) {
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  try {
    return fn();
  } finally {
    for (const [k, desc] of Object.entries(prev)) {
      if (desc === undefined) delete globalThis[k];
      else Object.defineProperty(globalThis, k, desc);
    }
  }
}

test('installLiveQuota is self-contained, discovers QueryClient, extracts active account quota, and reacts to updates', () => {
  const serializedFactory = new Function('return (' + installLiveQuota.toString() + ')')();
  let queries = [
    {
      queryKey: ['vscode', 'account-info'],
      state: { status: 'success', data: { accountId: 'acct-active', userId: 'user-1' } }
    },
    {
      queryKey: ['rate-limit-status', 'image-generation', '["acct-active"]'],
      state: { status: 'pending', dataUpdatedAt: 0 }
    },
    {
      queryKey: ['rate-limit-status', 'user-old', 'acct-old'],
      state: {
        status: 'success',
        dataUpdatedAt: Date.parse('2026-12-02T15:00:00Z'),
        data: {
          user_id: 'user-old',
          account_id: 'acct-old',
          rate_limit: {
            primary_window: { used_percent: 88, limit_window_seconds: 18000, reset_at: 1796240000 }
          }
        }
      }
    },
    {
      queryKey: ['rate-limit-status', 'user-1', 'acct-active'],
      state: {
        status: 'success',
        dataUpdatedAt: Date.parse('2026-12-02T14:22:23Z'),
        data: {
          user_id: 'user-1',
          account_id: 'acct-active',
          rate_limit: {
            primary_window: { used_percent: 0, limit_window_seconds: 18000, reset_at: 1796238990 },
            secondary_window: { used_percent: 15, limit_window_seconds: 604800, reset_at: 1796801331 }
          },
          code_review_rate_limit: {
            primary_window: { used_percent: 10, limit_window_seconds: 604800, reset_at: 1796801331 }
          },
          additional_rate_limits: [
            {
              metered_feature: 'codex_extra',
              rate_limit: {
                primary_window: { used_percent: 25, limit_window_seconds: 18000, reset_at: 1796238990 }
              }
            }
          ]
        }
      }
    }
  ];

  const subscribers = new Set();
  const queryClient = {
    getQueryCache() {
      return {
        getAll: () => queries,
        subscribe(fn) {
          subscribers.add(fn);
          return () => subscribers.delete(fn);
        }
      };
    }
  };
  const fiberRoot = {
    child: {
      memoizedProps: { client: queryClient },
      child: null,
      sibling: null
    },
    sibling: null
  };
  const rootEl = { '__reactContainer$test': fiberRoot };

  withGlobals({
    document: {
      getElementById: id => (id === 'root' ? rootEl : null),
      body: { firstElementChild: rootEl, children: [rootEl] }
    }
  }, () => {
    const live = serializedFactory(true);
    assert.equal(live.samples.length, 3);
    assert.deepEqual(live.samples[0], {
      at: '2026-12-02T14:22:23.000Z',
      limitId: 'codex',
      primary: { used: 0, minutes: 300, resetsAt: 1796238990 },
      secondary: { used: 15, minutes: 10080, resetsAt: 1796801331 },
      live: true
    });
    assert.deepEqual(live.cycleAccount(), { accountId: 'acct-active', userId: 'user-1', five: live.samples[0].primary });
    assert.equal(live.samples[1].limitId, 'code_review');
    assert.equal(live.samples[2].limitId, 'codex_extra');
    assert.equal(subscribers.size, 1);

    const events = [];
    live.subscribe(next => events.push(next));

    // Irrelevant query cache event should not notify listeners.
    for (const sub of subscribers) sub({ query: { queryKey: ['git', 'local'] } });
    assert.equal(events.length, 0);

    // Rate limit query refresh triggers immediate reactive update.
    queries[3] = {
      ...queries[3],
      state: {
        ...queries[3].state,
        dataUpdatedAt: Date.parse('2026-12-02T14:27:00Z'),
        data: {
          ...queries[3].state.data,
          rate_limit: {
            primary_window: { used_percent: 12, limit_window_seconds: 18000, reset_at: 1796238990 },
            secondary_window: { used_percent: 16, limit_window_seconds: 604800, reset_at: 1796801331 }
          }
        }
      }
    };
    for (const sub of subscribers) sub({ query: queries[3] });
    assert.equal(events.length, 1);
    assert.equal(live.samples[0].at, '2026-12-02T14:27:00.000Z');
    assert.equal(live.samples[0].primary.used, 12);

    queries[0].state.data = { accountId: 'unseen', userId: 'user-1' };
    assert.equal(live.cycleAccount().five, undefined);

    live.dispose();
    assert.equal(subscribers.size, 0);

    // Offline / disabled mode stays inert and does not subscribe.
    const disabled = serializedFactory(false);
    assert.deepEqual(disabled.samples, []);
    assert.equal(disabled.sync(true), false);
    assert.equal(subscribers.size, 0);
  });
});

test('merge prefers newer timestamp between live desktop quota and local log samples', () => {
  const live = installLiveQuota(false);
  const staleLog = {
    at: '2026-12-02T10:22:52.841Z',
    limitId: 'codex',
    primary: { used: 96, minutes: 300, resetsAt: 1796214531 },
    secondary: { used: 15, minutes: 10080, resetsAt: 1796801331 }
  };
  const oldExtra = {
    at: '2026-07-22T07:10:41.136Z',
    limitId: 'codex_bengalfox',
    primary: { used: 0, minutes: 10080, resetsAt: 1785309037 },
    secondary: null
  };
  const freshLive = {
    at: '2026-12-02T14:22:23.000Z',
    limitId: 'codex',
    primary: { used: 0, minutes: 300, resetsAt: 1796238990 },
    secondary: { used: 15, minutes: 10080, resetsAt: 1796801331 },
    live: true
  };

  // Newer live sample replaces stale log codex sample while preserving historical limits.
  const merged = live.merge(staleLog, [staleLog, oldExtra], [freshLive]);
  assert.deepEqual(merged.quota, freshLive);
  assert.deepEqual(merged.limits.map(s => [s.limitId, s.at, Boolean(s.live)]), [
    ['codex', '2026-12-02T14:22:23.000Z', true],
    ['codex_bengalfox', '2026-07-22T07:10:41.136Z', false]
  ]);

  // Newer local rollout sample beats an older cached live sample.
  const newerLog = {
    ...staleLog,
    at: '2026-12-02T14:25:00.000Z',
    primary: { used: 4, minutes: 300, resetsAt: 1796238990 }
  };
  const logWins = live.merge(newerLog, [newerLog, oldExtra], [freshLive]);
  assert.deepEqual(logWins.quota, newerLog);
  assert.equal(logWins.limits[0].live, undefined);

  // Works when local logs have no quota samples at all.
  const liveOnly = live.merge(null, [], [freshLive]);
  assert.deepEqual(liveOnly.quota, freshLive);
  assert.deepEqual(liveOnly.limits, [freshLive]);
});

test('installRecords formats live synced quota timestamps and updates limits without touching request filters', () => {
  class MiniEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.className = '';
      this.textContent = '';
      this.hidden = false;
      this.options = [];
      this.value = '';
      this._attrs = new Map();
    }
    setAttribute(k, v) { this._attrs.set(k, String(v)); }
    getAttribute(k) { return this._attrs.get(k) ?? null; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = [...nodes]; this.options = [...nodes]; }
    add(opt) { this.options.push(opt); this.children.push(opt); }
  }
  const nodes = {
    '#query': new MiniEl('input'),
    '#request-model': new MiniEl('select'),
    '#request-thread': new MiniEl('select'),
    '#request-result': new MiniEl('select'),
    '#prev': new MiniEl('button'),
    '#next': new MiniEl('button'),
    '#quota-snapshot .items': new MiniEl('div'),
    '#quota-snapshot .sample-time': new MiniEl('small'),
    '#quota .items': new MiniEl('div')
  };
  const view = { querySelector: sel => nodes[sel] ?? null };

  withGlobals({
    document: { createElement: tag => new MiniEl(tag) },
    Option: class { constructor(text, value) { this.text = text; this.value = value; } },
    window: { addEventListener() {}, removeEventListener() {} },
    navigator: { language: 'zh-CN', languages: ['zh-CN'] },
    localStorage: { getItem: () => null, setItem() {} }
  }, () => {
    const i18n = installI18n(MESSAGES, 'zh-CN');
    const logSample = {
      at: '2026-12-02T10:22:52.841Z',
      limitId: 'codex',
      primary: { used: 96, minutes: 300, resetsAt: 1796214531 }
    };
    const liveSample = {
      at: '2026-12-02T14:22:23.000Z',
      limitId: 'codex',
      primary: { used: 0, minutes: 300, resetsAt: 1796238990 },
      live: true
    };
    const records = installRecords(view, { requests: [], threads: {}, limits: [logSample] }, i18n);

    records.quotaSnapshot(logSample);
    assert.match(nodes['#quota-snapshot .sample-time'].textContent, /^采样于 /);

    records.quotaSnapshot(liveSample);
    assert.match(nodes['#quota-snapshot .sample-time'].textContent, /^同步于 /);

    records.updateLimits([liveSample]);
    records.quotas();
    const headerSmall = nodes['#quota .items'].children[0].children[0].children[1];
    assert.match(headerSmall.textContent, /^同步于 /);

    i18n.setPreference('en');
    records.quotaSnapshot(liveSample);
    assert.match(nodes['#quota-snapshot .sample-time'].textContent, /^Synced 2026\/12\/[23] \d{2}:\d{2}:\d{2}$/);
    const midnight = new Date(2026, 0, 3, 0, 4, 5);
    assert.equal(i18n.formatNumericDate(midnight), '2026/1/3 00:04:05');
    assert.equal(i18n.formatNumericDate(midnight, 'minute'), '2026/1/3 00:04');
    assert.equal(i18n.formatNumericDate(midnight, 'day'), '2026/1/3');
    i18n.dispose();
  });
});
