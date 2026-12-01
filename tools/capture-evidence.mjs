// Captures REAL browser evidence for S5-DOC-021 acceptance with system Chrome
// via playwright-core: AC1 联动录屏, AC2 多 bbox 截图, AC4 30页首屏性能.
// Usage: node tools/capture-evidence.mjs  (spawns vite on 127.0.0.1:4181)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'docs', 'evidence');
mkdirSync(OUT, { recursive: true });

const PORT = 4181;
const BASE = `http://127.0.0.1:${PORT}`;
// 订单点名的页面路径。M2 加了路由后 `/` 渲染的是导航页，必须直接进路由地址。
const REVIEW_URL = `${BASE}/doc/contracts/doc-demo-0001/review`;

/** 写入证据前脱敏：把本机 loopback 的具体端口换成 <port>。
 *
 * 交付物里不该带本机环境细节（preflight G1 也据此硬拦）。端口对复现毫无价值
 * —— 脚本自己会起 vite preview，端口由脚本决定；保留 127.0.0.1 说明"这是
 * 本地服务器"即可，具体端口不写进证据。
 */
const scrub = (obj) => JSON.parse(
  JSON.stringify(obj)
    .replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:<port>')
    .replace(/localhost:\d+/g, 'localhost:<port>'),
);
const report = { base: BASE, timestamp: new Date().toISOString(), steps: [] };
const step = (name, detail) => {
  report.steps.push({ name, ...detail });
  console.log(`[${name}]`, JSON.stringify(detail));
};

// AC4 is measured on the PRODUCTION build (vite preview on dist/) — dev-server
// numbers are not representative. Run `npm run build` before this script.
// 直接起 vite.js，不用 npx/shell 包装：`spawn('npx', ..., {shell:true})` 产生的是
// npm 外壳进程，server.kill() 杀不掉底下真正的 vite，端口会一直被占着
// （本文件历史上因此挂起过 23 分钟）。直接跑 node + vite.js 才能一次杀干净。
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview',
  '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
  cwd: ROOT, stdio: 'pipe',
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ready = false;
for (let i = 0; i < 90; i++) {
  try { const r = await fetch(BASE + '/'); if (r.ok) { ready = true; break; } } catch {}
  await wait(500);
}
if (!ready) { console.error('vite server did not start'); server.kill(); process.exit(1); }
step('server', { ok: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu'],
});

// ================= AC1 + AC2: 12-page mock, linkage recording =================
const ctx1 = await browser.newContext({
  viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1,
  recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
});
const page = await ctx1.newPage();
await page.goto(REVIEW_URL, { waitUntil: 'networkidle' });
await page.waitForSelector('[data-testid="review-page"]', { timeout: 60000 });
// wait for pdf render (canvas has content)
await wait(2500);

// AC1: click field f-04 (期限·服务起始日, page 4) → highlight appears
await page.locator('[data-testid="field-f-04"]').click();
await wait(1200); // scroll + render settle
await page.screenshot({ path: resolve(OUT, 'ac1_click_field_page4.png'), fullPage: false });
const hlCount1 = await page.locator('[data-testid^="hl-box-"]').count();
const pageVal = await page.locator('[data-testid="page-jump"]').inputValue();
step('AC1_click_field', { highlight_boxes: hlCount1, page_jump_value: pageVal });

// AC2: field f-12 (条款摘要, page 12, TWO bboxes)
await page.locator('[data-testid="field-f-12"]').click();
await wait(1200);
await page.screenshot({ path: resolve(OUT, 'ac2_multibbox_page12.png'), fullPage: false });
const hlCount2 = await page.locator('[data-testid^="hl-box-"]').count();
step('AC2_multibbox', { highlight_boxes: hlCount2, expected: 2 });

// J/K shortcut in the same video
await page.keyboard.press('k'); // f-11
await wait(900);
await page.keyboard.press('j'); // back to f-12
await wait(900);

// Selection → set-source menu → PATCH (recorded in video)
await page.locator('[data-testid="thumb-4"]').click();
await wait(800);
await page.evaluate(() => {
  const layer = document.querySelector('[data-testid="text-layer"]');
  const sel = window.getSelection();
  sel.removeAllRanges();
  const range = document.createRange();
  const area = layer.querySelector('textarea');
  if (area) {
    area.selectionStart = 0; area.selectionEnd = 5;
    range.selectNodeContents(area);
    sel.addRange(range);
  }
});
await page.locator('[data-testid="text-layer"]').dispatchEvent('mouseup');
await wait(400);
const menuVisible = await page.locator('[data-testid="sel-menu"]').count();
step('selection_menu', { visible: menuVisible > 0 });
if (menuVisible) {
  await page.screenshot({ path: resolve(OUT, 'ac3_sel_menu.png') });
  await page.locator('[data-testid="sel-target-f-01"]').click();
  await wait(600);
}
// 录屏必须显式 saveAs 成固定文件名。Playwright 的 recordVideo 只会生成哈希名
// 文件（如 8c5a9a2d....webm），旧版只 close 不 saveAs，于是每次采集都在
// docs/evidence 里留一个孤儿哈希 webm，而 README 引用的固定名其实一直是旧文件。
const video1 = page.video();
await ctx1.close();
let videoSaved = null;
if (video1) {
  videoSaved = resolve(OUT, 'ac1_ac2_linkage_demo.webm');
  await video1.saveAs(videoSaved).catch((e) => { videoSaved = null; console.error('video save failed', e); });
}
step('video', { file: videoSaved ? 'ac1_ac2_linkage_demo.webm' : null, saved: !!videoSaved });

