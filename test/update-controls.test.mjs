import assert from 'node:assert/strict';
import test from 'node:test';
import { installUpdateControls } from '../desktop/renderer.mjs';
import { installI18n, MESSAGES } from '../desktop/i18n.mjs';

function panel() {
  const elements = {};
  const $ = id => elements[id] ??= { classList: { toggle() {} } };
  const i18n = installI18n(MESSAGES, 'zh-CN');
  const install = new Function('return (' + installUpdateControls.toString() + ')')();
  return { $, i18n, sync: install($, i18n), button: $('#update-action') };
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
