import test from 'node:test';
import assert from 'node:assert/strict';
import { installI18n, MESSAGES } from '../desktop/i18n.mjs';
import { installQuotaRing } from '../desktop/quota-ring.mjs';

function element(attrs = {}) {
  return {
    attrs,
    setAttribute(key, value) { attrs[key] = value; },
    getAttribute(key) { return attrs[key] ?? null; },
    removeAttribute(key) { delete attrs[key]; }
  };
}

function fixture(locale = 'zh-CN') {
  const arcs = [element(), element()];
  const center = element();
  const svg = { parentElement: center, querySelectorAll: () => arcs };
  const button = element({
    'aria-description': '5-hour usage: 95% left. Weekly usage: 80% left',
    'aria-describedby': 'tip', 'aria-controls': 'menu'
  });
  button.querySelector = () => ({ ownerSVGElement: svg });
  const tip = ['95% remaining', '80% remaining'].map(textContent => ({ ...element(), textContent }));
  const menu = ['95% left', '80% left', '0 credits'].map(textContent => ({ ...element(), textContent }));
  const doc = {
    createElement: () => ({ remove() {} }), head: { append() {} },
    querySelector: () => button,
    getElementById: id => id && ({ querySelectorAll: () => id === 'tip' ? tip : menu })
  };
  const install = new Function('document', 'return (' + installQuotaRing.toString() + ')')(doc);
  const ring = install(installI18n(MESSAGES, locale));
  return { ring, button, tip, menu, center, arcs };
}

const quota = {
  primary: { minutes: 10080, used: 20, resetsAt: 288000 },
  secondary: { minutes: 300, used: 5, resetsAt: 5520 }
};

test('both popups mirror the active native hover text verbatim, even without quota samples', () => {
  const { ring, button, menu, tip } = fixture();
  const rows = [
    { value: { text: '剩余 95%' }, hover: { text: '1小时 16分后重置' } },
    { value: { text: '剩余 80%' }, hover: { text: '1天 19小时后重置' } }
  ];
  const root = { stateNode: { current: {} } };
  button.__reactFiber$test = { return: {
    memoizedProps: { menu: { rows: [] } },
    alternate: { memoizedProps: { menu: { rows } } },
    return: root
  } };
  ring.sync(null, 0);
  for (const list of [tip, menu]) {
    rows.forEach((row, i) => assert.equal(list[i].attrs['data-pt-reset'], row.hover.text));
  }
  button.removeAttribute('aria-controls');
  rows[0].hover.text = '1小时 15分后重置';
  rows[1].value.text = '剩余 79%';
  ring.sync(quota, 0);
  assert.equal(tip[0].attrs['data-pt-reset'], rows[0].hover.text);
  assert.equal(tip[1].attrs['data-pt-reset'], '3天8小时后重置');
  ring.dispose();
});

test('only English fallback countdowns use spaces between time components', () => {
  for (const [locale, short, long] of [
    ['zh-CN', '1小时16分后重置', '1天19小时后重置'],
    ['en', 'Resets in 1h 16m', 'Resets in 1d 19h']
  ]) {
    const { ring, menu, tip } = fixture(locale);
    ring.sync({
      primary: { ...quota.primary, resetsAt: 43 * 3600 },
      secondary: { ...quota.secondary, resetsAt: 76 * 60 }
    }, 0);
    for (const rows of [tip, menu]) {
      assert.equal(rows[0].attrs['data-pt-reset'], short);
      assert.equal(rows[1].attrs['data-pt-reset'], long);
    }
    ring.dispose();
  }
});

test('whole days and hours keep the smaller unit, sub-hour times show minutes only', () => {
  const { ring, menu } = fixture();
  for (const [minutes, expected] of [[1440, '1天0小时后重置'], [60, '1小时0分后重置'], [16, '16分后重置']]) {
    ring.sync({ ...quota, primary: { ...quota.primary, resetsAt: minutes * 60 } }, 0);
    assert.equal(menu[1].attrs['data-pt-reset'], expected);
  }
  ring.dispose();
});

test('native ring shows the lower remaining percentage and colors each arc independently', () => {
  const { ring, button, center, arcs } = fixture();
  ring.sync(quota, 0);
  assert.equal(center.attrs['data-pt-meter'], '80');
  assert.deepEqual(arcs.map(a => a.attrs['data-pt-level']), ['normal', 'normal']);
  button.attrs['aria-description'] = '5 小时剩余 0%。每周剩余 20%';
  ring.sync(null, 0);
  assert.equal(center.attrs['data-pt-meter'], '0');
  assert.deepEqual(arcs.map(a => a.attrs['data-pt-level']), ['critical', 'low']);
  button.attrs['aria-description'] = '5-hour usage: 100% left. Weekly usage: 100% left';
  ring.sync(null, 0);
  assert.equal(center.attrs['data-pt-meter'], '100');
  ring.dispose();
  for (const node of [center, ...arcs]) assert.deepEqual(node.attrs, {});
});

test('both native popups get countdowns in native order without modifying credits or stale rows', () => {
  const { ring, button, menu, tip } = fixture();
  ring.sync(quota, 0);
  for (const list of [tip, menu]) {
    assert.equal(list[0].attrs['data-pt-reset'], '1小时32分后重置');
    assert.equal(list[1].attrs['data-pt-reset'], '3天8小时后重置');
  }
  assert.deepEqual(menu[2].attrs, {});
  button.removeAttribute('aria-describedby');
  ring.sync(quota, 5520000);
  assert.deepEqual(tip[0].attrs, {});
  assert.equal(menu[0].attrs['data-pt-reset'], '待刷新');
  ring.sync({ ...quota, limitId: 'code_review' }, 0);
  assert.equal(menu[1].attrs['data-pt-reset'], '重置时间未知');
  button.removeAttribute('aria-description');
  ring.sync(null);
  assert.deepEqual(menu[1].attrs, {});
});
