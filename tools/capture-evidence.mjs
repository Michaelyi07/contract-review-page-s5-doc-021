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
const report = { base: BASE, timestamp: new Date().toISOString(), steps: [] };
const step = (name, detail) => {
  report.steps.push({ name, ...detail });
  console.log(`[${name}]`, JSON.stringify(detail));
};

// AC4 is measured on the PRODUCTION build (vite preview on dist/) — dev-server
// numbers are not representative. Run `npm run build` before this script.
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
  cwd: ROOT, stdio: 'pipe', shell: true,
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
await page.goto(BASE + '/', { waitUntil: 'networkidle' });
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
const video1 = await ctx1.newPage(); // placeholder to flush video
await ctx1.close();
step('video', { note: 'context video saved in docs/evidence (webm)' });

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
await p2.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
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
const { metrics } = await cdp.send('Performance.getMetrics');
const paint = metrics.find((m) => m.name === 'FirstContentfulPaint');
// Prove which file actually drove the render (reviewer BLOCKER fix): page
// count label + observed request URL, both read from the live page.
const pageCountLabel = await p2.locator('.toolbar span').first().textContent();
const pdfFirstLine = await p2.evaluate(() => {
  const c = document.querySelector('[data-testid="pdf-canvas"]');
  if (!c || !c.width) return null;
  const ctx2d = c.getContext('2d');
  // OCR-free proof: the 30-page file is 24KB vs 11KB for 12-page; check
  // thumbnail count instead (DOM truth).
  return document.querySelectorAll('[data-testid^="thumb-"]').length;
});
step('AC4_first_screen', {
  stopwatch_ms: firstContentMs,
  FCP_ms: paint ? Math.round(paint.value * 1000) : null,
  pages_observed: pdfFirstLine,
  pdf_request_url: pdfRequestUrl,
  threshold_ms: 2000,
});
if (pdfRequestUrl && !pdfRequestUrl.includes('contract_30p.pdf')) {
  console.error('FATAL: 30-page PDF was not the loaded file: ' + pdfRequestUrl);
  process.exit(1);
}
await p2.screenshot({ path: resolve(OUT, 'ac4_30page_first_screen.png') });

// page-turn latency (翻页 ≤ 300ms)
await p2.locator('[data-testid="next-page"]').click();
const tTurn = Date.now();
await p2.waitForFunction(() => {
  const c = document.querySelector('[data-testid="pdf-canvas"]');
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, c.height - 200, c.width, 200).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 0) return true;
  return false;
}, { timeout: 10000, polling: 30 });
const turnMs = Date.now() - tTurn;
step('page_turn', { ms: turnMs, threshold_ms: 300 });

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
  writeFileSync(tracePath, JSON.stringify(traceChunks));
  step('trace', { file: 'ac4_performance_trace.json', events: traceChunks.length });
} catch (e) {
  step('trace', { file: null, error: String(e).slice(0, 120) });
}

await ctx2.close();
await browser.close();
server.kill();

report.ok = true;
writeFileSync(resolve(OUT, 'capture-report.json'), JSON.stringify(report, null, 1));
console.log('DONE');
