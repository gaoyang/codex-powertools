export function installRecords(view, report) {
  const $ = sel => view.querySelector(sel);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const number = new Intl.NumberFormat('zh-CN');
  const datetime = new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
  const fullDate = ms => new Date(ms).toLocaleString('zh-CN',{hour12:false});
  let page = 0;
  const pageSize = 50;
  function options(select, all, entries) {
    const old = select.value;
    select.replaceChildren(new Option(all,''));
    for (const [value,title] of entries) select.add(new Option(title,value));
    select.value = [...select.options].some(o => o.value === old) ? old : '';
  }
  function filters() {
    options($('#request-model'),'全部模型',[...new Set(report.requests.map(r => r.model))].sort().map(n => [n,n]));
    options($('#request-thread'),'全部会话',Object.values(report.threads).map(t => [t.id,t.title]));
  }
  function requests() {
    const query = $('#query').value.trim().toLocaleLowerCase();
    const model = $('#request-model').value, thread = $('#request-thread').value, drop = $('#request-result').value;
    const rows = report.requests.filter(r => (!model || r.model === model) && (!thread || r.thread === thread) &&
      (!drop || r.cacheDrop) && (!query || [r.id, r.thread, r.model, report.threads[r.thread].title, report.threads[r.thread].project]
        .some(value => value.toLocaleLowerCase().includes(query))));
    page = Math.min(page, Math.max(0, Math.ceil(rows.length/pageSize)-1));
    const list = $('#requests tbody');
    list.replaceChildren();
    for (const r of rows.slice(page*pageSize,(page+1)*pageSize)) {
      const row = el('tr');
      const date = el('td',datetime.format(r.time));
      date.title = fullDate(r.time) + ' · ' + r.id;
      const model = el('td',r.model);
      const thread = report.threads[r.thread];
      model.append(el('small',thread.title,'sub'));
      model.title = thread.title + ' · ' + thread.id;
      row.append(date,model);
      const hit = r.input ? (r.cached/r.input*100).toFixed(1)+'%' : '—';
      for (const v of [number.format(r.input),number.format(r.cached),hit,number.format(r.output),number.format(r.total)]) row.append(el('td',v,'numeric'));
      if (r.cacheDrop) {
        row.className = 'drop';
        row.children[4].classList.add('ratio');
        row.children[4].append(el('small','缓存骤降','sub'));
      }
      list.append(row);
    }
    $('#requests .empty').hidden = rows.length > 0;
    $('#requests .empty').textContent = report.requests.length ? '没有符合筛选条件的请求。' : '近 31 天尚无带响应 ID 的请求记录。';
    $('#prev').disabled = !page;
    $('#next').disabled = (page+1)*pageSize >= rows.length;
    $('.pager output').textContent = '近 31 天 · ' + (rows.length ? (page*pageSize+1)+'–'+Math.min((page+1)*pageSize,rows.length)+' / ' : '') + number.format(rows.length) + ' 条';
  }
  function appendQuotaWindows(windows, sample) {
    for (const w of [sample.primary,sample.secondary].filter(Boolean)) {
      const box = el('div',null,'quota');
      const title = w.minutes === 300 ? '5 小时额度' : w.minutes === 10080 ? '每周额度' : w.minutes ? w.minutes + ' 分钟额度' : '额度窗口';
      const remaining = Math.max(0,Math.min(100,100-w.used));
      const expired = w.resetsAt && w.resetsAt * 1000 <= Date.now();
      const label = el('div',null,'row');
      label.append(el('b',title),el('strong',(expired ? '采样时剩余 ' : '剩余 ')+Number(remaining.toFixed(1))+'%',expired ? 'expired' : ''));
      const bar = el('progress');
      bar.max = 100;
      bar.value = remaining;
      bar.setAttribute('aria-label',title + '剩余比例');
      box.append(label,bar,el('time',w.resetsAt ? (expired ? '已过重置时间 · ' : '重置于 ') + fullDate(w.resetsAt*1000) : '未提供重置时间'));
      windows.append(box);
    }
  }
  function quotaSnapshot(sample) {
    const list = $('#quota-snapshot .items');
    $('#quota-snapshot .sample-time').textContent = sample ? '采样于 ' + fullDate(sample.at) : '';
    list.replaceChildren();
    if (sample) appendQuotaWindows(list, sample);
    else list.append(el('small','本机日志尚无额度采样。'));
  }
  function quotas() {
    const list = $('#quota .items');
    const limits = report.limits;
    list.replaceChildren();
    for (const sample of limits) {
      const card = el('article',null,'quota-group');
      const head = el('header');
      head.append(el('b',sample.limitId || 'Codex'),el('small','采样于 '+ fullDate(sample.at)));
      const windows = el('div',null,'quota-windows');
      appendQuotaWindows(windows, sample);
      card.append(head,windows);
      list.append(card);
    }
    if (!limits.length) list.append(el('article','本机日志尚无额度采样。','empty'));
  }
  function reset() { page = 0; requests(); }
  $('#query').oninput = reset;
  for (const sel of ['#request-model','#request-thread','#request-result']) $(sel).onchange = reset;
  $('#prev').onclick = () => { page--; requests(); };
  $('#next').onclick = () => { page++; requests(); };
  filters();
  return { requests, quotas, quotaSnapshot, update(next) { report = next; filters(); } };
}
