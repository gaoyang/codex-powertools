import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { antigravityTargets } from '../desktop/antigravity-cdp.mjs';
import { resolveCodexEndpoint } from '../desktop/cdp.mjs';

const execFileAsync = promisify(execFile);

export const TARGET_FILES = {
  overview: 'overview.png',
  settings: 'settings.png',
  entry: 'entry.png',
  mentions: 'mentions.png',
  'codex-mentions': 'codex-mentions.png',
  buddy: 'terminal-buddy.gif',
  'pixel-tide': 'pixel-tide.gif',
  slider: 'slider.gif'
};

export const VALID_TARGETS = Object.keys(TARGET_FILES);
const GIF_TARGETS = new Set(['buddy', 'pixel-tide', 'slider']);

const DEMO_PROJECTS = [
  'codex-powertools',
  'design-system',
  'docs-portal',
  'cli-runtime',
  'web-sandbox',
  'api-gateway'
];

const DEMO_TITLES = {
  'zh-CN': [
    '优化侧栏活跃会话分组样式',
    '支持自定义日期范围统计',
    '排查输入缓存命中率波动',
    '补充跨客户端对话引用测试',
    '调整终端仔跑车动画帧率',
    '完善新版软件更新回滚提示'
  ],
  en: [
    'Refine sidebar active thread grouping',
    'Add custom date range filtering',
    'Investigate input cache hit drop',
    'Add cross-client mention tests',
    'Tune Terminal Buddy roadster motion',
    'Polish software update rollback notice'
  ]
};

export function parseCaptureArgs(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: {
      only: { type: 'string' },
      gif: { type: 'boolean', default: false },
      port: { type: 'string' },
      lang: { type: 'string', default: 'keep' },
      out: { type: 'string', default: 'docs/assets' },
      raw: { type: 'boolean', default: false },
      sanitize: { type: 'boolean', default: true },
      'no-sanitize': { type: 'boolean', default: false },
      annotate: { type: 'boolean', default: true },
      'no-annotate': { type: 'boolean', default: false },
      antigravity: { type: 'boolean', default: false },
      'settings-scroll': { type: 'string', default: '0' },
      'entry-height': { type: 'string', default: '460' },
      period: { type: 'string', default: 'auto' },
      fps: { type: 'string', default: '15' },
      duration: { type: 'string', default: '6' },
      help: { type: 'boolean', short: 'h', default: false }
    },
    strict: true
  });

  if (values.help) return { help: true };

  if (values.port !== undefined && (!/^\d+$/.test(values.port) || Number(values.port) < 1 || Number(values.port) > 65535)) {
    throw Error('--port 必须是 1 到 65535 之间的整数。');
  }

  if (!['keep', 'auto', 'zh-CN', 'en', 'both'].includes(values.lang)) {
    throw Error('--lang 仅支持 keep、auto、zh-CN、en 或 both。');
  }

  if (!['auto', 'keep', 'today', 'rolling', 'week', 'month', 'last30', 'quotaWeek'].includes(values.period)) {
    throw Error('--period 仅支持 auto、keep、today、rolling、week、month、last30 或 quotaWeek。');
  }

  const fps = Number(values.fps);
  if (!Number.isFinite(fps) || fps < 4 || fps > 30) {
    throw Error('--fps 必须是 4 到 30 之间的数字。');
  }

  const duration = Number(values.duration);
  if (!Number.isFinite(duration) || duration < 1 || duration > 30) {
    throw Error('--duration 必须是 1 到 30 之间的秒数。');
  }

  const settingsScroll = Number(values['settings-scroll']);
  if (!Number.isFinite(settingsScroll) || settingsScroll < 0) {
    throw Error('--settings-scroll 必须是非负数字。');
  }

  const entryHeight = Number(values['entry-height']);
  if (!Number.isFinite(entryHeight) || entryHeight < 0) {
    throw Error('--entry-height 必须是非负数字（0 表示截取完整侧栏高度）。');
  }

  let targets;
  if (values.only !== undefined) {
    targets = [...new Set(values.only.split(',').map(s => s.trim()).filter(Boolean))];
    if (!targets.length) throw Error('--only 不能为空。');
    const invalid = targets.filter(t => !VALID_TARGETS.includes(t));
    if (invalid.length) {
      throw Error('未知的截图目标：' + invalid.join(', ') + '。可选：' + VALID_TARGETS.join(', '));
    }
  } else {
    targets = ['overview', 'settings', 'entry'];
    if (values.antigravity) targets.push('codex-mentions');
    if (values.gif) targets.push('buddy');
  }

  return {
    help: false,
    targets,
    gif: values.gif || targets.some(t => GIF_TARGETS.has(t)),
    port: values.port !== undefined ? Number(values.port) : undefined,
    lang: values.lang,
    out: values.out,
    raw: values.raw,
    sanitize: values['no-sanitize'] ? false : values.sanitize,
    annotate: values['no-annotate'] ? false : values.annotate,
    settingsScroll,
    entryHeight,
    period: values.period,
    fps,
    duration
  };
}

