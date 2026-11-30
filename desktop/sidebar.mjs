import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { buildReport } from './report.mjs';
import { runOnCodexPages } from './cdp.mjs';
import { installSidebar } from './renderer.mjs';
import { installRecords } from './requests-quota.mjs';
import { installAppearance } from './appearance.mjs';
import { mountComposerBeam } from './composer-beam.mjs';
import { createBeamProgram } from './vendor/agy/composer-gl.mjs';

async function main() {
  const { values } = parseArgs({ options: { port: { type:'string' }, home: { type:'string' },
    remove: { type:'boolean' }, watch: { type:'boolean' } } });
  if (values.remove) {
    for (const r of await runOnCodexPages(values.port,installSidebar,null)) console.log(r.removed ? '已移除 Powertools' : '此页面未挂载 Powertools');
    return;
  }
  const [template, beamCss] = await Promise.all(['./overview.html','./vendor/agy/sidebar-beam.css']
    .map(file => readFile(new URL(file,import.meta.url),'utf8')));
  const instance = randomUUID();
  const helpers = [installRecords, installAppearance, mountComposerBeam, createBeamProgram];
  const cache = values.watch ? new Map() : undefined;
  let status = '', report;
  do {
    let interval = 30000;
    try {
      if (!report || Date.now() - Date.parse(report.generatedAt) >= 30000) report = await buildReport({ home:values.home, cache });
      const results = await runOnCodexPages(values.port,installSidebar,{ instance, template, beamCss, report },helpers);
      const message = results.some(r => r.visible) ? 'Codex Powertools 入口已显示' : '等待 Codex 侧栏出现';
      if (message !== status) console.log(message);
      status = message;
    } catch (err) {
      if (!values.watch) throw err;
      interval = 2000;
      if (status !== err.message) console.error(err.message + ' · 等待重新连接');
      status = err.message;
    }
    if (values.watch) await delay(interval);
  } while (values.watch);
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
