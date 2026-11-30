// Uses the upstream perimeter shader; the SVG arc also works in software-rendered windows.
export function mountComposerBeam(root, createProgram) {
  const layer = root.host;
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:-6px;width:calc(100% + 12px);height:calc(100% + 12px)';
  root.append(canvas);
  let program = createProgram(canvas);
  let fallback, frame = 0, visible = false, lastTime = 0, phase = 0, speed = 1, dark = false;
  let colors = [], flat = new Float32Array(32);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  function useFallback() {
    canvas.hidden = true;
    if (fallback) return;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('style', 'width:100%;height:100%;overflow:visible;display:block');
    svg.innerHTML = '<defs><linearGradient id="arc" x2="100%" y2="100%"></linearGradient></defs><rect x="1" y="1" fill="none" stroke="url(#arc)" stroke-width="2" stroke-linecap="round" pathLength="100" stroke-dasharray="32 68"/>';
    root.append(svg);
    fallback = svg;
  }
  function draw(now) {
    frame = 0;
    if (!visible || document.hidden || !colors.length) return;
    if (lastTime && !motion.matches) phase = (phase + Math.min(50, now - lastTime) * speed / 2800) % 1;
    lastTime = now;
    const w = layer.clientWidth, h = layer.clientHeight;
    const radius = Math.min(parseFloat(getComputedStyle(layer).borderTopLeftRadius) || 12, w / 2, h / 2);
    if (program) {
      const { gl, loc } = program;
      const dpr = Math.min(2, devicePixelRatio || 1);
      const width = Math.round((w + 12) * dpr), height = Math.round((h + 12) * dpr);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.uniform2f(loc.res, width, height);
      gl.uniform2f(loc.size, w, h);
      gl.uniform1f(loc.pad, 6);
      gl.uniform1f(loc.dpr, dpr);
      gl.uniform1f(loc.radius, radius);
      gl.uniform1f(loc.phase, phase);
      gl.uniform1f(loc.arc, 0.34);
      gl.uniform1f(loc.glow, dark ? 12.5 : 9);
      gl.uniform1f(loc.intensity, dark ? 0.96 : 0.90);
      gl.uniform1f(loc.fade, 1);
      gl.uniform1f(loc.dark, Number(dark));
      gl.uniform4fv(loc.colors, flat);
      gl.uniform1i(loc.count, colors.length);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else {
      const rect = fallback.querySelector('rect');
      rect.setAttribute('width', Math.max(0, w - 2));
      rect.setAttribute('height', Math.max(0, h - 2));
      rect.setAttribute('rx', radius);
      rect.setAttribute('stroke-dashoffset', -phase * 100);
    }
    if (!motion.matches) frame = requestAnimationFrame(draw);
  }
  function wake() {
    cancelAnimationFrame(frame);
    lastTime = 0;
    if (visible && !document.hidden) frame = requestAnimationFrame(draw);
  }
  const visibility = new IntersectionObserver(([item]) => { visible = item.isIntersecting; wake(); });
  const size = new ResizeObserver(wake);
  visibility.observe(layer);
  size.observe(layer);
  motion.addEventListener('change', wake);
  document.addEventListener('visibilitychange', wake);
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = colorCanvas.height = 1;
  const ctx = colorCanvas.getContext('2d', { willReadFrequently:true });
  function update(palette, rate, isDark) {
    speed = rate;
    dark = isDark;
    colors = palette;
    if (!program) useFallback();
    const gradient = fallback?.querySelector('linearGradient');
    gradient?.replaceChildren();
    colors.forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const rgba = ctx.getImageData(0, 0, 1, 1).data;
      flat.set(Array.from(rgba, n => n / 255), i * 4);
      if (gradient) {
        const stop = document.createElementNS(gradient.namespaceURI, 'stop');
        stop.setAttribute('offset', i / Math.max(1, colors.length - 1));
        stop.setAttribute('stop-color', color);
        gradient.append(stop);
      }
    });
    wake();
  }
  function lostContext() { program = null; update(colors, speed, dark); }
  canvas.addEventListener('webglcontextlost', lostContext);
  return { update, dispose() {
    visible = false;
    canvas.removeEventListener('webglcontextlost', lostContext);
    visibility.disconnect();
    size.disconnect();
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange', wake);
    motion.removeEventListener('change', wake);
    if (program) {
      program.gl.deleteBuffer(program.buf);
      program.gl.deleteProgram(program.prog);
      program.gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } };
}