export function clampClip(rect, viewport, pad = 0) {
  const left = Math.max(0, Math.floor(rect.x - pad));
  const top = Math.max(0, Math.floor(rect.y - pad));
  const right = Math.min(Math.floor(viewport.width), Math.ceil(rect.x + rect.width + pad));
  const bottom = Math.min(Math.floor(viewport.height), Math.ceil(rect.y + rect.height + pad));
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  // CDP Page.captureScreenshot already multiplies by devicePixelRatio when scale is 1.
  return { x: left, y: top, width, height, scale: 1 };
}

export function unionRects(rects) {
  const valid = rects.filter(r => r && r.width > 0 && r.height > 0);
  if (!valid.length) return null;
  const left = Math.min(...valid.map(r => r.x));
  const top = Math.min(...valid.map(r => r.y));
  const right = Math.max(...valid.map(r => r.x + r.width));
  const bottom = Math.max(...valid.map(r => r.y + r.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function buildGifCommand(encoder, { framesDir, outputPath, fps, maxWidth } = {}) {
  if (!encoder) return null;
  const pattern = path.join(framesDir, 'frame-%04d.png');
  if (encoder === 'gifski') {
    const args = ['--fps', String(fps), '--quality', '90'];
    if (maxWidth) args.push('--width', String(maxWidth));
    args.push('-o', outputPath);
    return { cmd: 'gifski', args, expandGlob: true, framesDir };
  }
  if (encoder === 'ffmpeg') {
    const scale = maxWidth ? `scale='min(${maxWidth},iw)':-1:flags=lanczos,` : '';
    const filter = `${scale}fps=${fps},split[s0][s1];[s0]palettegen=max_colors=128:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`;
    return {
      cmd: 'ffmpeg',
      args: ['-y', '-framerate', String(fps), '-i', pattern, '-vf', filter, outputPath],
      expandGlob: false
    };
  }
  return null;
}

export function helpText() {
  return [
    '用法：npm run docs:capture -- [选项]',
    '',
    '连接当前运行中的 Codex（模式 A）自动截取文档 PNG / 录制 GIF，截完自动恢复界面状态。',
    '',
    '选项：',
    '  --only <list>          指定目标（逗号分隔），默认 overview,settings,entry',
    '                         可选：' + VALID_TARGETS.join(', '),
    '  --gif                  额外录制动图（默认追加 buddy；需本机安装 gifski 或 ffmpeg）',
    '  --port <port>          指定 Codex CDP 端口（默认自动读取 DevToolsActivePort）',
    '  --lang <locale>        临时切换语言：keep | auto | zh-CN | en | both（both 会同时输出中英两版）',
    '  --out <dir>            输出目录（默认 docs/assets；both 模式下英文版输出到 <out>/en）',
    '  --raw                  输出原始 CDP 截图，不叠加 macOS 圆角外框、红绿灯与阴影',
    '  --no-sanitize          不脱敏侧栏与列表中的项目名/会话标题（默认自动脱敏并还原）',
    '  --no-annotate          不为 entry.png 添加 Powertools 入口高亮虚线框与箭头',
    '  --antigravity          额外尝试连接已开启 CDP 的 Antigravity 截取 @codex- 菜单',
    '  --settings-scroll <px> 截取 settings.png 时的纵向滚动偏移（默认 0）',
    '  --entry-height <px>    限制 entry.png 紧凑裁剪高度（默认 460，0 表示截取整根侧栏）',
    '  --period <range>       概览页统计时段：auto | keep | last30 | week | month 等（默认 auto，为空时切至近 30 天）',
    '  --fps <n>              GIF 抓帧帧率（默认 15，范围 4–30）',
    '  --duration <sec>       GIF 录制时长秒数（默认 6，范围 1–30）',
    '  -h, --help             显示此帮助信息'
  ].join('\n');
}

export async function createCdpSession(wsUrl, { Socket = WebSocket, timeoutMs = 15000 } = {}) {
  const socket = new Socket(wsUrl);
  let nextId = 0;
  const pending = new Map();

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('连接 CDP 页面超时')), timeoutMs);
    socket.onopen = () => { clearTimeout(timer); resolve(); };
    socket.onerror = () => { clearTimeout(timer); reject(Error('无法连接 CDP 页面：' + wsUrl)); };
    socket.onclose = () => { clearTimeout(timer); reject(Error('CDP 页面连接已关闭')); };
  });

  socket.onmessage = ({ data }) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg.id || !pending.has(msg.id)) return;
    const item = pending.get(msg.id);
    pending.delete(msg.id);
    clearTimeout(item.timer);
    if (msg.error) item.reject(Error(msg.error.message || 'CDP 命令执行失败'));
    else item.resolve(msg.result);
  };

  socket.onclose = () => {
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(Error('CDP 连接意外关闭'));
    }
    pending.clear();
  };

  function send(method, params = {}, callTimeoutMs = timeoutMs) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error(`CDP 命令超时：${method}`));
      }, callTimeoutMs);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(fn, ...args) {
    const serialized = args.map(v => JSON.stringify(v)).join(',');
    const expression = `(${fn.toString()})(${serialized})`;
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (result?.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text || '脚本异常';
      throw Error('页面脚本执行失败：' + detail);
    }
    return result?.result?.value;
  }

  async function capturePng(clip) {
    const params = { format: 'png', fromSurface: true };
    if (clip) params.clip = clip;
    const { data } = await send('Page.captureScreenshot', params, 30000);
    return data;
  }

  function close() {
    try { socket.close(); } catch {}
  }

  return { send, evaluate, capturePng, close };
}

