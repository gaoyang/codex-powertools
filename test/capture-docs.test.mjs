import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGifCommand,
  clampClip,
  createCdpSession,
  helpText,
  parseCaptureArgs,
  unionRects
} from '../scripts/capture-docs.mjs';

test('parseCaptureArgs parses defaults and custom options', () => {
  const defaults = parseCaptureArgs([]);
  assert.equal(defaults.help, false);
  assert.deepEqual(defaults.targets, ['overview', 'settings', 'entry']);
  assert.equal(defaults.gif, false);
  assert.equal(defaults.sanitize, true);
  assert.equal(defaults.annotate, true);
  assert.equal(defaults.raw, false);
  assert.equal(defaults.lang, 'keep');

  const withGif = parseCaptureArgs(['--gif', '--antigravity', '--lang', 'both', '--no-sanitize', '--no-annotate', '--port', '9222', '--entry-height', '420']);
  assert.deepEqual(withGif.targets, ['overview', 'settings', 'entry', 'codex-mentions', 'buddy']);
  assert.equal(withGif.gif, true);
  assert.equal(withGif.lang, 'both');
  assert.equal(withGif.entryHeight, 420);
  assert.equal(withGif.sanitize, false);
  assert.equal(withGif.annotate, false);
  assert.equal(withGif.port, 9222);

  const onlyBuddy = parseCaptureArgs(['--only', 'buddy,settings,buddy', '--fps', '12', '--duration', '4']);
  assert.deepEqual(onlyBuddy.targets, ['buddy', 'settings']);
  assert.equal(onlyBuddy.gif, true);
  assert.equal(onlyBuddy.fps, 12);
  assert.equal(onlyBuddy.duration, 4);
});

test('parseCaptureArgs validates invalid values', () => {
  assert.throws(() => parseCaptureArgs(['--port', '70000']), /--port/);
  assert.throws(() => parseCaptureArgs(['--lang', 'ja']), /--lang/);
  assert.throws(() => parseCaptureArgs(['--period', 'year']), /--period/);
  assert.throws(() => parseCaptureArgs(['--only', 'unknown']), /未知的截图目标/);
  assert.throws(() => parseCaptureArgs(['--fps', '60']), /--fps/);
  assert.throws(() => parseCaptureArgs(['--duration', '0']), /--duration/);
  assert.equal(parseCaptureArgs(['--help']).help, true);
  assert.match(helpText(), /docs:capture/);
});

test('clampClip and unionRects bound rectangles inside the viewport', () => {
  const union = unionRects([
    { x: 100, y: 200, width: 300, height: 80 },
    { x: 120, y: 40, width: 260, height: 150 }
  ]);
  assert.deepEqual(union, { x: 100, y: 40, width: 300, height: 240 });

  const clip = clampClip({ x: -10, y: 15.2, width: 500, height: 900 }, { width: 400, height: 600, dpr: 2 }, 10);
  assert.deepEqual(clip, { x: 0, y: 5, width: 400, height: 595, scale: 1 });
});

test('buildGifCommand generates gifski and ffmpeg commands', () => {
  const gifski = buildGifCommand('gifski', { framesDir: '/tmp/f', outputPath: 'docs/assets/terminal-buddy.gif', fps: 15, maxWidth: 800 });
  assert.equal(gifski.cmd, 'gifski');
  assert.equal(gifski.expandGlob, true);
  assert.ok(gifski.args.includes('--fps'));
  assert.ok(gifski.args.includes('docs/assets/terminal-buddy.gif'));

  const ffmpeg = buildGifCommand('ffmpeg', { framesDir: '/tmp/f', outputPath: 'docs/assets/terminal-buddy.gif', fps: 15, maxWidth: 800 });
  assert.equal(ffmpeg.cmd, 'ffmpeg');
  assert.equal(ffmpeg.expandGlob, false);
  assert.ok(ffmpeg.args.some(a => a.includes('palettegen')));
  assert.ok(ffmpeg.args.some(a => a.includes("min(800,iw)")));
  assert.equal(buildGifCommand(null, {}), null);
});

test('createCdpSession sends Runtime.evaluate and Page.captureScreenshot', async () => {
  const sent = [];
  class FakeSocket {
    constructor() {
      queueMicrotask(() => this.onopen?.());
    }
    send(raw) {
      const msg = JSON.parse(raw);
      sent.push(msg);
      queueMicrotask(() => {
        if (msg.method === 'Runtime.evaluate') {
          this.onmessage?.({ data: JSON.stringify({ id: msg.id, result: { result: { value: { ok: 42 } } } }) });
        } else if (msg.method === 'Page.captureScreenshot') {
          this.onmessage?.({ data: JSON.stringify({ id: msg.id, result: { data: 'iVBORw0KGgo=' } }) });
        }
      });
    }
    close() {}
  }

  const cdp = await createCdpSession('ws://127.0.0.1:9222/devtools/page/1', { Socket: FakeSocket });
  const val = await cdp.evaluate(n => ({ ok: n }), 42);
  assert.deepEqual(val, { ok: 42 });
  const png = await cdp.capturePng({ x: 0, y: 0, width: 100, height: 100, scale: 2 });
  assert.equal(png, 'iVBORw0KGgo=');
  assert.equal(sent.length, 2);
  assert.equal(sent[1].params.clip.scale, 2);
  cdp.close();
});
