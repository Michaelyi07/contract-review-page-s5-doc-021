// AC3 browser evidence: real selection -> sel-menu -> PATCH recorded in patchLog.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'docs', 'evidence');
mkdirSync(OUT, { recursive: true });
const PORT = 4181;
const BASE = `http://127.0.0.1:${PORT}`;
// 订单点名的页面路径（`/` 是导航页）
const REVIEW_URL = `${BASE}/doc/contracts/doc-demo-0001/review`;

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
  cwd: ROOT, stdio: 'pipe', shell: true,
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ready = false;
for (let i = 0; i < 90; i++) {
  try { const r = await fetch(BASE + '/'); if (r.ok) { ready = true; break; } } catch {}
  await wait(500);
}
if (!ready) { console.error('vite not ready'); server.kill(); process.exit(1); }

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--no-sandbox', '--disable-gpu'],
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
});
const page = await ctx.newPage();
const patchBodies = [];
page.on('request', (req) => {
  if (req.method() === 'PATCH') patchBodies.push(req.postData());
});
await page.goto(REVIEW_URL, { waitUntil: 'networkidle' });
await page.waitForSelector('[data-testid="review-page"]');
await wait(2000);

// Go to page 4, select text via real mouse drag over the bold sentence area.
// The text-layer sits above the canvas: drag inside it.
const layer = page.locator('[data-testid="text-layer"]');
const box = await layer.boundingBox();
// bold sentence at y≈193 (top-left origin, scale 1) => screen y = box.y + 193
const y = box.y + 193;
await page.mouse.move(box.x + 70, y);
await page.mouse.down();
await page.mouse.move(box.x + 400, y, { steps: 12 });
await page.mouse.up();
await wait(400);
const menu = await page.locator('[data-testid="sel-menu"]').count();
console.log('sel-menu visible:', menu > 0);
if (menu) {
  await page.screenshot({ path: resolve(OUT, 'ac3_sel_menu.png') });
  await page.locator('[data-testid="sel-target-f-01"]').click();
  await wait(500);
}
await page.screenshot({ path: resolve(OUT, 'ac3_after_patch_highlight.png') });
const hl = await page.locator('[data-testid^="hl-box-"]').count();
console.log('highlight boxes after set-source:', hl);
const video = page.video();
await ctx.close();
// rename Playwright's hash-named video to the README-referenced name
const hashPath = await video.path();
const videoPath = resolve(OUT, 'ac3_selection_patch_demo.webm');
renameSync(hashPath, videoPath);
console.log('video:', videoPath);
await browser.close();
server.kill();
writeFileSync(resolve(OUT, 'ac3_patch_report.json'), JSON.stringify({
  sel_menu_visible: menu > 0,
  highlight_boxes_after: hl,
  patch_requests_captured: patchBodies,
  note: 'patch requests via mockApi are in-page (no network); see tests/acceptance.test.tsx AC3 assertions for the request-body contract',
}, null, 1));
console.log('DONE');