async function detectGifEncoder() {
  for (const bin of ['gifski', 'ffmpeg']) {
    try {
      await execFileAsync('which', [bin]);
      return bin;
    } catch {}
  }
  return null;
}

async function encodeGif(encoder, framesDir, frameFiles, outputPath, fps, maxWidth) {
  const spec = buildGifCommand(encoder, { framesDir, outputPath, fps, maxWidth });
  if (!spec) return false;
  const args = spec.expandGlob ? [...spec.args, ...frameFiles] : spec.args;
  await execFileAsync(spec.cmd, args, { maxBuffer: 16 * 1024 * 1024 });
  return true;
}

async function framePngInPage(cdp, pngBase64, options = {}) {
  return cdp.evaluate(async (base64, opts) => {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(Error('无法加载截屏图像'));
      img.src = 'data:image/png;base64,' + base64;
    });
    const dpr = opts.cssWidth ? img.width / opts.cssWidth : (opts.dpr || 2);
    const pad = Math.round((opts.pad ?? 22) * dpr);
    const radius = Math.round((opts.radius ?? 14) * dpr);
    const canvas = document.createElement('canvas');
    canvas.width = img.width + pad * 2;
    canvas.height = img.height + pad * 2;
    const ctx = canvas.getContext('2d');

    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.20)';
    ctx.shadowBlur = Math.round(18 * dpr);
    ctx.shadowOffsetY = Math.round(6 * dpr);
    ctx.beginPath();
    ctx.roundRect(pad, pad, img.width, img.height, radius);
    ctx.fillStyle = opts.dark ? '#18181b' : '#ffffff';
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad, pad, img.width, img.height, radius);
    ctx.clip();
    ctx.drawImage(img, pad, pad);

    if (opts.trafficLights) {
      const cy = pad + Math.round(18 * dpr);
      const startX = pad + Math.round(20 * dpr);
      const gap = Math.round(20 * dpr);
      const r = Math.round(6 * dpr);
      const lights = [
        ['#ff5f57', '#e0443e'],
        ['#febc2e', '#d89e24'],
        ['#28c840', '#1aab29']
      ];
      lights.forEach(([fill, stroke], idx) => {
        const cx = startX + idx * gap;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.lineWidth = Math.max(1, 0.75 * dpr);
        ctx.strokeStyle = stroke;
        ctx.stroke();
      });
    }

    if (opts.highlightBox) {
      const box = opts.highlightBox;
      const bx = pad + Math.round((box.x - 4) * dpr);
      const by = pad + Math.round((box.y - 3) * dpr);
      const bw = Math.round((box.width + 8) * dpr);
      const bh = Math.round((box.height + 6) * dpr);
      ctx.save();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = Math.round(2.2 * dpr);
      ctx.setLineDash([Math.round(5 * dpr), Math.round(4 * dpr)]);
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, Math.round(10 * dpr));
      ctx.stroke();
      ctx.restore();

      const fromX = Math.min(pad + img.width - Math.round(24 * dpr), bx + bw + Math.round(42 * dpr));
      const fromY = Math.min(pad + img.height - Math.round(24 * dpr), by + bh + Math.round(34 * dpr));
      const toX = bx + bw + Math.round(6 * dpr);
      const toY = by + bh / 2 + Math.round(4 * dpr);
      const angle = Math.atan2(toY - fromY, toX - fromX);
      const head = Math.round(11 * dpr);
      ctx.save();
      ctx.strokeStyle = '#ec4899';
      ctx.fillStyle = '#ec4899';
      ctx.lineWidth = Math.round(3 * dpr);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.lineTo(toX - Math.cos(angle) * head * 0.6, toY - Math.sin(angle) * head * 0.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(toX, toY);
      ctx.lineTo(toX - head * Math.cos(angle - Math.PI / 6), toY - head * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(toX - head * Math.cos(angle + Math.PI / 6), toY - head * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    ctx.beginPath();
    ctx.roundRect(pad + 0.5, pad + 0.5, img.width - 1, img.height - 1, radius);
    ctx.lineWidth = Math.max(1, 0.75 * dpr);
    ctx.strokeStyle = opts.dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.10)';
    ctx.stroke();

    return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
  }, pngBase64, options);
}

async function getPageInfo(cdp) {
  return cdp.evaluate(() => {
    const entry = document.querySelector('#codex-powertools-entry');
    const host = document.querySelector('#codex-powertools-report');
    const view = host?.shadowRoot;
    const activeTab = view?.querySelector('nav button[aria-pressed="true"]')?.dataset.tab ?? null;
    const langPref = view?.querySelector('#language-preference')?.value ?? null;
    const period = view?.querySelector('#period')?.value ?? null;
    const usage = view?.querySelector('.usage-modes button[aria-pressed="true"]')?.dataset.usage ?? null;
    const activeEffect = view?.querySelector('[data-composer-effect][aria-pressed="true"]')?.dataset.composerEffect ?? null;
    const effectEnabled = view?.querySelector('#composer-effect-enabled')?.checked ?? null;
    const sidebarScrolls = [];
    for (let el = entry?.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 2) sidebarScrolls.push(el.scrollTop);
    }
    const dark = document.documentElement.classList.contains('dark')
      || getComputedStyle(document.documentElement).colorScheme === 'dark';
    return {
      mounted: Boolean(entry),
      isOpen: Boolean(host?.isConnected),
      activeTab,
      scrollTop: host?.scrollTop ?? 0,
      langPref,
      period,
      usage,
      activeEffect,
      effectEnabled,
      sidebarScrolls,
      dark,
      locale: host?.lang || document.documentElement.lang || 'zh-CN',
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        dpr: window.devicePixelRatio || 1
      }
    };
  });
}

