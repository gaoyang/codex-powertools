import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { installUpdateControls, installUpdateToast } from '../desktop/renderer.mjs';
import { installI18n, MESSAGES } from '../desktop/i18n.mjs';

function panel() {
  const elements = {};
  const $ = id => elements[id] ??= { classList: { toggle() {} } };
  const i18n = installI18n(MESSAGES, 'zh-CN');
  const install = new Function('return (' + installUpdateControls.toString() + ')')();
  const badge = { setAttribute(key, value) { this[key] = value; } };
  const requests = [];
  const sync = install($, i18n, badge, apply => requests.push(apply));
  return { $, i18n, sync, button: $('#update-action'), badge, requests };
}

test('one button stays locked across dispatch and follows check, download and apply', () => {
  const { $, sync, button, i18n } = panel();
  const current = { version: '1.0.0', notes: '当前日志', auto: false };
  sync(current);
  assert.equal(button.textContent, '检查更新');
  button.onclick();
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, '正在检查更新…');
  assert.equal($('#update-notes').textContent, '当前日志');
  sync(current, true);
  assert.equal(sync(current).command, 'check');
  assert.equal(button.disabled, true);
  assert.equal(sync({ ...current, busy: true, messageKey: 'checking' }), undefined);
  assert.equal(button.disabled, true);
  const next = { ...current, target: '1.1.0', localizedNotes: { 'zh-CN': '新版日志', en: 'New release' } };
  sync(next);
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, '下载更新');
  assert.equal($('#update-notes-title').textContent, 'v1.1.0 更新日志');
  assert.equal($('#update-notes').textContent, '新版日志');
  button.onclick();
  assert.equal(button.textContent, '正在下载并校验…');
  assert.deepEqual(sync(next), { command: 'download', target: next.target });
  sync({ ...next, busy: true, messageKey: 'downloading' });
  assert.equal(button.disabled, true);
  const ready = { ...next, ready: true, activation: 'reload' };
  sync(ready);
  assert.equal(button.textContent, '应用更新');
  button.onclick();
  assert.equal(button.textContent, '正在应用更新…');
  i18n.setHostLocale('en');
  sync(ready, true);
  assert.equal($('#update-notes').textContent, 'New release');
  assert.equal(sync(ready).command, 'apply');
});

test('restart confirmation supports cancel, defer and restart without a second action row', () => {
  const { $, sync, button } = panel();
  const dialog = $('#update-confirm');
  dialog.dataset = {};
  dialog.querySelector = $;
  dialog.showModal = () => { dialog.open = true; };
  const info = { version: '1.0.0', target: '1.1.0', ready: true, activation: 'restart' };
  sync(info);
  for (const choice of ['cancel', 'defer', 'restart']) {
    button.onclick();
    assert.equal(dialog.open, true);
    dialog.open = false;
    dialog.returnValue = choice;
    dialog.onclose();
    assert.equal(sync(info)?.command, choice === 'cancel' ? undefined : choice);
    sync(info);
    assert.equal(button.disabled, false);
  }
});

test('no update and errors restore the button while keeping the current changelog', () => {
  const { $, sync, button } = panel();
  const info = { version: '1.0.0', notes: '当前日志' };
  sync(info);
  for (const result of [{ messageKey: 'upToDate' }, { message: '连接失败' }]) {
    button.onclick();
    sync(info);
    sync({ ...info, ...result });
    assert.equal(button.disabled, false);
    assert.equal(button.textContent, '检查更新');
    assert.equal($('#update-message').textContent, result.message || '已是最新版本');
    assert.equal($('#update-notes').textContent, '当前日志');
  }
});

test('update notices follow focus, respect dismissal across windows and only apply reloads directly', () => {
  const storage = new Map();
  const localStorage = {
    getItem: key => storage.get(key),
    setItem: (key, value) => storage.set(key, value)
  };
  const actions = [];
  let focused = 1;
  function makeWindow(id) {
    const elements = {};
    const $ = selector => elements[selector] ??= { setAttribute() {} };
    const toast = { shadowRoot: { querySelector: $ }, isConnected: false, remove() { this.isConnected = false; } };
    const document = { hasFocus: () => focused === id, body: { append(node) { node.isConnected = true; } } };
    const install = runInNewContext('(' + installUpdateToast + ')', { document, localStorage });
    const i18n = installI18n(MESSAGES, 'zh-CN');
    const sync = install(toast, i18n, apply => actions.push(apply));
    return { $, toast, sync, i18n };
  }
  const a = makeWindow(1), b = makeWindow(2);
  const info = { target: '1.2.3', ready: false, activation: 'reload' };
  a.sync(info, true, true);
  assert.equal(a.toast.isConnected, false);
  a.sync(info, true, false);
  b.sync(info, true, false);
  assert.equal(a.toast.isConnected, true);
  assert.equal(b.toast.isConnected, false);
  assert.equal(a.$('strong').textContent, 'Powertools v1.2.3 可用');
  assert.equal(a.$('.apply').hidden, true);
  a.$('.dismiss').onclick();
  assert.equal(a.toast.isConnected, false);
  focused = 2;
  b.sync(info, true, false);
  assert.equal(b.toast.isConnected, false);
  const ready = { ...info, target: '1.2.4', ready: true };
  b.sync(ready, true, false);
  assert.equal(b.toast.isConnected, true);
  assert.equal(b.$('.apply').hidden, false);
  b.i18n.setHostLocale('en');
  b.sync(ready, true, false);
  assert.equal(b.$('strong').textContent, 'Powertools v1.2.4 is ready');
  b.$('.apply').onclick();
  assert.equal(b.toast.isConnected, false);
  const restart = { ...ready, target: '1.2.5', activation: 'restart' };
  b.sync({ ...restart, deferred: true }, true, false);
  assert.equal(b.toast.isConnected, false);
  b.sync(restart, true, false);
  assert.equal(b.$('.apply').hidden, true);
  b.$('.view').onclick();
  assert.deepEqual(actions, [true, false]);
});

test('New badge updates a specific version once and routes restart actions through settings', () => {
  const { sync, badge, requests } = panel();
  const info = { version: '1.0.0', target: '1.1.0', activation: 'reload' };
  sync({ version: info.version });
  assert.equal(badge.hidden, true);
  sync(info);
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, 'New');
  assert.equal(badge['aria-label'], 'Powertools v1.1.0 · 点击立即更新');
  badge.onclick();
  assert.equal(badge.disabled, true);
  badge.onclick();
  assert.deepEqual(sync(info), { command: 'update', target: info.target });
  assert.equal(sync({ ...info, busy: true }), undefined);
  assert.equal(badge.disabled, true);
  const ready = { ...info, ready: true };
  sync(ready);
  badge.onclick();
  assert.deepEqual(sync(ready), { command: 'apply', target: info.target });
  const restart = { ...ready, activation: 'restart' };
  sync(restart);
  badge.onclick();
  assert.deepEqual(requests, [true]);
  assert.equal(sync(restart), undefined);
  sync({ version: info.target });
  assert.equal(badge.hidden, true);
});
