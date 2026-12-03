import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkCycle, runCycle } from '../desktop/quota-cycle.mjs';

const request = { accountId: 'acct', userId: 'user', due: 100 };
const fresh = {
  accountId: 'acct', ordinaryUsageAllowed: true, rateLimits: {
    primary: { windowDurationMins: 300, usedPercent: 0, resetsAt: 100 },
    secondary: { windowDurationMins: 10080, usedPercent: 30, resetsAt: 100000 }
  }
};
const identity = { account: { type: 'chatgpt' }, userId: 'user' };

test('check current subscription, weekly allowance and five-hour window before reserving a turn', async () => {
  const cases = [
    [{ ...identity, userId: 'other' }, fresh, 'account'],
    [identity, { ...fresh, accountId: 'other' }, 'account'],
    [identity, { ...fresh, ordinaryUsageAllowed: null }, 'blocked'],
    [identity, { ...fresh, rateLimits: { ...fresh.rateLimits, secondary: { windowDurationMins: 10080, usedPercent: 100 } } }, 'blocked'],
    [identity, { ...fresh, rateLimits: { secondary: fresh.rateLimits.secondary } }, 'unavailable'],
    [identity, { ...fresh, rateLimits: { primary: { ...fresh.rateLimits.primary, resetsAt: 3000 } } }, 'scheduled']
  ];
  for (const [account, limits, status] of cases) {
    const rpc = async method => {
      if (method === 'account/read') return account;
      assert.equal(method, 'account/rateLimits/read');
      return limits;
    };
    const result = await checkCycle(request, rpc, assert.fail, () => true, () => 101);
    assert.equal(result.status, status);
  }
});

test('concurrent watchers and restart send just one ephemeral turn and use the server reset', { skip: process.platform === 'win32' }, async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'cycle-test-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const cli = path.join(home, 'codex');
  const due = Math.floor(Date.now()/1000) - 10;
  await writeFile(cli, `#!/usr/bin/env node
const {createInterface} = require('node:readline');
const fs = require('node:fs');
const path = require('node:path');
const send = x => console.log(JSON.stringify(x));
let done = false;
createInterface({input:process.stdin}).on('line', line => {
  const {id,method,params} = JSON.parse(line);
  if (id == null) return;
  let result = {};
  if (method === 'account/read') result = ${JSON.stringify(identity)};
  if (method === 'account/rateLimits/read') {
    result = ${JSON.stringify(fresh)};
    result.rateLimits.primary.resetsAt = done ? ${due + 18000} : ${due};
  }
  if (method === 'thread/start') {
    if (!params.ephemeral || params.sandbox !== 'read-only' || params.approvalPolicy !== 'never') process.exit(3);
    result = {thread:{id:'test'}};
  }
  if (method === 'turn/start') {
    fs.writeFileSync(path.join(process.env.CODEX_HOME, 'sent'), 'yes', {flag:'wx'});
    done = true;
    send({method:'turn/completed',params:{threadId:'test',turn:{status:'completed'}}});
  }
  send({id,result});
});
`, { mode: 0o700 });
  const run = () => runCycle(home, cli, { ...request, due }, () => true);
  const results = await Promise.all([run(), run()]);
  assert.deepEqual(results.map(r => r.status).sort(), ['sent', 'unconfirmed']);
  assert.equal(results.find(r => r.status === 'sent').next, due + 18000);
  assert.equal((await run()).status, 'unconfirmed');
});