async function setPanelState(cdp, { open, tab, scrollTop, lang, idleEffect, period, usage, resetSidebarScroll, restoreSidebarScrolls }) {
  return cdp.evaluate(async opts => {
    const waitFrame = () => new Promise(r => {
      let done = false;
      const finish = () => { if (!done) { done = true; r(); } };
      setTimeout(finish, 80);
      requestAnimationFrame(() => requestAnimationFrame(finish));
    });
    const entry = document.querySelector('#codex-powertools-entry');
    if (!entry) throw Error('未检测到已挂载的 Codex Powertools 入口，请确认守护进程正在运行。');

    if (opts.resetSidebarScroll) {
      for (let el = entry.parentElement; el && el !== document.body; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight + 2) el.scrollTop = 0;
      }
      await waitFrame();
    } else if (Array.isArray(opts.restoreSidebarScrolls)) {
      let idx = 0;
      for (let el = entry.parentElement; el && el !== document.body; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight + 2 && idx < opts.restoreSidebarScrolls.length) {
          el.scrollTop = opts.restoreSidebarScrolls[idx++];
        }
      }
    }

    const isOpen = () => Boolean(document.querySelector('#codex-powertools-report')?.isConnected);
    const needsSettings = Boolean(
      (opts.lang && opts.lang !== 'keep') || opts.tab || opts.idleEffect
      || (opts.period && opts.period !== 'keep') || opts.usage
      || typeof opts.scrollTop === 'number'
    );
    if ((opts.open === true || needsSettings) && !isOpen()) {
      entry.click();
      await waitFrame();
    }

    const host = document.querySelector('#codex-powertools-report');
    const view = host?.shadowRoot;
    if (view && opts.lang && opts.lang !== 'keep') {
      const select = view.querySelector('#language-preference');
      if (select && select.value !== opts.lang) {
        select.value = opts.lang;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await waitFrame();
      }
    }
    if (view && opts.tab) {
      const btn = view.querySelector(`nav button[data-tab="${opts.tab}"]`);
      if (btn && btn.getAttribute('aria-pressed') !== 'true') {
        btn.click();
        await waitFrame();
      }
    }
    if (view && opts.usage) {
      const btn = view.querySelector(`.usage-modes button[data-usage="${opts.usage}"]`);
      if (btn && btn.getAttribute('aria-pressed') !== 'true') {
        btn.click();
        await waitFrame();
      }
    }
    if (view && opts.period && opts.period !== 'keep') {
      const select = view.querySelector('#period');
      if (select) {
        let nextPeriod = opts.period;
        if (nextPeriod === 'auto') {
          const totalBtn = view.querySelector('.usage-modes button[data-usage="total"]');
          const firstMetric = view.querySelector('.tile strong')?.textContent?.trim();
          if (firstMetric === '0' || firstMetric === '—') {
            if (totalBtn && totalBtn.getAttribute('aria-pressed') !== 'true') {
              totalBtn.click();
              await waitFrame();
            }
            nextPeriod = 'last30';
          } else {
            nextPeriod = select.value;
          }
        }
        if (nextPeriod && select.value !== nextPeriod) {
          select.value = nextPeriod;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          await waitFrame();
        }
      }
    }
    if (view && opts.idleEffect) {
      const btn = view.querySelector(`[data-composer-effect="${opts.idleEffect}"]`);
      if (btn && btn.getAttribute('aria-pressed') !== 'true') {
        btn.click();
        await waitFrame();
      }
    }
    if (host && typeof opts.scrollTop === 'number') {
      host.scrollTop = opts.scrollTop;
      await waitFrame();
    }

    const locale = host?.lang || document.documentElement.lang || 'zh-CN';
    if (opts.open === false && isOpen()) {
      entry.click();
      await waitFrame();
    }
    return {
      isOpen: isOpen(),
      locale
    };
  }, { open, tab, scrollTop, lang, idleEffect, period, usage, resetSidebarScroll, restoreSidebarScrolls });
}

