// Only the local Codex application renderer receives this fixed stylesheet.
import { parseArgs } from 'node:util';
import { runOnCodexPages } from './cdp.mjs';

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

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, remove: { type: 'boolean' } } });
  for (const result of await runOnCodexPages(values.port, updateBorder, Boolean(values.remove))) {
    if (values.remove) console.log(result.removed ? '已移除边框' : '页面上没有实验样式');
    else if (result.visible === 0) console.log('样式已就绪，当前页面尚无可见 Codex 输入框');
    else if (result.outlined !== result.visible) throw Error('已找到输入框，但未能确认边框颜色');
    else console.log('已验证亮青色 3px 边框，可见输入区域数量：' + result.outlined);
  }
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
