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
  let status = '';
  do {
    try {
      const report = await buildReport({ home:values.home });
      const results = await runOnCodexPages(values.port,installSidebar,{ instance, template, beamCss, report },helpers);
      const message = results.some(r => r.visible) ? 'Codex Powertools 入口已显示' : '等待 Codex 侧栏出现';
      if (message !== status) console.log(message);
      status = message;
    } catch (err) {
      if (!values.watch) throw err;
      if (status !== err.message) console.error(err.message + ' · 30 秒后重试');
      status = err.message;
    }
    if (values.watch) await delay(30000);
  } while (values.watch);
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
