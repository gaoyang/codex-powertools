import { watch } from 'node:fs';
import { parseArgs } from 'node:util';
import { isMainThread, Worker, workerData } from 'node:worker_threads';

function watchSidebar(values) {
  function start() {
    const worker = new Worker(new URL(import.meta.url), { workerData: values });
    worker.on('error', err => console.error(err));
    return worker;
  }
  let worker, timer;
  let reload = Promise.resolve();
  function scheduleReload() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      reload = reload.then(async () => {
        await worker.terminate();
        console.log('Powertools 源码已更新 · 重新挂载');
        worker = start();
      }).catch(err => console.error(err));
    }, 150);
  }
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const reportWatchError = err => console.error('无法监听 Powertools 源码：' + err.message);
  try {
    watch(new URL('./', import.meta.url), { ...options, recursive: true }, (event, file) => {
      if (!file || (/\.(mjs|html|css)$/.test(file) && !/^(preview(?:-responses)?|composer-border)\.mjs$/.test(file))) scheduleReload();
    }).on('error', reportWatchError);
    watch(new URL('../marketplace/plugins/powertools/', import.meta.url), options, (event, file) => {
      if (!file || file === 'history.mjs') scheduleReload();
    }).on('error', reportWatchError);
    worker = start();
  } catch (err) {
    controller.abort();
    throw err;
  }
}

async function main() {
  const values = isMainThread ? parseArgs({ options: { port: { type:'string' }, home: { type:'string' },
    remove: { type:'boolean' }, watch: { type:'boolean' }, 'preview-home': { type:'string' },
    offline: { type:'boolean' } } }).values : workerData;
  if (isMainThread && values.watch && !values.remove) {
    watchSidebar(values);
    return;
  }
  const { mountSidebar } = await import('./mount-sidebar.mjs');
  await mountSidebar(values);
}

main().catch(err => {
  if (!isMainThread) throw err;
  console.error(err.message);
  process.exitCode = 1;
});