async function applySanitize(cdp, locale) {
  const langKey = String(locale || '').startsWith('en') ? 'en' : 'zh-CN';
  const titles = DEMO_TITLES[langKey];
  return cdp.evaluate((projects, demoTitles) => {
    const key = '__cptDocsRestore';
    const restores = window[key] || (window[key] = []);
    const seenNodes = window.__cptDocsSanitizedNodes || (window.__cptDocsSanitizedNodes = new WeakSet());
    const replaceTextNode = (node, nextText) => {
      if (!node || seenNodes.has(node)) return;
      const orig = node.nodeValue;
      if (!orig?.trim() || orig.trim() === nextText) return;
      seenNodes.add(node);
      node.nodeValue = nextText;
      restores.push(() => {
        node.nodeValue = orig;
        seenNodes.delete(node);
      });
    };
    const replaceFirstText = (root, nextText) => {
      if (!root) return false;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.parentElement?.closest('svg, [aria-hidden="true"]')) continue;
        if (node.nodeValue && node.nodeValue.trim()) {
          replaceTextNode(node, nextText);
          return true;
        }
      }
      return false;
    };

    const projectMap = new Map();
    let pIdx = 0;
    const mapProject = raw => {
      const clean = String(raw || '').trim();
      if (!clean) return clean;
      if (/^codex-powertools$/i.test(clean)) return 'codex-powertools';
      if (!projectMap.has(clean)) {
        let candidate = projects[(pIdx++) % projects.length];
        if (candidate === 'codex-powertools') candidate = projects[(pIdx++) % projects.length];
        projectMap.set(clean, candidate);
      }
      return projectMap.get(clean);
    };

    for (const el of document.querySelectorAll('[data-app-action-sidebar-project-label]')) {
      const raw = el.getAttribute('data-app-action-sidebar-project-label') || el.textContent;
      replaceFirstText(el, mapProject(raw));
    }

    let tIdx = 0;
    for (const row of document.querySelectorAll('[data-app-action-sidebar-thread-row]')) {
      const titleEl = row.querySelector('[data-thread-title]') || row.querySelector('.text-fade-truncate') || row;
      const next = demoTitles[(tIdx++) % demoTitles.length];
      const walker = document.createTreeWalker(titleEl, NodeFilter.SHOW_TEXT);
      let node;
      let replaced = false;
      while ((node = walker.nextNode())) {
        if (node.parentElement?.closest('svg, [data-marquee-copy]')) continue;
        if (node.nodeValue && node.nodeValue.trim()) {
          replaceTextNode(node, replaced ? '' : next);
          replaced = true;
        }
      }
    }

    let aIdx = 0;
    for (const item of document.querySelectorAll('#cpt-active-threads button')) {
      const titleEl = item.querySelector('.cpt-thread-title');
      if (titleEl) replaceFirstText(titleEl, demoTitles[(aIdx++) % demoTitles.length]);
      const proj = item.querySelector('.cpt-thread-project');
      if (proj && !proj.hidden && proj.title) {
        const mapped = mapProject(proj.title);
        const spans = proj.querySelectorAll('span');
        if (spans.length === 2) {
          const chars = Array.from(mapped);
          const tail = Math.min(5, Math.floor(chars.length / 2));
          replaceFirstText(spans[0], chars.slice(0, chars.length - tail).join(''));
          replaceFirstText(spans[1], chars.slice(chars.length - tail).join(''));
        }
      }
    }

    const view = document.querySelector('#codex-powertools-report')?.shadowRoot;
    if (view) {
      for (const span of view.querySelectorAll('#project-usage .project .row > span')) {
        replaceFirstText(span, mapProject(span.textContent));
      }
    }

    let mIdx = 0;
    for (const btn of document.querySelectorAll('[data-mention-section-id] button')) {
      const spans = btn.querySelectorAll('span');
      if (spans[0]) replaceFirstText(spans[0], demoTitles[(mIdx++) % demoTitles.length]);
      if (spans[1]) {
        const parts = spans[1].textContent.split(' · ');
        if (parts.length) {
          parts[0] = mapProject(parts[0]);
          replaceFirstText(spans[1], parts.join(' · '));
        }
      }
    }
    return restores.length;
  }, DEMO_PROJECTS, titles);
}

async function restoreSanitize(cdp) {
  await cdp.evaluate(() => {
    const key = '__cptDocsRestore';
    const restores = window[key];
    if (Array.isArray(restores)) {
      for (let i = restores.length - 1; i >= 0; i--) {
        try { restores[i](); } catch {}
      }
    }
    delete window[key];
    delete window.__cptDocsSanitizedNodes;
  });
}

async function savePng(outPath, base64) {
  await writeFile(outPath, Buffer.from(base64, 'base64'));
}

async function captureWindowShot(cdp, { tab, scrollTop = 0, idleEffect, lang, period, sanitize, raw, outPath }) {
  const { locale } = await setPanelState(cdp, {
    open: true, tab, scrollTop, lang, idleEffect, period, resetSidebarScroll: true
  });
  await delay(350);
  if (sanitize) await applySanitize(cdp, locale);
  try {
    await delay(80);
    const info = await getPageInfo(cdp);
    let png = await cdp.capturePng();
    if (!raw) {
      png = await framePngInPage(cdp, png, {
        dpr: info.viewport.dpr,
        dark: info.dark,
        pad: 24,
        radius: 14,
        trafficLights: true
      });
    }
    await savePng(outPath, png);
  } finally {
    if (sanitize) await restoreSanitize(cdp);
  }
}

