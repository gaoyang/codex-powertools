// Injected into Codex. The host owns the menu, positioning, dismissal and editor.
export function installAgyMentions(i18n) {
  const label = (cn, en) => i18n.locale.startsWith('zh') ? cn : en;
  let controller;
  const on = (name, fn) => window.addEventListener(name, fn, { capture: true, signal: controller.signal });
  const section = document.createElement('div');
  section.setAttribute('data-mention-section-id', 'antigravity');
  const header = document.createElement('div');
  header.className = 'text-codex-description shrink-0 px-row-x py-1 text-sm';
  const list = document.createElement('div');
  list.setAttribute('data-mention-section-items', 'true');
  section.append(header, list);
  const style = document.createElement('style');
  style.textContent = `
    [data-mention-list-scroll-area]:has(> [data-mention-section-id="antigravity"]) > .text-tertiary { display:none }
    [data-mention-list-scroll-area]:has([data-agy-active]) button[aria-current=true]:not([data-agy-active]) { background:transparent }
    [data-mention-list-scroll-area] button[data-agy-active] { background:var(--color-background-secondary-ghost-hover, color-mix(in srgb,currentColor 9%,transparent)) }
  `;
  section.append(style);
  let current, items, selected, waiting, pending, timer, composing;
  let rows = [], active;

  function mention() {
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    if (!selection?.isCollapsed || node?.nodeType !== 3) return;
    const editor = node.parentElement?.closest('[contenteditable="true"]');
    if (!editor?.closest('[data-codex-composer-root],[data-chatgpt-composer],[data-codex-composer]') ||
        !editor.contains(document.activeElement)) return;
    const end = selection.anchorOffset;
    const match = node.data.slice(0, end).match(/@agy-([^@\s]{0,100})$/i);
    if (!match || /[\w.@]/.test(node.data[match.index - 1] || '')) return;
    return { node, editor, end, query: match[1] };
  }
  function same(a, b) {
    return a && b && a.node === b.node && a.end === b.end && a.query === b.query;
  }

  // Read the current menu callback without patching React or storing a controller
  // across renders. The alternate fiber may hold the latest query while typing.
  function menuProps(menu, query) {
    const key = Object.keys(menu).find(k => k.startsWith('__reactFiber$'));
    for (let fiber = menu[key]; fiber; fiber = fiber.return) {
      for (const props of [fiber.memoizedProps, fiber.alternate?.memoizedProps]) {
        if (typeof props?.onAddContext === 'function' && typeof props.query === 'string' &&
            props.query.toLowerCase() === 'agy-' + query.toLowerCase()) return props;
      }
    }
  }
  function attach() {
    if (!current) return;
    const menu = document.querySelector('[data-mention-list-scroll-area]');
    if (menu && section.parentElement !== menu) {
      menu.prepend(section);
      menu.scrollTop = 0;
    } else if (!menu && section.parentElement) close();
  }
  const observer = new MutationObserver(attach);
  function close() {
    observer.disconnect();
    clearTimeout(timer);
    highlight(null);
    current = selected = items = waiting = null;
    rows = [];
    section.remove();
    list.replaceChildren();
  }
  function status(message) {
    header.textContent = 'Antigravity · ' + message;
  }
  function highlight(button) {
    active?.removeAttribute('data-agy-active');
    active = button;
    if (!button) return;
    button.setAttribute('data-agy-active', '');
    button.scrollIntoView({ block: 'nearest' });
  }
  function render() {
    const query = current.query.toLowerCase();
    rows = items.filter(row => [row.project, row.title, row.folder, row.id]
      .some(value => String(value ?? '').toLowerCase().includes(query)));
    list.replaceChildren();
    rows.forEach(row => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'text-default outline-hidden cursor-interaction flex w-full shrink-0 items-center gap-2 overflow-hidden text-start rounded-xl py-row-y px-row-x text-sm hover:bg-secondary-ghost-hover';
      button.title = row.folder || row.id;
      const title = document.createElement('span');
      title.className = 'truncate';
      title.textContent = row.title || row.id;
      const detail = document.createElement('span');
      detail.className = 'text-tertiary truncate text-xs';
      detail.textContent = [row.project || label('无项目', 'No project'), String(row.modified ?? '').slice(0, 10)]
        .filter(Boolean).join(' · ');
      button.append(title, detail);
      button.onmousedown = event => event.preventDefault();
      button.onclick = () => choose(row);
      list.append(button);
    });
    status(rows.length ? label('引用对话', 'Reference conversation') + ' · ' + rows.length : label('无匹配对话', 'No matches'));
    highlight(list.firstElementChild);
  }
  function request(id) {
    const token = crypto.randomUUID();
    waiting = { id, token };
    clearTimeout(timer);
    timer = setTimeout(() => receive({ token, error: true }), 8000);
    status(label('正在读取…', 'Loading…'));
    if (pending) {
      const resolve = pending;
      pending = null;
      resolve(waiting);
    }
  }
  function choose(row) {
    if (selected || !same(current, mention())) return;
    selected = row;
    request(row.id);
  }
  function receive(reply) {
    if (!waiting || reply.token !== waiting.token) return;
    clearTimeout(timer);
    waiting = null;
    if (!same(current, mention())) return close();
    if (reply.error) {
      selected = null;
      return status(label('无法读取或保存对话引用', 'Could not read or save reference'));
    }
    if (reply.items) {
      items = reply.items;
      return render();
    }
    if (!section.isConnected) return close();
    const props = menuProps(section.parentElement, current.query);
    const name = [selected.project, selected.title || selected.id].filter(Boolean).join(' · ').replace(/\s+/g, ' ');
    const file = { label: 'AGY · ' + (name.length > 64 ? name.slice(0, 63) + '…' : name), path: reply.path, fsPath: reply.path, matchType: 'file' };
    let inserted = false;
    props?.onAddContext({
      type: 'mention', mentionPath: file.path,
      insertMention({ composerController, mentionState }) {
        if (typeof composerController?.insertAtMention !== 'function') return;
        composerController.insertAtMention(file, mentionState);
        inserted = true;
      }
    });
    if (inserted) return close();
    selected = null;
    status(label('当前 Codex 版本不支持文件引用', 'File mentions unavailable in this Codex version'));
  }
  function refresh() {
    if (!controller || composing) return;
    const next = mention();
    if (!next) {
      if (current) close();
      return;
    }
    if (same(next, current)) return;
    if (next.editor !== current?.editor || selected) close();
    current = next;
    observer.observe(document.body, { childList: true, subtree: true });
    attach();
    if (items) render();
    else if (!waiting) request(null);
  }
  function setEnabled(enabled) {
    if (enabled === Boolean(controller)) return;
    if (!enabled) {
      controller.abort();
      controller = null;
      composing = false;
      close();
      return;
    }
    controller = new AbortController();
    on('input', refresh);
    on('selectionchange', refresh);
    on('compositionstart', () => { composing = true; if (selected) close(); });
    on('compositionend', () => { composing = false; queueMicrotask(refresh); });
    on('focusout', e => { if (current?.editor === e.target) close(); });
    on('mousemove', e => {
      if (!current || selected || !section.parentElement?.contains(e.target)) return;
      const button = e.target.closest('button');
      if (button && button !== active) highlight(button);
    });
    on('keydown', event => {
      if (!current || composing || event.isComposing || !same(current, mention())) return;
      if (event.key === 'Escape') return close(); // let Codex dismiss its own menu
      if (!section.isConnected || !['ArrowUp','ArrowDown','Enter','Tab'].includes(event.key)) return;
      if (!rows.length && !waiting && section.parentElement.querySelector('button')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (selected || !rows.length) return;
      const buttons = [...section.parentElement.querySelectorAll('button:not(:disabled)')];
      if (event.key === 'Enter' || event.key === 'Tab') active?.click();
      else highlight(buttons[(buttons.indexOf(active) + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length]);
    });
  }
  return {
    setEnabled,
    exchange(reply) {
      if (reply) receive(reply);
      if (waiting) return waiting;
      return new Promise(resolve => { pending?.(null); pending = resolve; });
    },
    dispose() {
      setEnabled(false);
      pending?.(null);
    }
  };
}
