import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

// Claim before sending. A crash after a send must never cause a second paid turn.
async function claim(home, request) {
  const key = createHash('sha256').update(JSON.stringify([request.accountId, request.userId])).digest('hex');
  const dir = path.join(home, 'powertools', 'quota-cycles', key);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    await writeFile(path.join(dir, String(request.due)), '', { flag: 'wx', mode: 0o600 });
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

export async function checkCycle(request, rpc, reserve, active, now = () => Date.now() / 1000) {
  const { account, userId } = await rpc('account/read', {});
  if (account?.type !== 'chatgpt' || userId !== request.userId) return { status: 'account' };
  const read = () => rpc('account/rateLimits/read', { excludeResetCreditDetails: true });
  const windows = data => {
    const bucket = data.rateLimitsByLimitId?.codex ?? data.rateLimits;
    if (data.accountId !== request.accountId || (bucket?.limitId && bucket.limitId !== 'codex')) return [];
    return [bucket?.primary, bucket?.secondary].filter(Boolean);
  };
  const data = await read();
  if (data.accountId !== request.accountId) return { status: 'account' };
  const limits = windows(data);
  const five = limits.find(w => w.windowDurationMins === 300);
  const weekly = limits.find(w => w.windowDurationMins === 10080);
  if (!five || !Number.isFinite(five.usedPercent)
    || (!Number.isSafeInteger(five.resetsAt) && !(five.resetsAt == null && five.usedPercent === 0)))
    return { status: 'unavailable' };
  // An unused window can be reported as a full five hours from the usage read.
  // A shorter remaining interval indicates the service has already started it,
  // even when a small first request still rounds to zero percent.
  const remaining = five.resetsAt - now();
  if (remaining > 0 && (five.usedPercent > 0 || remaining < 18000 - 5)) return { status: 'scheduled', next: five.resetsAt };
  if (data.ordinaryUsageAllowed !== true || five.usedPercent >= 100 || weekly?.usedPercent >= 100)
    return { status: 'blocked' };
  if (!active()) return { status: 'off' };
  if (!await reserve()) return { status: 'unconfirmed', ...(five.resetsAt > now() ? { next: five.resetsAt } : {}) };
  const { thread } = await rpc('thread/start', {
    ephemeral: true, modelProvider: 'openai', sandbox: 'read-only', approvalPolicy: 'never',
    developerInstructions: 'Reply only OK. Do not use tools or inspect files.'
  });
  if (!active()) return { status: 'off' };
  await rpc('turn/start', { threadId: thread.id, input: [{ type: 'text', text: 'Reply OK.', text_elements: [] }],
    serviceTierForTurn: 'default' });
  await rpc('waitForCompletion', { threadId: thread.id });
  const next = windows(await read()).find(w => w.windowDurationMins === 300)?.resetsAt;
  return next > now() ? { status: 'sent', next } : { status: 'unconfirmed' };
}

export async function runCycle(home, binary, request, active) {
  const cwd = await mkdtemp(path.join(tmpdir(), 'powertools-cycle-'));
  let child;
  try {
    const env = { ...process.env, CODEX_HOME: home };
    delete env.OPENAI_API_KEY;
    delete env.CODEX_API_KEY;
    const args = ['app-server', '--stdio', '-c', 'web_search="disabled"', '-c', 'mcp_servers={}'];
    for (const feature of ['hooks', 'plugins', 'apps', 'shell_tool', 'memories', 'multi_agent'])
      args.push('--disable', feature);
    child = spawn(binary, args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] });
    const pending = new Map();
    const completed = new Map();
    let serial = 0;
    let fail;
    const failure = new Promise((_, reject) => { fail = reject; });
    const stopped = () => fail(Error('Codex CLI disconnected'));
    child.on('error', stopped).on('close', stopped);
    child.stdin.on('error', stopped);
    const send = msg => child.stdin.write(JSON.stringify(msg) + '\n');
    createInterface({ input: child.stdout }).on('line', line => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (msg.method === 'turn/completed') {
        const { threadId, turn } = msg.params;
        completed.set(threadId, turn);
        pending.get(threadId)?.(turn);
      } else if (!msg.method && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      } else if (msg.method && msg.id != null) {
        send({ id: msg.id, error: { code: -32601, message: 'Unsupported request' } });
      }
    });
    const rpc = async (method, params) => {
      if (method === 'waitForCompletion') {
        const turn = completed.get(params.threadId) ?? await new Promise(resolve => pending.set(params.threadId, resolve));
        if (turn.status !== 'completed') throw Error('Turn failed');
        return;
      }
      const id = ++serial;
      const result = new Promise(resolve => pending.set(id, resolve));
      send({ id, method, params });
      const reply = await result;
      if (reply.error) throw Error(method + ' failed');
      return reply.result;
    };
    const timer = setTimeout(() => fail(Error('Timed out')), 90000);
    try {
      return await Promise.race([failure, (async () => {
        await rpc('initialize', { clientInfo: { name: 'codex-powertools', version: '1' }, capabilities: { experimentalApi: true } });
        send({ method: 'initialized' });
        return checkCycle(request, rpc, () => claim(home, request), active);
      })()]);
    } finally { clearTimeout(timer); }
  } finally {
    child?.kill();
    await rm(cwd, { recursive: true, force: true });
  }
}

export function createCycleRunner(home, app) {
  let busy = false, last = null, retryAt = 0, current = '';
  return {
    get result() { return last; },
    tick(requests) {
      const req = requests.find(r => typeof r?.accountId === 'string' && typeof r.userId === 'string'
        && Number.isSafeInteger(r.due) && r.due > 0 && r.due <= Date.now() / 1000);
      current = req ? JSON.stringify([req.accountId, req.userId, req.due]) : '';
      if (!req || busy || (last?.key === current && Date.now() < retryAt)) return;
      const key = current;
      busy = true;
      (async () => {
        const bundled = path.join(app ?? '/Applications/ChatGPT.app', 'Contents/Resources/codex-cli/bin/codex');
        const binary = await access(bundled).then(() => bundled, () => 'codex');
        return runCycle(home, binary, req, () => current === key);
      })().catch(() => ({ status: 'error' })).then(result => {
        last = { ...req, ...result, key };
        retryAt = Date.now() + 60000;
        busy = false;
      });
    }
  };
}
