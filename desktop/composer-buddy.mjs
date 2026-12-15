// Serialized into the renderer. The sprite faces right and uses the boot line as its origin.
export function mountComposerBuddy(layer, root) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return { update() {}, dispose() {} };
  canvas.width = 44;
  canvas.height = 30;
  const preview = layer.parentElement.id === 'composer-effect-sample';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'pointer-events:none;image-rendering:pixelated;position:' +
    (preview ? 'absolute;bottom:100%' : 'fixed;top:0;left:0;z-index:2');
  // Native composer surfaces can clip their descendants. Keep the sample in its own panel.
  if (preview) {
    layer.style.overflow = 'visible';
    root.append(canvas);
  } else document.body.append(canvas);

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false, dark = false, timer, pointer, center, baseline, facing = 1;
  let sizePercent = 100, scale = 0;
  const start = performance.now();
  let greeting = -Infinity;
  const light = '#cbffeb', orange = '#ff8548';
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(22 + (facing > 0 ? x - 14 : 14 - x - w), y + 5, w, h);
  }
  function ease(n) {
    n = Math.max(0, Math.min(1, n));
    return n * n * (3 - 2 * n);
  }

  function car(t, ink, moving) {
    const spin = moving ? Math.floor(t * 14) % 2 : 0;
    const red = '#df4537', gold = '#ffb83e';
    // Exhaust puffs, spoiler, windscreen and a two-tone roadster.
    if (moving) {
      rect(-7, 17 + spin, 4, 1, '#78cddb');
      rect(-5, 20 - spin, 3, 1, '#a1dfe6');
    }
    rect(-2, 13, 6, 2, ink);
    rect(-2, 13, 5, 1, orange);
    rect(1, 15, 2, 3, ink);
    rect(21, 12, 2, 5, ink);
    rect(23, 14, 2, 3, '#87d8f1');
    rect(0, 16, 27, 6, ink);
    rect(-1, 17, 31, 5, ink);
    rect(1, 16, 19, 2, red);
    rect(0, 17, 28, 4, red);
    rect(3, 17, 24, 2, orange);
    rect(9, 18, 10, 2, '#fff1c8');
    rect(11, 18, 2, 2, red);
    rect(0, 18, 2, 1, gold);
    rect(26, 17, 3, 2, '#fff1aa');
    rect(28, 20, 2, 1, '#9eb3c3');
    for (const wheel of [5, 23]) {
      rect(wheel - 3, 19, 6, 4, ink);
      rect(wheel - 2, 18, 4, 6, ink);
      rect(wheel - 1, 20, 2, 2, '#c3d8e4');
      rect(wheel - 1 + spin, 20 + spin, 1, 1, '#54718c');
    }
    rect(18, 14, 3, 2, ink);
    rect(18, 14, 2, 1, '#57d9bb');
  }

  function draw() {
    const box = layer.getBoundingClientRect();
    scale = Math.min((preview ? 2.1 : 2.8) * sizePercent / 100, box.width / 56);
    const now = performance.now();
    const t = motion.matches ? 0 : (now - start) / 1000 % 24;
    const walking = t >= 1.3 && t < 3.3;
    const driving = t >= 3.7 && t < 13.7;
    const boarding = t >= 3.4 && t < 4;
    const exiting = t >= 13.4 && t < 14;
    // Each leg includes a short stop for the turn. Distances follow the current width.
    const leg = Math.min(3, Math.floor(Math.max(0, t - 4) / 2.3));
    const progress = ease((t - 4 - leg * 2.3) / 2.05);
    const moving = driving && progress > 0 && progress < 1;
    const position = t < 4 ? 1 - .32 * ease((t - 1.3) / 2)
      : leg === 0 ? .68 * (1 - progress) : leg % 2 ? progress : 1 - progress;
    facing = walking || (driving && leg % 2 === 0) ? -1 : 1;
    const left = Math.round((box.width - 44 * scale) * position);
    center = box.left + left + 22 * scale;
    baseline = box.top;
    canvas.style.width = 44 * scale + 'px';
    canvas.style.height = 30 * scale + 'px';
    if (preview) {
      canvas.style.left = left + 'px';
      canvas.style.bottom = 'calc(100% - ' + scale + 'px)';
    } else {
      canvas.style.transform = 'translate(' + Math.round(box.left + left) + 'px,' + Math.round(box.top - 29 * scale) + 'px)';
    }
    const age = motion.matches ? Infinity : (now - greeting) / 1000;
    const awake = pointer && !motion.matches && now - pointer.time < 3500;
    const sleep = t > 17 && t < 23 && !awake && age > 2;
    const surprise = age < .5 && !driving && !boarding && !exiting;
    const jump = surprise || boarding || exiting;
    const wave = !jump && !driving && (age < 2 || (t > 14 && t < 15.5));
    const step = walking ? Math.round(Math.sin(t * 15)) : 0;
    const arc = boarding ? (t - 3.4) / .6 : exiting ? (t - 13.4) / .6 : age * 2;
    const lift = jump ? Math.round(6 * Math.sin(arc * Math.PI)) : driving ? 2 : Math.abs(step);
    const bob = Math.sin(t * (sleep ? 2 : moving ? 22 : 4)) < -.4 ? 1 : 0;
    const look = driving || walking ? 1 : awake ? facing * Math.sign(pointer.x - center) : Math.round(Math.sin(t * 1.2));
    const x = 14 + (jump || sleep ? 0 : look);
    const y = 8 - lift + bob + (sleep ? 2 : 0);
    const ink = dark ? '#132039' : '#1c3546';
    const mint = dark ? '#77efce' : '#57d9bb';
    const shade = '#239c93';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    rect(driving ? 0 : 6, 24, driving ? 28 : 16, 1, dark ? '#0005' : '#20395225');
    if (!driving) {
      for (const side of [-1, 1]) {
        const foot = 12 + side * (jump ? 4 : 3 + step);
        const heel = 21 - lift + (side === step ? 1 : 0);
        rect(foot, heel, 4, 3, ink);
        rect(foot + 1, heel, 2, 2, shade);
        rect(foot + (side > 0 ? 3 : -1), heel + 2, 2, 1, ink);
      }
    }
    rect(9, 17 - lift, 10, 5, ink);
    rect(10, 18 - lift, 8, 3, mint);
    rect(13, 19 - lift, 2, 2, shade);
    rect(6, y + 10, 5, 2, '#e35631');
    rect(moving ? 0 : 4, y + 10 + (bob || jump ? -1 : 1), moving ? 7 : 3, 2, orange);
    rect(9, y + 9, 10, 2, orange);
    rect(10, y + 9, 3, 1, '#ffd087');

    // A spring antenna bends towards the pointer.
    rect(x - 1, y - 2, 2, 3, ink);
    rect(x - 1 + look, y - 3, 2, 2, ink);
    rect(x - 1 + look, y - 4, 3, 2, orange);
    rect(x - 1 + look, y - 4, 1, 1, '#ffdd90');
    rect(x - 7, y, 14, 9, ink);
    rect(x - 8, y + 1, 16, 7, ink);
    rect(x - 7, y + 1, 14, 7, shade);
    rect(x - 6, y + 1, 12, 6, mint);
    rect(x - 5, y + 1, 5, 1, light);
    rect(x - 5, y + 2, 10, 5, '#11263b');
    const blink = t % 3.7 > 3.52;
    for (const side of [-1, 1]) {
      const eye = x + side * 2 + (sleep || jump || wave ? 0 : look);
      if (wave) {
        rect(eye - 1, y + 4, 1, 1, light);
        rect(eye + 1, y + 4, 1, 1, light);
        rect(eye, y + 3, 1, 1, light);
      } else if (sleep || blink) rect(eye - 1, y + 5, 3, 1, light);
      else rect(eye - (jump ? 1 : 0), y + 3 + (awake && pointer.y > baseline - scale * 12 ? 1 : 0), jump ? 2 : 1, jump ? 3 : 2, light);
      if (!sleep) rect(x + side * 4, y + 5, 1, 1, '#ff9885');

      if (driving) continue;
      const raised = jump || (wave && side === 1);
      const hand = 13 + side * (raised ? 9 : 6) + (raised && wave ? Math.round(Math.sin(t * 16)) : 0);
      rect(13 + side * 6, 18 - lift, 3, 2, ink);
      if (raised) rect(hand - side, 16 - lift, 2, 3, ink);
      const wrist = (raised ? 14 : 19) - lift;
      rect(hand - 1, wrist, 4, 3, ink);
      rect(hand, wrist, 2, 2, mint);
    }
    if (driving) {
      car(t, ink, moving);
      // A double toot when the pointer gets close on a drive.
      if (age < .65 && age % .34 < .23) {
        rect(30, 12, 1, 3, orange);
        rect(32, 11, 1, 5, orange);
        rect(34, 10, 1, 7, orange);
      }
    }
    if (boarding || exiting) {
      for (const px of [0, 27]) {
        rect(px, 16 - lift, 1, 5, orange);
        rect(px - 2, 18 - lift, 5, 1, '#ffcb56');
      }
    }
    if (sleep) {
      const z = 6 - Math.floor(t * 3 % 5);
      rect(21, z, 3, 1, shade);
      rect(22, z + 1, 1, 1, shade);
      rect(21, z + 2, 3, 1, shade);
    } else if (surprise) {
      rect(2, 3, 2, 4, orange);
      rect(2, 8, 2, 1, orange);
    }
  }

  function move(event) {
    if (!visible || event.pointerType === 'touch' || motion.matches) return;
    const x = event.clientX, y = event.clientY;
    const near = Math.abs(x - center) < 11 * scale && y < baseline && y > baseline - 22 * scale;
    const time = performance.now();
    if (near && !pointer?.near && time - greeting > 2200) greeting = time;
    pointer = { x, y, near, time };
  }
  function refresh() {
    clearInterval(timer);
    canvas.hidden = !visible || document.hidden;
    if (canvas.hidden) return;
    draw();
    if (!motion.matches) timer = setInterval(draw, 1000 / 30);
  }
  function reposition() {
    if (motion.matches && visible && !document.hidden) draw();
  }
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  });
  canvas.hidden = true;
  observer.observe(layer);
  const size = new ResizeObserver(reposition);
  size.observe(layer);
  document.addEventListener('pointermove', move, { passive:true, capture:true });
  document.addEventListener('scroll', reposition, true);
  document.addEventListener('visibilitychange', refresh);
  motion.addEventListener('change', refresh);
  return {
    update(button, isDark, percent = 100) {
      if (dark !== isDark || sizePercent !== percent) {
        dark = isDark;
        sizePercent = percent;
        refresh();
      } else reposition();
    },
    dispose() {
      visible = false;
      clearInterval(timer);
      canvas.remove();
      observer.disconnect();
      size.disconnect();
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('scroll', reposition, true);
      document.removeEventListener('visibilitychange', refresh);
      motion.removeEventListener('change', refresh);
    }
  };
}