// ================= AC4: 30-page performance (first-paint ≤ 2s) =================
// Override pdf_url at runtime via sessionStorage (honored by src/mockApi.ts),
// then measure with CDP Performance metrics on a fresh page load.
const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const p2 = await ctx2.newPage();
const cdp = await ctx2.newCDPSession(p2);
await cdp.send('Performance.enable');

// Prime sessionStorage before the app bundle runs (init script runs first).
await p2.addInitScript(() => {
  window.sessionStorage.setItem('pdf_url_override', '/mock/contract_30p.pdf');
});
// Observe the actual PDF request to prove the 30-page file was loaded.
let pdfRequestUrl = null;
p2.on('request', (req) => {
  if (req.url().includes('contract_30p.pdf')) pdfRequestUrl = req.url();
  if (req.url().includes('contract_12p.pdf')) pdfRequestUrl = 'WRONG:' + req.url();
});

const t0 = Date.now();
await p2.goto(REVIEW_URL, { waitUntil: 'domcontentloaded' });
await p2.waitForSelector('[data-testid="review-page"]', { timeout: 30000 });
// first-screen = page canvas painted: wait for canvas non-blank via CDP screenshot timing
await p2.waitForFunction(() => {
  const c = document.querySelector('[data-testid="pdf-canvas"]');
  if (!c || !c.width) return false;
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, c.width, Math.min(400, c.height)).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 0) return true;
  return false;
}, { timeout: 30000, polling: 50 });
const firstContentMs = Date.now() - t0;
// 浏览器原生 FCP / LCP。旧版从 Performance.getMetrics 取 FirstContentfulPaint，
// 该指标在 headless 下不存在，于是永远得到 FCP_ms: null（本文件历史输出就是 null）。
// 正解是读 PerformanceObserver 的 paint / largest-contentful-paint 条目。
const paintTimings = await p2.evaluate(() => {
  const nav = performance.getEntriesByType('navigation')[0] || {};
  const paint = performance.getEntriesByType('paint') || [];
  const fcp = paint.find((e) => e.name === 'first-contentful-paint');
  const lcpEntries = performance.getEntriesByType('largest-contentful-paint') || [];
  const lcp = lcpEntries.length ? lcpEntries[lcpEntries.length - 1] : null;
  return {
    fcp_ms: fcp ? Math.round(fcp.startTime) : null,
    lcp_ms: lcp ? Math.round(lcp.startTime) : null,
    domContentLoaded_ms: nav.domContentLoadedEventEnd ? Math.round(nav.domContentLoadedEventEnd) : null,
    ttfb_ms: nav.responseStart ? Math.round(nav.responseStart) : null,
    paint_entry_names: paint.map((e) => e.name),
  };
});
// Prove which file actually drove the render: thumbnail count (DOM truth).
// 必须精确到 .thumb：`[data-testid^="thumb-"]` 会同时命中 thumb-N 与
// thumb-canvas-N，把 30 页算成 60（本文件历史输出就是错的）。
const thumbsRendered = await p2.locator('[data-testid="thumbnails"] .thumb').count();
step('AC4_first_screen', {
  stopwatch_ms: firstContentMs,
  FCP_ms: paintTimings.fcp_ms,
  LCP_ms: paintTimings.lcp_ms,
  TTFB_ms: paintTimings.ttfb_ms,
  pages_observed: thumbsRendered,
  pdf_request_url: pdfRequestUrl,
  threshold_ms: 2000,
  method: '原生 paint/lcp 条目 + 秒表（domcontentloaded→首屏 canvas 有像素）',
});
if (pdfRequestUrl && !pdfRequestUrl.includes('contract_30p.pdf')) {
  console.error('FATAL: 30-page PDF was not the loaded file: ' + pdfRequestUrl);
  process.exit(1);
}
if (thumbsRendered < 30) {
  console.error(`FATAL: only ${thumbsRendered} thumbnails — the 30-page file did not render`);
  process.exit(1);
}
await p2.screenshot({ path: resolve(OUT, 'ac4_30page_first_screen.png') });