async function captureEntryShot(cdp, { lang, sanitize, raw, annotate, entryHeight = 460, outPath }) {
  const { locale } = await setPanelState(cdp, { open: false, lang, resetSidebarScroll: true });
  await delay(250);
  if (sanitize) await applySanitize(cdp, locale);
  try {
    await delay(80);
    const layout = await cdp.evaluate(maxHeight => {
      const sidebar = document.querySelector('#app-shell-sidebar')
        || document.querySelector('[data-app-navigation-rail]');
      const entry = document.querySelector('#codex-powertools-entry');
      if (!sidebar || !entry) return null;
      const s = sidebar.getBoundingClientRect();
      const e = entry.getBoundingClientRect();
      // Keep the entry screenshot compact instead of spanning the entire window height.
      const height = maxHeight > 0
        ? Math.min(s.bottom, Math.max(Math.ceil(e.bottom + 110), maxHeight))
        : s.bottom;
      const crop = { x: Math.max(0, s.x), y: 0, width: s.width, height };
      const icon = entry.querySelector('.entry-icon')?.getBoundingClientRect();
      const text = entry.querySelector('.text-fade-truncate');
      let textRect;
      if (text?.firstChild) {
        const range = document.createRange();
        range.selectNodeContents(text);
        textRect = range.getBoundingClientRect();
      }
      const box = icon && textRect && textRect.width > 0
        ? {
          x: Math.min(icon.x, textRect.x) - 8 - crop.x,
          y: e.y - crop.y,
          width: Math.max(icon.right, textRect.right) - Math.min(icon.x, textRect.x) + 18,
          height: e.height
        }
        : { x: e.x - crop.x, y: e.y - crop.y, width: e.width, height: e.height };
      const dark = document.documentElement.classList.contains('dark')
        || getComputedStyle(document.documentElement).colorScheme === 'dark';
      return {
        sidebar: crop,
        entryRel: box,
        viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 },
        dark
      };
    }, entryHeight);
    if (!layout) throw Error('未找到可见的侧栏或 Powertools 入口，无法截取 entry.png。');

    const clip = clampClip(layout.sidebar, layout.viewport, 0);
    let png = await cdp.capturePng(clip);
    if (!raw) {
      png = await framePngInPage(cdp, png, {
        dpr: layout.viewport.dpr,
        cssWidth: clip.width,
        dark: layout.dark,
        pad: 18,
        radius: 16,
        trafficLights: true,
        highlightBox: annotate ? layout.entryRel : null
      });
    }
    await savePng(outPath, png);
  } finally {
    if (sanitize) await restoreSanitize(cdp);
  }
}

async function captureMentionsShot(cdp, { triggerText, sectionId, menuSelector, editorSelector, sanitize, raw, outPath, locale }) {
  const prep = await cdp.evaluate(sel => {
    const editors = [...document.querySelectorAll(sel)].filter(el => !el.closest('[inert]') && el.checkVisibility());
    const editor = editors[0];
    if (!editor) return { ok: false, reason: '未找到可见的输入框，请先打开一个会话。' };
    const existing = (editor.textContent || '').trim();
    if (existing) return { ok: false, reason: '当前输入框已有未发送草稿，为保护数据已跳过自动输入。' };
    editor.focus();
    const selObj = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selObj.removeAllRanges();
    selObj.addRange(range);
    return { ok: true };
  }, editorSelector);

  if (!prep.ok) {
    console.warn(`跳过 ${path.basename(outPath)}：${prep.reason}`);
    return false;
  }

  try {
    await cdp.send('Input.insertText', { text: triggerText });
    const deadline = Date.now() + 3500;
    let ready = false;
    while (Date.now() < deadline) {
      ready = await cdp.evaluate(id => {
        const sec = document.querySelector(`[data-mention-section-id="${id}"]`);
        return Boolean(sec && sec.querySelector('button'));
      }, sectionId);
      if (ready) break;
      await delay(120);
    }
    if (!ready) {
      console.warn(`跳过 ${path.basename(outPath)}：未检测到 ${triggerText} 补全菜单（请确认对应开关已开启且存在本地历史对话）。`);
      return false;
    }

    if (sanitize) await applySanitize(cdp, locale);
    await delay(100);

    const bounds = await cdp.evaluate((edSel, mSel, id) => {
      const editor = [...document.querySelectorAll(edSel)].find(el => !el.closest('[inert]') && el.checkVisibility());
      const composer = editor?.closest('[data-codex-composer-root],[data-chatgpt-composer],[data-composer-surface-variant]') || editor;
      const menu = document.querySelector(`[data-mention-section-id="${id}"]`)?.closest(mSel)
        || document.querySelector(mSel);
      if (!composer || !menu) return null;
      const cr = composer.getBoundingClientRect();
      const mr = menu.getBoundingClientRect();
      const dark = document.documentElement.classList.contains('dark')
        || getComputedStyle(document.documentElement).colorScheme === 'dark';
      return {
        rects: [
          { x: cr.x, y: cr.y, width: cr.width, height: cr.height },
          { x: mr.x, y: mr.y, width: mr.width, height: mr.height }
        ],
        viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 },
        dark
      };
    }, editorSelector, menuSelector, sectionId);

    if (!bounds) {
      console.warn(`跳过 ${path.basename(outPath)}：无法定位菜单区域。`);
      return false;
    }

    const box = unionRects(bounds.rects);
    const clip = clampClip(box, bounds.viewport, 20);
    let png = await cdp.capturePng(clip);
    if (!raw) {
      png = await framePngInPage(cdp, png, {
        dpr: bounds.viewport.dpr,
        cssWidth: clip.width,
        dark: bounds.dark,
        pad: 16,
        radius: 14,
        trafficLights: false
      });
    }
    await savePng(outPath, png);
    return true;
  } finally {
    if (sanitize) await restoreSanitize(cdp);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    for (let i = 0; i < triggerText.length; i++) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
    }
    await delay(100);
  }
}

