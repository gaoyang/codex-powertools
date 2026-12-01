import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { watch } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const model = 'powertools-preview';
const text = '本地预览测试回复。Local preview test response.';

function streamReply(response, model) {
  const reply = {
    id: 'resp_' + randomUUID(), object: 'response', model,
    created_at: Math.floor(Date.now() / 1000), status: 'in_progress', output: []
  };
  const message = {
    id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', status: 'in_progress', content: []
  };
  const part = { type: 'output_text', text, annotations: [], logprobs: [] };
  const position = { item_id: message.id, output_index: 0, content_index: 0 };
  const usage = {
    input_tokens: 20, input_tokens_details: { cached_tokens: 0 },
    output_tokens: 10, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 30
  };
  let sequence = 0;
  function send(type, fields) {
    response.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: sequence++, ...fields })}\n\n`);
  }

  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  send('response.created', { response: reply });
  // Leave the composer in its working state briefly so the preview can exercise the animation.
  const timer = setTimeout(() => {
    send('response.output_item.added', { output_index: 0, item: message });
    send('response.content_part.added', { ...position, part: { ...part, text: '' } });
    send('response.output_text.delta', { ...position, delta: text, logprobs: [] });
    send('response.output_text.done', { ...position, text, logprobs: [] });
    send('response.content_part.done', { ...position, part });
    const completed = { ...message, status: 'completed', content: [part] };
    send('response.output_item.done', { output_index: 0, item: completed });
    send('response.completed', { response: { ...reply, status: 'completed', output: [completed], usage } });
    response.end();
  }, 1000);
  response.once('close', () => clearTimeout(timer));
}

export function handlePreviewResponse(request, response, model) {
  if (request.method !== 'POST' || request.url !== '/v1/responses') {
    response.writeHead(404).end();
    return;
  }
  request.once('end', () => streamReply(response, model));
  request.resume();
}

export async function startPreviewResponses() {
  let handle = handlePreviewResponse;
  let timer;
  let revision = 0;
  const file = path.basename(fileURLToPath(import.meta.url));
  const watcher = watch(new URL('./', import.meta.url), (event, changed) => {
    if (changed && changed !== file) return;
    const next = ++revision;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const source = new URL(import.meta.url);
        source.searchParams.set('reload', next);
        const updated = await import(source.href);
        if (next !== revision) return;
        if (typeof updated.handlePreviewResponse !== 'function') throw Error('缺少 handlePreviewResponse 导出');
        handle = updated.handlePreviewResponse;
        console.log('离线测试回复已热更新');
      } catch (err) {
        if (next === revision) console.error('离线测试回复加载失败：' + err.message);
      }
    }, 150);
  });
  watcher.on('error', err => console.error('无法监听离线测试回复：' + err.message));
  function stop() {
    watcher.close();
    clearTimeout(timer);
    revision++;
  }
  const server = createServer((request, response) => handle(request, response, model));
  server.once('close', stop);
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  } catch (err) {
    stop();
    throw err;
  }
  return { server, model, url: `http://127.0.0.1:${server.address().port}/v1` };
}
