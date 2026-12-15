import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { mountComposerBuddy } from '../desktop/composer-buddy.mjs';

test('serialized buddy walks, drives both ways and pauses offscreen or with reduced motion', () => {
  let now = 0, tick, intersect;
  const frame = [];
  const context = {
    clearRect() { frame.length = 0; },
    fillRect(...rect) { frame.push(rect); }
  };
  const canvas = {
    style: {}, getContext: () => context, setAttribute() {}, remove() {},
  };
  const doc = Object.assign(new EventTarget(), { createElement: () => canvas, body: { append() {} } });
  const layer = { parentElement: {}, getBoundingClientRect: () => ({ left: 0, top: 200, width: 640 }) };
  const motion = new EventTarget();
  class Observer { observe() {} disconnect() {} }
  const mount = runInNewContext('(' + mountComposerBuddy + ')', {
    document: doc,
    performance: { now: () => now },
    setInterval(fn) { tick = fn; return fn; },
    clearInterval(fn) { if (tick === fn) tick = null; },
    ResizeObserver: Observer,
    IntersectionObserver: class extends Observer {
      constructor(callback) { super(); intersect = isIntersecting => callback([{ isIntersecting }]); }
    },
    matchMedia: () => motion
  });
  const buddy = mount(layer, {});
  intersect(true);
  const left = () => Number(canvas.style.transform.match(/translate\((\d+)px/)[1]);
  const start = left();
  assert.equal(canvas.style.height, '84px');
  assert.ok(canvas.style.transform.endsWith('119px)'));
  doc.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: start + 62, clientY: 150 }));
  now = 250;
  tick();
  assert.ok(frame.some(([, , w, h]) => w === 2 && h === 4), 'surprise mark');
  now = 3200;
  tick();
  assert.ok(left() < start);
  now = 6100;
  tick();
  assert.equal(left(), 0);
  assert.ok(frame.some(([, , w]) => w === 31), 'car chassis');
  now = 8400;
  tick();
  assert.equal(left(), start);
  now = 14500;
  tick();
  assert.ok(!frame.some(([, , w]) => w === 31));
  intersect(false);
  assert.equal(tick, null);
  intersect(true);
  motion.matches = true;
  motion.dispatchEvent(new Event('change'));
  assert.equal(tick, null);
  assert.ok(frame.length);
  buddy.update(null, false, 150);
  assert.equal(canvas.style.height, '126px');
  assert.equal(left(), 455);
  buddy.update(null, false, 50);
  assert.equal(canvas.style.height, '42px');
  assert.equal(left(), 578);
  assert.equal(tick, null);
  buddy.update(null, false, 100);
  layer.getBoundingClientRect = () => ({ left: 10, top: 300, width: 140 });
  doc.dispatchEvent(new Event('scroll'));
  assert.equal(canvas.style.width, '110px');
  assert.equal(canvas.style.transform, 'translate(40px,228px)');
  motion.matches = false;
  motion.dispatchEvent(new Event('change'));
  assert.equal(typeof tick, 'function');
  buddy.dispose();
  assert.equal(tick, null);
});