async function captureGifTarget(cdp, target, { lang, fps, duration, outPath, encoder }) {
  const idleEffect = target === 'buddy' ? 'buddy' : target === 'pixel-tide' ? 'pixels' : undefined;
  await setPanelState(cdp, { open: true, tab: 'settings', lang, idleEffect });
  await delay(300);

  const region = await cdp.evaluate(kind => {
    const view = document.querySelector('#codex-powertools-report')?.shadowRoot;
    if (!view) return null;
    const el = kind === 'slider'
      ? view.querySelector('#power-slider-options .power-slider-preview')
      : view.querySelector('#composer-effect-sample');
    if (!el) return null;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const extraTop = kind === 'buddy' ? 62 : 12;
    const sendBtn = view.querySelector('#composer-effect-sample-send')?.getBoundingClientRect();
    const tierButtons = [...view.querySelectorAll('#power-slider-options [data-power-tier]')].map(b => {
      const br = b.getBoundingClientRect();
      return { x: br.x + br.width / 2, y: br.y + br.height / 2 };
    });
    const fastBtn = view.querySelector('#power-slider-fast')?.getBoundingClientRect();
    return {
      rect: { x: r.x - 12, y: r.y - extraTop, width: r.width + 24, height: r.height + extraTop + 14 },
      sample: { x: r.x, y: r.y, width: r.width, height: r.height },
      sendCenter: sendBtn ? { x: sendBtn.x + sendBtn.width / 2, y: sendBtn.y + sendBtn.height / 2 } : null,
      tierButtons,
      fastCenter: fastBtn ? { x: fastBtn.x + fastBtn.width / 2, y: fastBtn.y + fastBtn.height / 2 } : null,
      viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 }
    };
  }, target);

  if (!region) throw Error(`无法定位 ${target} 预览区域。`);
  await delay(150);

  const clip = clampClip(region.rect, region.viewport, 0);
  const framesDir = await mkdtemp(path.join(tmpdir(), `cpt-gif-${target}-`));
  const totalFrames = Math.max(12, Math.round(fps * duration));
  const frameInterval = 1000 / fps;
  const frameFiles = [];

  try {
    let fastToggled = false;
    for (let i = 0; i < totalFrames; i++) {
      const start = Date.now();
      const progress = i / Math.max(1, totalFrames - 1);

      if (target === 'pixel-tide') {
        const { sample, sendCenter } = region;
        const x = progress < 0.72
          ? sample.x + sample.width * (0.15 + 0.65 * Math.sin(progress / 0.72 * Math.PI))
          : (sendCenter?.x ?? sample.x + sample.width - 24);
        const y = progress < 0.72
          ? sample.y + sample.height * (0.35 + 0.3 * Math.cos(progress / 0.72 * Math.PI * 2))
          : (sendCenter?.y ?? sample.y + sample.height - 24);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y) });
      } else if (target === 'buddy' && progress > 0.65) {
        const { sample } = region;
        await cdp.send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: Math.round(sample.x + sample.width * 0.65),
          y: Math.round(sample.y - 12)
        });
      } else if (target === 'slider') {
        const stage = Math.min(4, Math.floor(progress * 5));
        if (stage < 4 && region.tierButtons[stage]) {
          const prev = Math.min(4, Math.floor(((i - 1) / Math.max(1, totalFrames - 1)) * 5));
          if (i === 0 || stage !== prev) {
            const pt = region.tierButtons[stage];
            await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x: Math.round(pt.x), y: Math.round(pt.y) });
            await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x: Math.round(pt.x), y: Math.round(pt.y) });
          }
        } else if (stage === 4 && !fastToggled && region.fastCenter) {
          fastToggled = true;
          const pt = region.fastCenter;
          await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x: Math.round(pt.x), y: Math.round(pt.y) });
          await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x: Math.round(pt.x), y: Math.round(pt.y) });
        }
      }

      const data = await cdp.capturePng(clip);
      const frameFile = path.join(framesDir, `frame-${String(i).padStart(4, '0')}.png`);
      await writeFile(frameFile, Buffer.from(data, 'base64'));
      frameFiles.push(frameFile);

      const elapsed = Date.now() - start;
      if (elapsed < frameInterval) await delay(frameInterval - elapsed);
    }

    if (encoder) {
      const pixelWidth = Math.round(clip.width * (region.viewport.dpr || 1));
      const maxWidth = pixelWidth > 800 ? 800 : undefined;
      await encodeGif(encoder, framesDir, frameFiles, outPath, fps, maxWidth);
      await rm(framesDir, { recursive: true, force: true });
      return { encoded: true, path: outPath };
    }

    const fallbackPng = outPath.replace(/\.gif$/i, '.png');
    const midFrame = frameFiles[Math.floor(frameFiles.length * 0.5)];
    const { readFile } = await import('node:fs/promises');
    await writeFile(fallbackPng, await readFile(midFrame));
    return { encoded: false, framesDir, fallbackPng };
  } catch (err) {
    await rm(framesDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

export async function runCapture(options) {
  if (options.lang === 'both') {
    const zhSaved = await runCapture({ ...options, lang: 'zh-CN', out: options.out });
    const enSaved = await runCapture({ ...options, lang: 'en', out: path.join(options.out, 'en') });
    return [...zhSaved, ...enSaved];
  }
  await mkdir(options.out, { recursive: true });
  const needsCodex = options.targets.some(t => t !== 'codex-mentions');
  const needsAntigravity = options.targets.includes('codex-mentions');
  const encoder = options.gif ? await detectGifEncoder() : null;
  const saved = [];

  if (needsCodex) {
    const endpoint = await resolveCodexEndpoint(options.port);
    const targetPage = endpoint.targets[0];
    console.log(`已连接 Codex CDP（127.0.0.1:${endpoint.port}）`);
    const cdp = await createCdpSession(targetPage.webSocketDebuggerUrl);
    const initial = await getPageInfo(cdp);
    if (!initial.mounted) {
      cdp.close();
      throw Error('当前 Codex 窗口尚未挂载 Codex Powertools，请先确认 Powertools 守护正在运行。');
    }

    try {
      for (const target of options.targets) {
        if (target === 'codex-mentions') continue;
        const outPath = path.join(options.out, TARGET_FILES[target]);

        if (target === 'overview') {
          await captureWindowShot(cdp, {
            tab: 'overview', scrollTop: 0, lang: options.lang, period: options.period,
            sanitize: options.sanitize, raw: options.raw, outPath
          });
          saved.push(outPath);
          console.log('✓ 已生成 ' + outPath);
        } else if (target === 'settings') {
          await captureWindowShot(cdp, {
            tab: 'settings', scrollTop: options.settingsScroll, lang: options.lang,
            sanitize: options.sanitize, raw: options.raw, outPath
          });
          saved.push(outPath);
          console.log('✓ 已生成 ' + outPath);
        } else if (target === 'entry') {
          await captureEntryShot(cdp, {
            lang: options.lang, sanitize: options.sanitize, raw: options.raw,
            annotate: options.annotate, entryHeight: options.entryHeight, outPath
          });
          saved.push(outPath);
          console.log('✓ 已生成 ' + outPath);
        } else if (target === 'mentions') {
          const { locale } = await setPanelState(cdp, { open: false, lang: options.lang });
          await delay(250);
          const ok = await captureMentionsShot(cdp, {
            triggerText: '@agy-',
            sectionId: 'antigravity',
            menuSelector: '[data-mention-list-scroll-area]',
            editorSelector: '[data-codex-composer] [contenteditable="true"], [data-composer-markdown][contenteditable="true"], .ProseMirror[contenteditable="true"]',
            sanitize: options.sanitize,
            raw: options.raw,
            outPath,
            locale
          });
          if (ok) {
            saved.push(outPath);
            console.log('✓ 已生成 ' + outPath);
          }
        } else if (GIF_TARGETS.has(target)) {
          console.log(`正在录制 ${target}（${options.duration}s @ ${options.fps}fps）…`);
          const res = await captureGifTarget(cdp, target, {
            lang: options.lang, fps: options.fps, duration: options.duration, outPath, encoder
          });
          if (res.encoded) {
            saved.push(outPath);
            console.log('✓ 已生成 ' + outPath);
          } else {
            saved.push(res.fallbackPng);
            console.warn(`! 未检测到 gifski 或 ffmpeg，已保存关键帧 ${res.fallbackPng}，帧目录保留在 ${res.framesDir}`);
            console.warn(`  安装后可手动合成：brew install gifski && gifski --fps ${options.fps} --width 800 -o ${outPath} "${res.framesDir}"/frame-*.png`);
          }
        }
      }
    } finally {
      await restoreSanitize(cdp).catch(() => {});
      await setPanelState(cdp, {
        open: initial.isOpen,
        tab: initial.activeTab || undefined,
        scrollTop: initial.scrollTop,
        lang: options.lang !== 'keep' ? (initial.langPref || 'auto') : 'keep',
        period: initial.period || 'keep',
        usage: initial.usage || undefined,
        idleEffect: initial.activeEffect || undefined,
        restoreSidebarScrolls: initial.sidebarScrolls
      }).catch(() => {});
      cdp.close();
    }
  }

  if (needsAntigravity) {
    const pages = await antigravityTargets().catch(() => []);
    if (!pages.length) {
      console.warn('跳过 codex-mentions.png：未检测到已开启 CDP 的 Antigravity 窗口。');
    } else {
      const cdp = await createCdpSession(pages[0].webSocketDebuggerUrl);
      try {
        const outPath = path.join(options.out, TARGET_FILES['codex-mentions']);
        const ok = await captureMentionsShot(cdp, {
          triggerText: '@codex-',
          sectionId: 'codex',
          menuSelector: '[data-mention-menu][role=listbox]',
          editorSelector: '[data-lexical-editor][contenteditable="true"]',
          sanitize: options.sanitize,
          raw: options.raw,
          outPath,
          locale: options.lang === 'en' ? 'en' : 'zh-CN'
        });
        if (ok) {
          saved.push(outPath);
          console.log('✓ 已生成 ' + outPath);
        }
      } finally {
        cdp.close();
      }
    }
  }

  return saved;
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  try {
    const options = parseCaptureArgs();
    if (options.help) {
      console.log(helpText());
    } else {
      await runCapture(options);
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
