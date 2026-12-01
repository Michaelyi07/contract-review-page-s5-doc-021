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
  `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  // 用有头模式（HEADFUL=1 显式控制）。原因：headless 下 DevTools 前端的
  // screencast 镜像会把 Performance 面板挤成 ~299px 窄条、Insights 侧栏宽度
  // 不足、绘制时机也不稳，导致「面板截图里看不到 LCP」。有头模式是 DevTools
  // 被设计使用时的工作状态，一次就能拿到完整面板。
  ...(process.env.HEADLESS === '1' ? ['--headless=new'] : []),
  '--no-sandbox', '--disable-gpu', '--window-size=1900,1150',
  '--window-position=40,20',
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
  // 轮询等 CDP 就绪并出现应用页 target。有头模式启动明显慢于 headless
  // （实测 4.5s 时 /json/list 里还没有应用页，直接报 app target not found）。
  let appT = null;
  for (let i = 0; i < 60; i++) {
    await wait(1000);
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      appT = list.find((t) => t.type === 'page' && t.url.includes(`:${APP}`)) || null;
    } catch { /* CDP 端口还没起来 */ }
    if (appT) break;
  }
  if (!appT) throw new Error('app target not found (CDP not ready within 60s)');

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
  // 不能只看 .screencast-viewport 宽度——实测该元素可能不存在但镜像仍在
  // （aria-label="Screencast view of debug target"，宽 1510px）。
  // 可靠判据：Performance 面板容器（aria-label="Performance panel"）的宽度。
  // 镜像在场时它只有 ~299px，关掉后铺满整个窗口（>1200px）。
  const panelWidth = async () => dt.evaluate(() => {
    const el = document.querySelector('[aria-label="Performance panel"]');
    return el ? Math.round(el.getBoundingClientRect().width) : 0;
  }).catch(() => 0);
  const screencastPresent = async () => dt.evaluate(() => {
    const sc = document.querySelector('.screencast-viewport, [aria-label="Screencast view of debug target"]');
    return !!sc && sc.getBoundingClientRect().width > 400;
  }).catch(() => false);

  let width = await panelWidth();
  let mirrorOn = await screencastPresent();
  if (mirrorOn || width < 800) {
    const toggle = dt.locator('[title="Toggle screencast"]').first();
    if (!(await toggle.count())) throw new Error('Toggle screencast button not found');
    await toggle.click({ force: true });
    await wait(2500);
    width = await panelWidth();
    mirrorOn = await screencastPresent();
  }
  step('screencast_off', { panel_width: width, mirror_present: mirrorOn });
  if (mirrorOn || width < 800) {
    throw new Error(`screencast mirror still shrinking the panel (panel=${width}px, mirror=${mirrorOn})`);
  }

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

  // 录制结束后**不要先动鼠标或按键**。官方文档：Insights 侧栏只针对"刚录制的
  // 这段 trace"生成，且若此前被关闭会收缩到面板左侧（需 left_panel_open 展开）。
  // 实测：录制后立刻 mouse.move + Escape 会让侧栏指标消失、LCP 再也读不到
  // （本脚本连续多个版本因此判 false）。顺序必须是：等 LCP → 再清浮层 → 截图。

  // Insights 侧栏：官方文档说明它是 Chrome 131 新增的，若此前被关闭会折叠到
  // 面板左侧，需点工具栏的「Show sidebar」（left_panel_open）展开。
  // 实测：按钮 title 就是「Show sidebar」，位置在工具栏最左 (2,67)。
  // 早期版本去找 title 含 "insights" 的按钮，永远找不到（本脚本踩过）。
  const sidebarInfo = async () => dt.evaluate(() => {
    const t = document.body.innerText || '';
    // 侧栏展开后：面板内出现 Insights 文案与 LCP 指标
    const hasInsights = /Insights/i.test(t) || /Largest Contentful Paint/i.test(t);
    const hasLcp = /LCP/.test(t);
    // 侧栏容器宽度（多路选择器，实测类名不稳）
    let w = 0;
    for (const sel of ['[class*="sidebar-insights"]', '[class*="insights"]', '[class*="sidebar"]']) {
      for (const el of Array.from(document.querySelectorAll(sel))) {
        const r = el.getBoundingClientRect();
        if (r.width > w && r.height > 200) w = Math.round(r.width);
      }
      if (w > 100) break;
    }
    return { width: w, hasInsights, hasLcp, hasMarker: !!document.querySelector('.marker-title') };
  }).catch(() => ({ width: 0, hasInsights: false, hasLcp: false }));

  // 先展开侧栏（点 Show sidebar），再等指标算出来
  let sb = await sidebarInfo();
  if (!sb.width || !sb.hasInsights) {
    const showSidebar = dt.locator('[title="Show sidebar"]').first();
    if (await showSidebar.count()) {
      await showSidebar.click({ force: true });
      await wait(2500);
      sb = await sidebarInfo();
      step('sidebar_expanded', { via: 'Show sidebar button', ...sb });
    }
  }
  // 侧栏指标异步计算，轮询等待（实测约 9s 后才有数值）
  // 判据用「侧栏有宽度 + 时间轴有 LCP marker」。不要要求 innerText 含 Insights：
  // 侧栏内容在 shadow/自定义渲染里，body.innerText 抓不到文案（实测 hasInsights
  // 恒为 false，但侧栏里 LCP 数值肉眼清晰可见）。
  for (let i = 0; i < 40; i++) {
    if (sb.width > 100 && (sb.hasLcp || sb.hasMarker)) break;
    await wait(500);
    sb = await sidebarInfo();
  }
  step('insights_panel', sb);
  if (!(sb.width > 100) || !(sb.hasLcp || sb.hasMarker)) {
    throw new Error(`Insights sidebar not rendered (${JSON.stringify(sb)}) — AC4 panel evidence incomplete`);
  }

  const panelMetrics = { note: 'LCP value is rendered in the Insights sidebar; the screenshot is the artifact, DOM text carries the label only' };
  step('panel_metrics', panelMetrics);

  // 清浮层：鼠标移到面板外 + Escape。顺序在拿到侧栏之后，先清会丢侧栏。
  await dt.mouse.move(30, 1030);
  await dt.keyboard.press('Escape');
  await wait(1200);
  const overlayGone = await dt.evaluate(
    () => !/Keyboard shortcuts for flame chart/i.test(document.body.innerText || ''),
  ).catch(() => false);
  step('overlay_cleared', { shortcuts_popup_gone: overlayGone });
  // 复核：侧栏与 LCP marker 仍在（清浮层动作不能把它们带走）
  const after = await sidebarInfo();
  if (!(after.width > 100) || !(after.hasLcp || after.hasMarker)) {
    throw new Error(`Insights sidebar/LCP marker lost after clearing overlay (${JSON.stringify(after)})`);
  }
  step('insights_still_visible', after);

  // 截图前清理干扰物：
  // 1) 顶部「DevTools 现已提供中文版」横幅（遮挡面板、且含界面提示语）
  // 2) 底部 Console 抽屉（占掉约 1/3 高度，且露出一堆 React Router 警告）
  // 这两处不影响 Performance 面板本身，但会让证据图显得杂糅。
  // 顶部横幅的关法是它自带的「Don't show again」按钮（实测文案），
  // 不是猜测性的选择器。点不到就跳过，不阻塞截图。
  const dontShow = dt.locator("text=/Don't show again/i").first();
  if (await dontShow.count()) {
    await dontShow.click({ force: true }).catch(() => {});
    await wait(800);
  }
  const bannerGone = await dt.evaluate(
    () => !/DevTools is now available in Chinese/i.test(document.body.innerText || ''),
  ).catch(() => false);
  step('banner_cleared', { chinese_banner_gone: bannerGone });
  // 关 Console 抽屉：按 Escape 或点工具栏/面板右上角的关闭，退化为按快捷键
  await dt.keyboard.press('Escape');
  await wait(400);
  const drawerClosed = await dt.evaluate(() => {
    const c = document.querySelector('.drawer, [class*="console-drawer"]');
    if (!c) return true;
    const r = c.getBoundingClientRect();
    return r.height === 0;
  }).catch(() => true);
  step('drawer_cleanup', { console_drawer_closed: drawerClosed });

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
