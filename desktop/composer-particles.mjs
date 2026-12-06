// This function is serialized into the Codex renderer by the sidebar mounter.
export function mountComposerParticles(layer, root) {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  const ctx = canvas.getContext('2d');
  if (!ctx) return { update() {}, dispose() {} };
  root.append(canvas);

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const palette = {
    light: {
      cyan: '#008d9f', ice: '#067eaf', blue: '#346fc2', pink: '#cc278a', violet: '#7347db',
      amber: '#be6612', coral: '#d64f39'
    },
    dark: {
      cyan: '#24e5fa', ice: '#b5f6ff', blue: '#5d9dff', pink: '#ff77cd', violet: '#a978ff',
      amber: '#ffb147', coral: '#ff765e'
    }
  };
  const clamp = n => Math.min(1, Math.max(0, n));
  const ease = n => n * n * (3 - 2 * n);
  const pitch = 5;
  const rowCount = 9;
  const columns = [];
  let w = 0, h = 0, frame = 0, time = 0, lastTime = 0;
  let tick = 0;
  let crossingStart = -1.05, duration = 2.65, previousDuration = duration;
  let fromLeft = true, drift = 0;
  let visible = false, dark = false, send = null;
  let pointer = null, attractor = null, sink = null, capture = 0;
  let firstArrival = null, charge = 0, chargedAt = null, pressedAt = null;
  let leftCorner, rightCorner;

  function cornerSize(value) {
    const [horizontal, vertical = horizontal] = value.split(' ');
    const resolve = (size, axis) => Math.min(axis / 2, (parseFloat(size) || 0) * (size.endsWith('%') ? axis / 100 : 1));
    return { x: resolve(horizontal, w), y: resolve(vertical, h) };
  }

  function resize() {
    w = layer.clientWidth;
    h = layer.clientHeight;
    const style = getComputedStyle(layer);
    leftCorner = cornerSize(style.borderBottomLeftRadius);
    rightCorner = cornerSize(style.borderBottomRightRadius);
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.ceil(w / pitch);
    while (columns.length < count) {
      columns.push(Array.from({ length: rowCount }, () => ({
        seed: Math.random(), phase: Math.random(), delay: Math.random() * 0.22, lift: 0
      })));
    }
    wake();
  }

  function bloom(x, y, radiusX, radiusY, color, opacity) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(radiusX, radiusY);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'transparent');
    ctx.fillStyle = gradient;
    ctx.globalAlpha = opacity;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  function wavePosition(t) {
    while (t - crossingStart >= duration) {
      crossingStart += duration;
      previousDuration = duration;
      duration = 2.30 + Math.random() * 0.90;
      drift = (Math.random() - 0.5) * 0.12;
      fromLeft = !fromLeft;
    }
    const age = t - crossingStart;
    // Keep moving after impact while the crest finishes rolling up the wall.
    const elapsed = age / duration;
    const rebound = ease(clamp(elapsed / 0.57));
    const surge = clamp((elapsed - 0.58) / 0.42) ** 2;
    // Vary the pace mid-crossing without shifting either turnaround point.
    const distance = 0.46 * elapsed + 0.26 * rebound + 0.28 * surge + drift * Math.sin(Math.PI * elapsed) ** 2;
    const center = 0.10 + 0.80 * (fromLeft ? distance : 1 - distance);
    const remaining = duration - age;
    const approaching = remaining < 0.64;
    const wallLeft = approaching ? !fromLeft : fromLeft;
    const bend = approaching ? ease(1 - remaining / 0.64) : 1 - ease(clamp(age / 0.78));
    const impact = 2.65 / (approaching ? duration : previousDuration);
    return { center, wallLeft, bend, impact };
  }

  function bendColumn(fromWall, bankWidth, corner, bend, impact) {
    const floor = h - 3;
    const cornerX = Math.max(corner.x, 3), cornerY = Math.max(corner.y, 3);
    const radiusX = cornerX - 3, radiusY = cornerY - 3;
    const quarterTurn = Math.PI / 2;
    const arc = quarterTurn * Math.hypot(radiusX, radiusY) / Math.SQRT2;
    const rise = Math.min(6 * impact, h * 0.08);
    const distance = fromWall / bankWidth * (rise + arc + Math.max(0, bankWidth - cornerX));
    // Bend the entire grid column, rotating its thickness along the corner's inward normal.
    let x, y, inwardX, inwardY;
    if (distance < rise) {
      x = 3;
      y = h - cornerY - rise + distance;
      inwardX = 1;
      inwardY = 0;
    } else if (distance < rise + arc) {
      const angle = (1 - (distance - rise) / arc) * quarterTurn;
      inwardX = Math.sin(angle);
      inwardY = Math.cos(angle);
      x = cornerX - radiusX * inwardX;
      y = h - cornerY + radiusY * inwardY;
    } else {
      x = cornerX + distance - rise - arc;
      y = floor;
      inwardX = 0;
      inwardY = 1;
    }
    return {
      x: fromWall + (x - fromWall) * bend,
      y: floor + (y - floor) * bend,
      inwardX: inwardX * bend,
      inwardY: 1 - (1 - inwardY) * bend
    };
  }

  function flowToSend(x, y, button, progress, seed, phase) {
    const direction = button.x < x ? -1 : 1;
    const horizontal = Math.abs(button.x - x);
    const edgeY = Math.max(button.y, h - (4 + seed * 5));
    const rise = edgeY - button.y;
    const radius = Math.min(8 + seed * 8, horizontal * 0.55, rise * 0.78);
    const run = horizontal - radius;
    const arc = radius * Math.PI / 2;
    const length = run + arc + rise - radius;
    // Give the turn and climb time to read even when the initial run spans the whole input.
    const bias = rise > 0 ? Math.max(1, Math.log1p(-run / length) / Math.log(0.28)) : 1;
    const distance = length * (1 - (1 - progress) ** bias);
    let nextX, nextY, normalX, normalY;
    if (distance < run) {
      nextX = x + direction * distance;
      nextY = edgeY;
      normalX = 0;
      normalY = 1;
    } else if (distance < run + arc) {
      const angle = (distance - run) / radius;
      normalX = direction * Math.sin(angle);
      normalY = Math.cos(angle);
      nextX = button.x - direction * radius + radius * normalX;
      nextY = edgeY - radius * (1 - normalY);
    } else {
      nextX = button.x;
      nextY = edgeY - radius - (distance - run - arc);
      normalX = direction;
      normalY = 0;
    }
    const sway = Math.sin(phase + progress * Math.PI * 5) * Math.sin(progress * Math.PI) * (1.2 + seed * 2.7);
    const entry = 1 - ease(clamp(progress / 0.24));
    return { x: nextX + normalX * sway, y: nextY + normalY * sway + (y - edgeY) * entry };
  }

  function trail(x, y, dx, dy, dt, color, opacity) {
    const distance = Math.hypot(dx, dy);
    const length = Math.min(dark ? 34 : 26, distance * (dark ? 0.10 : 0.065) / dt);
    if (length < (dark ? 2.3 : 3)) return;
    const endX = x - dx * length / distance;
    const endY = y - dy * length / distance;
    const gradient = ctx.createLinearGradient(x, y, endX, endY);
    gradient.addColorStop(0, dark ? '#e7faff' : color);
    if (dark) {
      gradient.addColorStop(0.16, color);
      gradient.addColorStop(0.44, color);
    }
    gradient.addColorStop(1, 'transparent');
    ctx.strokeStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(endX, endY);
    if (dark) {
      ctx.globalAlpha = opacity * 0.21;
      ctx.lineWidth = 4.3;
      ctx.stroke();
    }
    ctx.globalAlpha = opacity * (dark ? 0.94 : 0.70);
    ctx.lineWidth = dark ? 1.7 : 1.35;
    ctx.stroke();
  }

  function chargePixel(x, y, size, color, opacity) {
    ctx.fillStyle = color;
    ctx.globalAlpha = opacity;
    ctx.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size);
  }

  function drawChargeLaunch(button, colors, press) {
    const rise = ease(press);
    const flash = Math.sin(Math.PI * press);
    const y = button.y - (button.radius + 15) * rise;
    const length = 6 + 11 * rise;
    const wake = ctx.createLinearGradient(button.x, y, button.x, y + length);
    wake.addColorStop(0, colors.ice);
    wake.addColorStop(0.34, colors.cyan);
    wake.addColorStop(1, 'transparent');
    ctx.fillStyle = wake;
    ctx.globalAlpha = flash;
    ctx.fillRect(Math.round(button.x - 1), Math.round(y), 2, length);
    bloom(button.x, y, 7, 8, colors.cyan, flash * (dark ? 0.76 : 0.45));
    chargePixel(button.x - 5 * rise, y + 4, 2, colors.violet, flash * 0.8);
    chargePixel(button.x + 7 * rise, y + 8, 2, colors.pink, flash * 0.7);
  }

  function drawSendCharge(button, colors, t, press, absorbing) {
    const half = 16, count = half * 2;
    const full = charge >= 0.95;
    const breath = full ? 0.88 + 0.12 * Math.sin(t * 4.1) : 1;
    const shrink = 1 - ease(press) * 0.66;
    const radius = (button.radius + 3 + (breath - 1) * 1.7) * shrink;
    const room = Math.min(button.x, w - button.x, button.y, h - button.y) - 1;
    const outerRadius = Math.min(radius + 4 * shrink, room);
    const fade = 1 - ease(clamp((press - 0.60) / 0.40));
    const scan = ((t - (chargedAt ?? t)) * 0.68 % 1 + 1) % 1 * count;
    for (let i = 0; i < count; i++) {
      const step = Math.min(i, count - i);
      const fill = ease(clamp(charge * (half + 1) - step));
      if (fill <= 0) continue;
      const angle = i * Math.PI / half;
      const sine = Math.sin(angle), cosine = Math.cos(angle);
      const color = step < 5 ? colors.cyan : step < 10 ? colors.violet : colors.pink;
      const scanned = full ? 1 - clamp(((scan - i + count) % count) / 6) : 0;
      const front = absorbing && !full ? 1 - clamp(Math.abs(charge * half - step) / 2.8) : 0;
      const energy = Math.max(scanned, front);
      const opacity = fade * fill * breath * (0.54 + energy * 0.46);
      const x = button.x + sine * radius, y = button.y + cosine * radius;
      chargePixel(x, y, 4, color, opacity * (dark ? 0.24 : 0.14));
      chargePixel(x, y, energy > 0.70 ? 3 : 2, energy > 0.80 ? colors.ice : color, opacity);

      // Short groups of pixels on a second radius give the charge two distinct tracks.
      if (outerRadius > radius + 1 && (step >= 3 && step <= 5 || step >= 10 && step <= 12)) {
        chargePixel(button.x + sine * outerRadius, button.y + cosine * outerRadius, 2,
          energy > 0.65 ? colors.ice : color, opacity * (0.50 + energy * 0.35));
      }
    }
    if (press > 0) {
      drawChargeLaunch(button, colors, press);
    } else if (absorbing && !full) {
      const angle = charge * Math.PI;
      const y = button.y + Math.cos(angle) * radius;
      const offset = Math.sin(angle) * radius;
      const flash = ease(clamp(charge / 0.16)) * (dark ? 0.52 : 0.31);
      bloom(button.x - offset, y, 8, 8, colors.cyan, flash);
      bloom(button.x + offset, y, 8, 8, colors.pink, flash);
    } else if (chargedAt !== null && t - chargedAt < 0.38) {
      const sweep = (t - chargedAt) / 0.38;
      const flash = Math.sin(Math.PI * sweep);
      const apex = button.y - radius;
      const scatter = ease(sweep);
      bloom(button.x, apex, 10, 7, colors.ice, flash * (dark ? 0.74 : 0.43));
      for (let i = -2; i <= 2; i++) {
        chargePixel(button.x + i * (3 + scatter * 6), apex - scatter * (10 - Math.abs(i) * 2),
          i === 0 ? 3 : 2, i % 2 ? colors.cyan : colors.ice, flash * 0.92);
      }
    }
  }

  function draw(now) {
    frame = 0;
    if (!visible || document.hidden || !w || !h) return;
    const reduced = motion.matches;
    const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
    lastTime = now;
    tick++;
    if (!reduced) time += dt;
    const t = reduced ? 0 : time;
    const mouse = reduced ? null : pointer;
    const absorbing = mouse?.overSend;
    if (absorbing) sink = mouse.center;
    capture = reduced ? 0 : clamp(capture + dt * (absorbing ? 1.40 : -1.70));
    ctx.clearRect(0, 0, w, h);
    const colors = palette[dark ? 'dark' : 'light'];
    if (capture === 0) firstArrival = null;
    if (capture === 1) firstArrival ??= 0.76;
    const press = reduced || pressedAt === null ? 0 : clamp((now - pressedAt) / 215);
    if (reduced || press === 1) {
      pressedAt = null;
      charge = 0;
      chargedAt = null;
    }
    const desiredCharge = firstArrival === null ? 0 : ease(clamp((capture - firstArrival) / (1 - firstArrival)));
    charge += (desiredCharge - charge) * Math.min(1, dt * 13);
    if (charge >= 0.95) chargedAt ??= t;
    else if (charge < 0.86) chargedAt = null;
    if (sink && charge > 0.005) drawSendCharge(sink, colors, t, press, absorbing);
    if (!reduced) frame = requestAnimationFrame(draw);
    const { center: waveCenter, wallLeft, bend: waveBend, impact } = wavePosition(time);
    if (capture === 1) return;
    const waveWidth = 0.31 + 0.025 * Math.sin(t * 1.8);
    const bend = reduced ? 0 : waveBend;
    const glow = (1 - capture) ** 3 * (dark ? 1 : 0.55);
    const corner = wallLeft ? leftCorner : rightCorner;
    const bankWidth = Math.min(w / 2, Math.max(corner.x + 18, Math.min(w * 0.15, 78)));
    bloom(w * waveCenter, h, w * 0.35, 27, colors.cyan, glow * 0.22);
    bloom(w * waveCenter, h - 9, w * 0.25, 18, colors.pink, glow * 0.12);

    const hover = mouse && !mouse.outside && !absorbing ? mouse : null;
    const near = hover ? ease(clamp((118 - (h - hover.y)) / 55)) : 0;
    const plumeRadius = Math.min(96, w * 0.22);
    if (hover) {
      attractor ??= { x: hover.x, y: hover.y, strength: 0 };
      const follow = Math.min(1, dt * 19);
      attractor.x += (hover.x - attractor.x) * follow;
      attractor.y += (hover.y - attractor.y) * follow;
    }
    const settle = Math.min(1, dt * 9);
    if (attractor) {
      attractor.strength = reduced ? 0 : attractor.strength + (near - attractor.strength) * settle;
      if (attractor.strength > 0.01) {
        bloom(attractor.x, h - 5, plumeRadius * 1.6, 23, colors.blue, glow * attractor.strength * 0.19);
      }
    }
    const liftTarget = attractor ? Math.max(h - Math.min(42, h * 0.48), Math.min(attractor.y + 2, h - 10)) : h;

    for (let col = 0; col * pitch < w; col++) {
      const baseX = col * pitch;
      const u = baseX / w;
      const towardWall = wallLeft ? u < waveCenter : u > waveCenter;
      const width = waveWidth * (1 + bend * (towardWall ? 0.26 : -0.08));
      const distanceFromWave = Math.abs(u - waveCenter) / width;
      const envelope = ease(clamp(1 - distanceFromWave));
      const wave = 4.0 + 0.66 * Math.sin(t * 3.1 - u * 29) + 0.42 * Math.sin(t * 5.5 + u * 46);
      const local = attractor ? clamp(1 - Math.abs(baseX - attractor.x) / plumeRadius) : 0;
      const localWave = attractor ? 3.9 * attractor.strength * Math.sqrt(ease(local)) : 0;
      const localLift = near * local ** 0.36;
      const wallDistance = wallLeft ? baseX : w - baseX;
      const bent = bend > 0 && wallDistance < bankWidth ? bendColumn(wallDistance, bankWidth, corner, bend, impact) : null;
      const height = 0.2 + Math.max(wave * Math.sqrt(envelope), localWave);
      const shimmer = 0.83 + 0.17 * Math.cos(t * 6 - u * 48);

      for (let row = 0; row < rowCount; row++) {
        const cell = columns[col][row];
        const level = height - row;
        const stray = row < 3 && cell.seed > 0.969;
        const fill = ease(clamp(level + (cell.seed - 0.5) * 0.75));
        const rise = row > 0 && cell.seed > 0.49 && (fill > 0.22 || cell.lift > 0.08)
          ? localLift : 0;
        cell.lift = reduced ? 0 : cell.lift + (rise - cell.lift) * settle;
        if (fill <= 0 && !stray && cell.lift < 0.02) continue;

        let x = baseX;
        let y = h - (row + 1) * pitch + 2;
        if (bent) {
          const fromWall = bent.x + row * pitch * bent.inwardX;
          x = wallLeft ? fromWall : w - fromWall;
          y = bent.y - row * pitch * bent.inwardY;
        }
        const phase = cell.phase * Math.PI * 2;
        const blink = 0.68 + 0.32 * Math.sin(t * 5 + phase);
        const brightness = (0.45 + cell.seed * 0.4 + blink * 0.15) * shimmer;
        const crest = row >= 3 && level < 1.6;
        const fringe = distanceFromWave > 0.7 && localWave < 1.2;
        const bodyColor = cell.seed > 0.77 ? colors.ice : colors.cyan;
        const crestColor = cell.seed > 0.16 ? colors.pink : colors.ice;
        const sparkColor = cell.phase > 0.72 ? colors.amber : colors.coral;
        let color = crest ? crestColor : bodyColor;
        if (fringe) color = cell.seed < 0.55 ? colors.blue : colors.violet;
        const alpha = Math.max(stray ? 0.24 * blink : 0, fill * brightness);

        // Lift a staggered set of cells along a narrowing path. The rest form the base of the wave.
        const flight = (t * (0.82 + 0.48 * cell.seed) + cell.phase) % 1;
        const lift = cell.lift * ease(clamp(flight / 0.87));
        if (attractor && lift > 0.01) {
          const wander = Math.sin(phase + t * 5) * lift * 12;
          x += (attractor.x - x) * lift * 0.91 + wander;
          y += (liftTarget - y) * lift + Math.cos(phase) * lift * 4;
        }

        const progress = ease(clamp((capture - cell.delay) / 0.78));
        if (sink && progress > 0) {
          ({ x, y } = flowToSend(x, y, sink, progress, cell.seed, phase));
        }
        const fade = 1 - ease(clamp((progress - 0.88) / 0.12));
        if (lift > 0.18) color = cell.phase > 0.42 ? sparkColor : bodyColor;
        const flightFade = 1 - ease(clamp((flight - 0.83) / 0.17)) * clamp(cell.lift * 1.8);
        const opacity = fade * flightFade * Math.max(alpha, lift * 0.86 * brightness);
        if (absorbing && firstArrival === null && progress > 0.35 && opacity > 0.1 &&
          Math.hypot(x - sink.x, y - sink.y) < sink.radius + 3) firstArrival = capture;
        const flyingToButton = progress > 0.005 && cell.seed > 0.72;
        const flyingNearMouse = lift > 0.10 && flight > 0.10 && cell.seed > 0.83;
        if (!reduced && opacity > 0.08 && cell.tick === tick - 1 && (flyingToButton || flyingNearMouse)) {
          const trailColor = flyingToButton && cell.phase > 0.42 ? sparkColor : color;
          trail(x, y, x - cell.x, y - cell.y, dt, trailColor, opacity);
        }
        cell.x = x;
        cell.y = y;
        cell.tick = tick;
        if (opacity <= 0) continue;
        ctx.fillStyle = color;
        // Snap both the core and halo to whole CSS pixels, including in flight.
        const size = Math.max(1, Math.round((fill > 0 ? 3 : 2) * (1 - 0.65 * progress)));
        const left = Math.round(x - size / 2), top = Math.round(y - size / 2);
        ctx.globalAlpha = opacity * (dark ? 0.19 : 0.12);
        ctx.fillRect(left - 1, top - 1, size + 2, size + 2);
        ctx.globalAlpha = opacity;
        ctx.fillRect(left, top, size, size);
      }
    }
  }

  function wake() {
    cancelAnimationFrame(frame);
    lastTime = 0;
    frame = visible && !document.hidden ? requestAnimationFrame(draw) : 0;
  }

  function move(event) {
    if (event.pointerType !== 'mouse') return;
    const { left, top } = layer.getBoundingClientRect();
    const { clientX, clientY } = event;
    const button = send?.getBoundingClientRect();
    const overSend = button?.width > 0 && clientX >= button.left && clientX <= button.right &&
      clientY >= button.top && clientY <= button.bottom;
    pointer = { x: clientX - left, y: clientY - top, overSend,
      center: overSend ? { x: button.left + button.width / 2 - left, y: button.top + button.height / 2 - top,
        radius: Math.min(button.width, button.height) / 2 } : null };
    if (!frame && !motion.matches) wake();
  }

  function pressSend(event) {
    if (event.button !== 0 || motion.matches || charge < 0.08 ||
      !send?.contains(event.target) || send.matches(':disabled,[aria-disabled="true"]')) return;
    pressedAt = performance.now();
  }

  function leave() {
    // Keep the last attraction point while the dots spring back to the bottom.
    if (pointer) {
      pointer.overSend = false;
      pointer.outside = true;
      if (!frame && !motion.matches) wake();
    }
  }

  const target = layer.parentElement;
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) leave();
    wake();
  });
  const size = new ResizeObserver(resize);
  intersection.observe(layer);
  size.observe(layer);
  target.addEventListener('pointermove', move, { capture: true, passive: true });
  target.addEventListener('pointerdown', pressSend, true);
  target.addEventListener('pointerleave', leave);
  window.addEventListener('blur', leave);
  document.addEventListener('visibilitychange', wake);
  motion.addEventListener('change', wake);
  return {
    update(button, isDark) {
      if (send !== button) leave();
      send = button;
      if (dark !== isDark) { dark = isDark; wake(); }
    },
    dispose() {
      cancelAnimationFrame(frame);
      intersection.disconnect();
      size.disconnect();
      target.removeEventListener('pointermove', move, true);
      target.removeEventListener('pointerdown', pressSend, true);
      target.removeEventListener('pointerleave', leave);
      window.removeEventListener('blur', leave);
      document.removeEventListener('visibilitychange', wake);
      motion.removeEventListener('change', wake);
    }
  };
}
