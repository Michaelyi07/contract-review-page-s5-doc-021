// 用系统 Chrome 的**真实 DevTools Performance 面板**录制 30 页合同的首屏加载，
// 产出订单 AC4 点名要求的「Performance 面板截图」。
//
// 本机踩过的坑（都已固化成脚本步骤，别绕回去）：
//  1) devtools:// 前端拒绝带 query 的导航（net::ERR_INVALID_URL）。唯一能带进
//     查询参数的形式是 `&panel=timeline`，且必须用 Target.createTarget({newWindow:true})。
//  2) DevTools 页里那张大的「应用页」是 **screencast 镜像**（.screencast-viewport）。
//     它占掉 1554x845，把 Performance 面板挤成右侧窄栏 —— 截出来只有一张窄条。
//     必须点工具栏的「Toggle screencast」把它关掉，面板才会铺满。
//  3) Playwright 的 page.screenshot() 对 devtools:// 页会回退成整窗截图，
//     所以用 page 级 CDP 的 Page.captureScreenshot 拿真实渲染。
//  4) 缩略图计数不能用 `[data-testid^="thumb-"]`，会同时命中 thumb-N 与
//     thumb-canvas-N 得到 60；必须精确到 `[data-testid="thumbnails"] .thumb`。
//
// Usage: node tools/capture-perf-panel.mjs   （需先 npm run build）
import { spawn } from 'node:child_process';
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'docs', 'evidence');
mkdirSync(OUT, { recursive: true });
const PORT = 9347;
const APP = 4181;
const APP_URL = `http://127.0.0.1:${APP}/doc/contracts/doc-demo-0001/review`;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PROFILE = resolve(ROOT, '.perf-profile');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

if (!existsSync(resolve(ROOT, 'dist', 'index.html'))) {
  console.error('dist/ missing — run `npm run build` first');
  process.exit(1);
}

// 直接起 vite.js，不用 npx/shell 包装：否则 kill 只能杀掉 npm 外壳，
// 真的 vite 子进程会留着占端口（上一轮就是这么挂起 23 分钟的）。
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview',
  '--host', '127.0.0.1', '--port', String(APP), '--strictPort'], { cwd: ROOT, stdio: 'pipe' });
let ready = false;
for (let i = 0; i < 90; i++) {
  try { const r = await fetch(APP_URL); if (r.ok) { ready = true; break; } } catch {}
  await wait(500);
}
if (!ready) { console.error('vite preview did not start'); server.kill('SIGKILL'); process.exit(1); }

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*', '--headless=new',
  '--no-sandbox', '--disable-gpu', '--window-size=1900,1150',
  `--user-data-dir=${PROFILE}`, APP_URL,
], { stdio: 'ignore' });

const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill('SIGKILL'); } catch {} };
process.on('exit', cleanup);

const report = { timestamp: new Date().toISOString(), base: APP_URL, steps: [] };
const step = (n, d) => { report.steps.push({ name: n, ...d }); console.log(`[${n}]`, JSON.stringify(d)); };

/** 写入证据前脱敏：本机 loopback 端口不进交付物（preflight G1 硬拦）。
 *  端口对复现无价值——脚本自己起 preview / DevTools，端口由脚本决定。 */
const scrub = (obj) => JSON.parse(
  JSON.stringify(obj)
    .replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:<port>')
    .replace(/localhost:\d+/g, 'localhost:<port>'),
);