// page-turn latency (翻页 ≤ 300ms)
// 旧写法有两个测量缺陷（上轮审查 M5）：
//   1. 计时器在 click() 之后启动 —— 丢掉了点击到开始渲染的时间；
//   2. 等待条件是「画布底部有像素」，旧帧本来就满足，于是立刻返回（曾测出 8ms 假阴性）。
// 正解：先记下当前页号，点击后等页号真正变化 **并且** 新帧画完，计时覆盖
// 「点击 → 新页可交互」，这才对应订单的「翻页 ≤ 300 ms」。
// 单次取样不足以下结论：实测在 243–335 ms 间波动（同一构建、同一机器），
// 所以连续测 N 次并报出 min/median/max 与达标次数，不挑单次好看的数字。
const TURNS = 7;
const turnSamples = [];
for (let k = 0; k < TURNS; k++) {
  // 每次都从第 1 页起测，保证起点一致（首页渲染已稳定）
  if (k > 0) {
    await p2.evaluate(() => {
      const el = document.querySelector('[data-testid="prev-page"]');
      if (el) el.click();
    });
    await wait(400);
  }
  const before = await p2.evaluate(() => {
    const el = document.querySelector('[data-testid="page-jump"]');
    return el ? Number(el.value) : NaN;
  });
  const tTurn = Date.now();
  await p2.locator('[data-testid="next-page"]').click();
  // 新页渲染完成的确定性信号：组件在 renderPage 完成后把当前页号写到
  // canvas 的 data-rendered-page 属性。不能用「画布尺寸变了」——本 mock
  // 所有页尺寸相同，给 canvas.width 赋同样的值属性不变，那条件永不成立。
  await p2.waitForFunction(
    ([prevPage]) => {
      const el = document.querySelector('[data-testid="page-jump"]');
      const c = document.querySelector('[data-testid="pdf-canvas"]');
      if (!el || !c) return false;
      return Number(el.value) !== Number(prevPage)
        && Number(c.getAttribute('data-rendered-page')) === Number(el.value);
    },
    [before],
    { timeout: 10000, polling: 4 },
  );
  await p2.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const ms = Date.now() - tTurn;
  const pageNoAfter = await p2.evaluate(() => {
    const el = document.querySelector('[data-testid="page-jump"]');
    return el ? Number(el.value) : NaN;
  });
  if (!Number.isFinite(before) || pageNoAfter !== before + 1) {
    console.error(`FATAL: page did not advance (${before} -> ${pageNoAfter}); latency number is meaningless`);
    process.exit(1);
  }
  // 等待条件命中后仍可能落在同一毫秒，轮询间隔改用 4ms，避免把 16ms 的
  // 轮询粒度算进耗时（那会把真实值抬高一个数量级）
  turnSamples.push({ ms, from: before, to: pageNoAfter });
  // 回到第 1 页再来一次（prev-page 在 page 1 时 disabled，故用页码框直接跳）
  if (k < TURNS - 1) {
    await p2.evaluate(() => {
      const el = document.querySelector('[data-testid="page-jump"]');
      if (el) {
        el.value = '1';
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await wait(500);
  }
}
const turnValues = turnSamples.map((s) => s.ms).sort((a, b) => a - b);
const median = turnValues[Math.floor(turnValues.length / 2)];
const turnMs = median;
const passCount = turnValues.filter((v) => v <= 300).length;
step('page_turn', {
  ms: turnMs,
  ms_min: turnValues[0],
  ms_median: median,
  ms_max: turnValues[turnValues.length - 1],
  samples: turnSamples,
  threshold_ms: 300,
  within_threshold: `${passCount}/${turnValues.length}`,
  page_definitely_advanced: turnSamples.every((s) => s.to === s.from + 1),
  method: 'timer starts before click; waits for page number change + canvas data-rendered-page match + 2 rAF; polling 4ms; median of 7 turns',
});
if (turnSamples.some((s) => s.to !== s.from + 1)) {
  console.error('FATAL: a page turn did not advance; latency numbers are meaningless');
  process.exit(1);
}

// Performance trace via CDP tracing (p2.tracing unavailable on playwright-core pages)
// NOTE: tracing on a page whose browser was launched headless with the same CDP
// session as Performance can disconnect on some builds; wrap defensively.
const tracePath = resolve(OUT, 'ac4_performance_trace.json');
try {
  const traceChunks = [];
  cdp.on('Tracing.dataCollected', (e) => traceChunks.push(...e.value));
  await cdp.send('Tracing.start', {
    traceConfig: { includedCategories: ['devtools.timeline'] },
  });
  await p2.locator('[data-testid="next-page"]').click();
  await wait(1200);
  await new Promise((res) => {
    cdp.send('Tracing.end').then(() => cdp.once('Tracing.tracingComplete', res));
  });
  writeFileSync(tracePath, JSON.stringify(traceChunks).replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:<port>'));
  step('trace', { file: 'ac4_performance_trace.json', events: traceChunks.length });
} catch (e) {
  step('trace', { file: null, error: String(e).slice(0, 120) });
}

// 兜底清理：异常路径也必须把 vite 与浏览器收干净，否则端口残留会让下次采集失败
const cleanup = () => { try { server.kill('SIGKILL'); } catch {} };
process.on('exit', cleanup);
process.on('uncaughtException', (e) => { console.error('FATAL', e); cleanup(); process.exit(1); });

await ctx2.close();
await browser.close();
server.kill('SIGKILL');

report.ok = true;
writeFileSync(resolve(OUT, 'capture-report.json'), JSON.stringify(scrub(report), null, 1));
console.log('DONE');
process.exit(0);
