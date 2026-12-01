import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';

const model = 'powertools-preview';
const text = '本地预览测试回复。Local preview test response.';

function streamReply(response) {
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

export async function startPreviewResponses() {
  const server = createServer((request, response) => {
    if (request.method !== 'POST' || request.url !== '/v1/responses') {
      response.writeHead(404).end();
      return;
    }
    request.once('end', () => streamReply(response));
    request.resume();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, model, url: `http://127.0.0.1:${server.address().port}/v1` };
}