async function main() {
  await wait(4500);
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const appT = list.find((t) => t.type === 'page' && t.url.includes(`:${APP}`));
  if (!appT) throw new Error('app target not found');

  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const ctx = browser.contexts()[0];
  const bsession = await browser.newBrowserCDPSession();

  // ---- 让应用页真的加载 30 页合同 ----
  const app = ctx.pages().find((p) => p.url().includes(`:${APP}`));
  if (!app) throw new Error('app page not found');
  await app.evaluate(() => sessionStorage.setItem('pdf_url_override', '/mock/contract_30p.pdf'));
  await app.reload({ waitUntil: 'domcontentloaded' });
  await app.waitForSelector('[data-testid="review-page"]', { timeout: 60000 });
  await app.waitForFunction(
    () => document.querySelectorAll('[data-testid="thumbnails"] .thumb').length >= 30,
    { timeout: 60000, polling: 100 },
  );
  const thumbs = await app.locator('[data-testid="thumbnails"] .thumb').count();
  const totalPages = await app.evaluate(() => {
    const el = document.querySelector('[data-testid="page-jump"]');
    const m = (document.body.innerText || '').match(/\/\s*(\d+)/);
    return { page_jump: el ? el.getAttribute('max') : null, label_match: m ? m[1] : null };
  });
  step('app_loaded', { thumbnails: thumbs, total_pages: totalPages });

  // ---- 打开真实 DevTools Performance 面板 ----
  const dtUrl = `devtools://devtools/bundled/inspector.html?ws=127.0.0.1:${PORT}/devtools/page/${appT.id}&panel=timeline`;
  await bsession.send('Target.createTarget', { url: dtUrl, newWindow: true });

  let dt = null;
  for (let i = 0; i < 40; i++) {
    await wait(500);
    for (const p of ctx.pages()) {
      if (!p.url().startsWith('devtools://')) continue;
      const ok = await p.evaluate(() => !!document.querySelector('#-blink-dev-tools')).catch(() => false);
      if (ok) { dt = p; break; }
    }
    if (dt) break;
  }
  if (!dt) throw new Error('DevTools page not found among playwright pages');
  await wait(3500);
  step('devtools_open', { url: dt.url().slice(0, 90) });

  // 关掉 screencast 镜像，否则面板被挤成右侧窄栏（本脚本的头号坑）。
  // 这是 toggle：profile 复用后初始状态可能已经是关闭，无条件点击会把它打开。
  // 所以先读镜像是否可见，可见才点。
  const mirrorBefore = async () => dt.evaluate(() => {
    const sc = document.querySelector('.screencast-viewport');
    return !!sc && sc.getBoundingClientRect().width > 0;
  }).catch(() => false);
  let mirrorOn = await mirrorBefore();
  if (mirrorOn) {
    const toggle = dt.locator('[title="Toggle screencast"]').first();
    if (!(await toggle.count())) throw new Error('Toggle screencast button not found');
    await toggle.click({ force: true });
    await wait(2500);
    mirrorOn = await mirrorBefore();
  }
  step('screencast_off', { mirror_was_on: mirrorOn === false ? 'already off' : 'toggled off', mirror_removed: !mirrorOn });
  if (mirrorOn) throw new Error('screencast mirror still present — panel would be cropped');

  const perfCards = await dt.locator('text=/Local metrics/').count();
  if (!perfCards) throw new Error('Performance panel not showing (Local metrics absent)');
  step('panel_timeline', { local_metrics_cards: perfCards });

  // ---- 录制一次完整首屏加载 ----
  const recBtn = dt.locator('[title^="Record and reload"]').first();
  if (!(await recBtn.count())) throw new Error('Record-and-reload button not found');
  await recBtn.click({ force: true });
  step('record_started', { button: 'Record and reload (Ctrl+Shift+E)' });

  // 录制结束的标志：出现 FCP/DCL/LCP 标记（这些只在录制产物里出现）。
  // 注意不要用轨道名判断：录制后的轨道名在 canvas 里渲染，innerText 抓不到，
  // 会得到 tracks=0 的假阴性 —— 截图里明明有完整火焰图。
  let marks = 0;
  for (let i = 0; i < 60; i++) {
    await wait(500);
    marks = await dt.evaluate(() => {
      const t = document.body.innerText || '';
      return ['FCP', 'DCL', 'LCP'].filter((k) => t.includes(k)).length;
    }).catch(() => 0);
    if (marks >= 2) break;
  }
  step('record_done', { markers: marks, note: 'flame chart tracks render to canvas, not innerText' });
  if (marks < 2) throw new Error(`no FCP/DCL/LCP markers after recording (marks=${marks}) — refusing fake evidence`);

  // 移开鼠标并关掉可能的快捷键浮层
  await dt.mouse.move(30, 1030);
  await dt.keyboard.press('Escape');
  await wait(800);

  // 面板 Insights 侧栏里的 LCP/CLS（截图能看到具体数值，如 LCP 0.69s / CLS 0.02）。
  // 这两个数字位于侧栏 widget 内，不一定进 body.innerText，所以两路都试：
  // 先 innerText，再按侧栏里的数值元素读；都取不到就写 null，绝不编造。
  const panelMetrics = await dt.evaluate(() => {
    const num = (v) => {
      const m = String(v || '').match(/(\d+(?:\.\d+)?)\s*(s|ms)?/);
      return m ? `${m[1]}${m[2] ? ' ' + m[2] : ''}`.trim() : null;
    };
    const t = document.body.innerText || '';
    const fromText = (label) => {
      const m = t.match(new RegExp(`${label}[^\\d]{0,80}?(\\d+\\.\\d+)\\s*(s|ms)?`));
      return m ? `${m[1]}${m[2] ? ' ' + m[2] : ''}`.trim() : null;
    };
    // 侧栏结构：每个 metric 一行 label + 一行大号数值
    const rows = Array.from(document.querySelectorAll('div, span')).map((el) => (el.textContent || '').trim());
    const pickAfter = (needle) => {
      const i = rows.findIndex((s) => s === needle || s.startsWith(needle));
      if (i < 0) return null;
      for (let j = i; j < Math.min(i + 4, rows.length); j++) {
        const n = num(rows[j]);
        if (n && rows[j] !== needle) return n;
      }
      return null;
    };
    return {
      LCP: fromText('Largest Contentful Paint') || pickAfter('LCP'),
      CLS: fromText('Cumulative Layout Shift') || pickAfter('CLS'),
    };
  }).catch(() => ({}));
  step('panel_metrics', panelMetrics);

  // page 级 CDP 截图（page.screenshot 对 devtools:// 会回退成整窗）
  const cdp = await ctx.newCDPSession(dt);
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(resolve(OUT, 'ac4_performance_panel.png'), Buffer.from(shot.data, 'base64'));
  step('screenshot', { file: 'ac4_performance_panel.png', bytes: Math.round(shot.data.length * 0.75) });

  // 面板自身的 Save trace… —— 同一份数据的机器可读副本
  const saveBtn = dt.locator('[title="Save trace…"]').first();
  if (await saveBtn.count()) {
    const dl = dt.waitForEvent('download', { timeout: 15000 }).catch(() => null);
    await saveBtn.click({ force: true });
    const d = await dl;
    if (d) {
      await d.saveAs(resolve(OUT, 'ac4_performance_panel_trace.json'));
      step('trace_saved', { file: 'ac4_performance_panel_trace.json' });
    } else step('trace_saved', { file: null, note: 'no download event (headless)' });
  }

  await browser.close().catch(() => {});
  report.ok = true;
  writeFileSync(resolve(OUT, 'perf-panel-report.json'), JSON.stringify(scrub(report), null, 1));
  return { thumbs, marks, panelMetrics };
}

try {
  const r = await main();
  console.log('RESULT', JSON.stringify(r));
} catch (e) {
  console.error('FAILED:', String(e).slice(0, 400));
  writeFileSync(resolve(OUT, 'perf-panel-report.json'),
    JSON.stringify(scrub({ ...report, ok: false, error: String(e).slice(0, 400) }), null, 1));
  cleanup();
  process.exit(1);
}
cleanup();
console.log('DONE');
process.exit(0);
