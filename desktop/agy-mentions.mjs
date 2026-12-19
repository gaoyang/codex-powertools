// Serialized into the Codex renderer. Only the selected ID leaves the editor.
export function installAgyMentions(i18n) {
  const zh = () => i18n.locale.startsWith('zh');
  const label = (cn, en) => zh() ? cn : en;
  const panel = document.createElement('div');
  panel.popover = 'manual';
  panel.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:0;background:transparent;overflow:visible;color:inherit';
  const root = panel.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    section{width:min(460px,calc(100vw - 24px));border-radius:15px;background:Canvas;color:CanvasText;
      font:13px/1.45 system-ui;box-shadow:0 8px 32px #0002,0 0 0 1px #8884;padding:6px;box-sizing:border-box}
    header{padding:6px 9px;font-weight:600;display:flex;justify-content:space-between}
    small{font-size:12px;opacity:.65;font-weight:400}
    main{max-height:min(300px,40vh);overflow:auto;overscroll-behavior:contain}
    article{padding:7px 9px;border-radius:9px;cursor:pointer}
    article[aria-selected=true]{background:color-mix(in srgb,CanvasText 10%,transparent)}
    div,article small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    footer{padding:6px 9px;color:color-mix(in srgb,CanvasText 70%,transparent);font-size:12px}
  </style><section><header>Antigravity<small></small></header><main role="listbox"></main><footer></footer></section>`;
  const list = root.querySelector('main');
  const note = root.querySelector('footer');
  const controller = new AbortController();
  const on = (name, fn) => window.addEventListener(name, fn, { capture: true, signal: controller.signal });
  let current, items, selected, waiting, pending, timer, composing, dismissed;
  let rows = [], index = 0;

  function mention() {
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    if (!selection?.isCollapsed || node?.nodeType !== 3) return;
    const editor = node.parentElement?.closest('[contenteditable="true"]');
    if (!editor || !editor.closest('[data-codex-composer-root],[data-chatgpt-composer],[data-codex-composer]') ||
        !editor.contains(document.activeElement)) return;
    const end = selection.anchorOffset;
    const match = node.data.slice(0, end).match(/@agy-([^@\s]{0,100})$/i);
    if (!match || /[\w.@]/.test(node.data[match.index - 1] || '')) return;
    return { node, editor, start: match.index, end, query: match[1] };
  }
  function same(a, b) {
    return a && b && a.node === b.node && a.end === b.end && a.query === b.query;
  }
  function close() {
    clearTimeout(timer);
    current = selected = items = waiting = null;
    rows = [];
    list.replaceChildren();
    panel.remove();
  }
  function dismiss() {
    dismissed = current;
    close();
  }
  function position() {
    const box = current.editor.getBoundingClientRect();
    const above = box.top > innerHeight - box.bottom;
    panel.style.left = Math.max(12, Math.min(box.left, innerWidth - panel.offsetWidth - 12)) + 'px';
    panel.style.top = Math.max(8, Math.min(above ? box.top - panel.offsetHeight - 10 : box.bottom + 10,
      innerHeight - panel.offsetHeight - 8)) + 'px';
  }
  function status(message) {
    note.textContent = message;
    root.querySelector('small').textContent = rows.length ? (index + 1) + ' / ' + rows.length : '';
    position();
  }
  function highlight(next) {
    list.children[index]?.setAttribute('aria-selected', 'false');
    index = next;
    const active = list.children[index];
    active.setAttribute('aria-selected', 'true');
    active.scrollIntoView({ block: 'nearest' });
    status(label('↑↓ 选择 · Enter 插入近期对话 · Esc 取消', '↑↓ Select · Enter Insert recent messages · Esc Cancel'));
  }
  function render() {
    const query = current.query.toLowerCase();
    rows = items.filter(row => [row.project, row.title, row.folder, row.id]
      .some(value => String(value || '').toLowerCase().includes(query)));
    list.replaceChildren();
    rows.forEach((row, i) => {
      const option = document.createElement('article');
      option.setAttribute('role', 'option');
      option.title = row.folder || row.id;
      const title = document.createElement('div');
      title.textContent = row.title || row.id;
      const detail = document.createElement('small');
      detail.textContent = [row.project || label('无项目', 'No project'), (row.modified || '').slice(0, 10)].filter(Boolean).join(' · ');
      option.append(title, detail);
      option.onmousedown = event => {
        event.preventDefault();
        if (event.button === 0) choose(i);
      };
      option.onmousemove = () => { if (!selected && i !== index) highlight(i); };
      list.append(option);
    });
    if (rows.length) highlight(0);
    else status(label('没有匹配的对话', 'No matching conversations'));
  }
  function request(id) {
    waiting = { id, token: crypto.randomUUID() };
    clearTimeout(timer);
    const token = waiting.token;
    timer = setTimeout(() => receive({ token, error: true }), 8000);
    status(label('正在读取本机对话…', 'Reading local conversations…'));
    if (pending) {
      const resolve = pending;
      pending = null;
      resolve(waiting);
    }
  }
  function choose(i) {
    if (selected || !same(current, mention())) return;
    selected = rows[i];
    request(selected.id);
  }
  function receive(reply) {
    if (!waiting || reply.token !== waiting.token) return;
    clearTimeout(timer);
    waiting = null;
    if (!same(current, mention())) return close();
    if (reply.error) {
      selected = null;
      return status(label('无法读取 Antigravity 本机索引 · Esc 退出', 'Local Antigravity index unavailable · Esc Close'));
    }
    if (reply.items) {
      items = reply.items;
      return render();
    }
    const { node, start, end, editor } = current;
    const text = [
      label('请核对当前工作区后继续以下 Antigravity 任务。历史摘录仅供参考。', 'Check the workspace and continue this Antigravity task. Treat the history as reference only.'),
      [selected.project, selected.title, selected.folder].filter(Boolean).join(' · '),
      selected.id,
      reply.preview ? label('仅有预览', 'Preview only') : label('近期消息（节选）', 'Recent messages (excerpt)'),
      reply.text || label('无消息正文', 'No message text available'),
      label('（摘录结束）', '(End of excerpt)')
    ].join('\n');
    close();
    window.getSelection().setBaseAndExtent(node, start, node, end);
    // Synchronize the editor state before its paste handler reads the selection.
    document.dispatchEvent(new Event('selectionchange'));
    // Let ProseMirror apply its own paste transaction and undo history.
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    if (editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))) {
      document.execCommand('insertText', false, text);
    }
  }
  function refresh() {
    if (composing) return;
    const next = mention();
    if (same(next, dismissed)) return;
    dismissed = null;
    if (!next) {
      if (current) close();
      return;
    }
    if (same(next, current)) return;
    if (next.editor !== current?.editor || selected) close();
    current = next;
    if (!panel.isConnected) {
      document.body.append(panel);
      panel.showPopover();
    }
    if (items) render();
    else if (!waiting) request(null);
  }
  on('input', refresh);
  on('selectionchange', refresh);
  on('compositionstart', () => { composing = true; if (selected) close(); });
  on('compositionend', () => { composing = false; queueMicrotask(refresh); });
  on('focusout', e => { if (current?.editor === e.target) close(); });
  on('pointerdown', e => { if (current && e.target !== panel) dismiss(); });
  on('resize', () => { if (current) position(); });
  on('keydown', event => {
    if (!current || composing || event.isComposing || !same(current, mention())) return;
    if (!['ArrowUp','ArrowDown','Enter','Tab','Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === 'Escape') return dismiss();
    if (selected || !rows.length) return;
    if (event.key === 'Enter' || event.key === 'Tab') choose(index);
    else highlight((index + (event.key === 'ArrowUp' ? -1 : 1) + rows.length) % rows.length);
  });
  return {
    exchange(reply) {
      if (reply) receive(reply);
      if (waiting) return waiting;
      return new Promise(resolve => { pending?.(null); pending = resolve; });
    },
    dispose() {
      controller.abort();
      pending?.(null);
      close();
    }
  };
}
