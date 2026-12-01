# VERIFICATION — 真实运行记录

- 环境：Windows-10-10.0.19045-SP0；Node v22.22.2；npm 10.9.7；Chrome 158.0.8127.37
- 日期：2026-12-01（本机时间读取，AI 无内置时钟）
- 以下全部为真实执行的命令与原始输出（本机绝对路径以 `<repo>` 代指仓库根）。

## npm run test (Vitest)
```
 ✓ tests/selectionToBboxes.test.ts (7 tests)
 ✓ tests/acceptance.test.tsx (18 tests)

 Test Files  2 passed (2)
      Tests  25 passed (25)
```
无 `Unhandled Errors`。（此前版本有 1 条未处理 rejection：`docReviewData` 只
`.then` 不 `.catch`，未知路由 id 会静默失败。已改为渲染 `review-error` 状态，
并由「unknown route id surfaces an error」这条测试断言。）

类型检查：`npx tsc --noEmit` → 退出码 0（无输出）。

## npm run build (tsc --noEmit && vite build)
```
dist/index.html                              0.35 kB │ gzip:   0.29 kB
dist/assets/pdf.worker.min-yatZIOMy.mjs  1,375.84 kB
dist/assets/index-BafNCN7-.css             173.42 kB │ gzip:  19.02 kB
dist/assets/index-OrDX7mLQ.js              991.01 kB │ gzip: 303.87 kB
(!) Some chunks are larger than 500 kB after minification.
✓ built in 1m 12s
```

## npm run evidence（AC1/AC2/AC4 采集，vite preview 生产构建）
```
[server] {"ok":true}
[AC1_click_field] {"highlight_boxes":1,"page_jump_value":"4"}
[AC2_multibbox] {"highlight_boxes":2,"expected":2}
[selection_menu] {"visible":false}   ← 本脚本用合成 Selection；真实拖选见下方 capture-patch-evidence
[video] {"file":"ac1_ac2_linkage_demo.webm","saved":true}
[AC4_first_screen] {"stopwatch_ms":889,"FCP_ms":352,"LCP_ms":null,"TTFB_ms":11,
  "pages_observed":30,"pdf_request_url":"http://127.0.0.1:<port>/mock/contract_30p.pdf",
  "threshold_ms":2000,"method":"原生 paint/lcp 条目 + 秒表（domcontentloaded→首屏 canvas 有像素）"}
[page_turn] {"ms":126,"ms_min":108,"ms_median":126,"ms_max":186,
  "samples":[{"ms":186,"from":1,"to":2},{"ms":126,"from":1,"to":2},{"ms":110,"from":1,"to":2},
  {"ms":109,"from":1,"to":2},{"ms":142,"from":1,"to":2},{"ms":108,"from":1,"to":2},{"ms":165,"from":1,"to":2}],
  "threshold_ms":300,"within_threshold":"7/7","page_definitely_advanced":true,
  "method":"timer starts before click; waits for page number change + canvas data-rendered-page match + 2 rAF; polling 4ms; median of 7 turns"}
[trace] {"file":"ac4_performance_trace.json","events":479}
DONE
```

### 本轮修掉的测量缺陷（都是「数字看起来对、其实测错了」）
1. **缩略图计数 60 而非 30**：选择器 `[data-testid^="thumb-"]` 同时命中
   缩略图按钮 `thumb-N` 与其中的 `thumb-canvas-N`。改为精确
   `[data-testid="thumbnails"] .thumb`，实测 30。
2. **`FCP_ms` 恒为 null**：旧版从 CDP `Performance.getMetrics` 取
   `FirstContentfulPaint`，headless 下该指标不存在。改为读浏览器原生
   `performance.getEntriesByType('paint')`，本文件记录的这一轮 FCP 352 ms。
   （`LCP_ms` 仍为 null 属正常：LCP 要等页面交互/可见性变化才上报，
    headless 首屏静态加载阶段拿不到，故如实写 null；首屏结论由秒表 + FCP 支撑。）
3. **翻页 8 ms 的假阴性 → 又发现第二个假信号**：旧版计时器在 `click()`
   之后启动，且等待条件是「画布底部有像素」（旧帧本来就满足，立刻返回）。
   改为计时覆盖点击后，又踩到第二个坑：用「canvas 尺寸变了」判断新页画完，
   而本 mock 所有页尺寸相同、给 `canvas.width` 赋同样的值属性不变，该条件
   永远不成立（实测 10 s 超时）。旧代码里写成 `... || c.width > 0` 兜底，
   使条件恒真 —— 等于根本没检查重绘。
   正解：组件在 `renderPage` 完成后把当前页号写到 canvas 的
   `data-rendered-page` 属性，脚本等「页号变化 && 该属性与新页号一致」，
   再等 2 帧。本文件记录的这一轮中位数 126 ms（7 次：108–186 ms），7/7 达标。
4. **单次取样不足以下结论**：同一构建同一机器，多轮重跑实测波动明显 ——
   首屏 639–1013 ms、FCP 264–428 ms、翻页中位数 106–126 ms；其中一轮出现
   首次翻页 411 ms（冷启动首帧开销），导致该轮 6/7 达标，其余各轮 7/7。
   旧脚本只报一次数字，结论会随运气漂移；改为连续 7 次并报 min/median/max
   与达标次数，并且**以入库的 capture-report.json 为唯一权威**，文档里的
   单点数字只是该文件的摘录，不作为结论依据。结论按分布成立：首屏始终远低于
   2000 ms，翻页常态 100–190 ms。

## npm run evidence:perf（真实 DevTools Performance 面板录制）
脚本 `tools/capture-perf-panel.mjs`：起生产构建 → 让应用页加载
`mock/contract_30p.pdf`（sessionStorage `pdf_url_override`，等 DOM 里出现
30 个 `.thumb` 才算加载成功）→ 以 `Target.createTarget({newWindow:true})`
打开附带 DevTools（`&panel=timeline`）→ 关闭 screencast 镜像 → 点
「Record and reload」录一次完整首屏 → page 级 CDP 截图。
```
[app_loaded] {"thumbnails":30,"total_pages":{"page_jump":null,"label_match":"30"}}
[devtools_open] {"url":"devtools://devtools/bundled/inspector.html?ws=127.0.0.1:<port>/..."}
[screencast_off] {"mirror_was_on":"already off","mirror_removed":true}
[panel_timeline] {"local_metrics_cards":1}
[record_started] {"button":"Record and reload (Ctrl+Shift+E)"}
[record_done] {"markers":3,"note":"flame chart tracks render to canvas, not innerText"}
[panel_metrics] {"LCP":null,"CLS":null}
[screenshot] {"file":"ac4_performance_panel.png","bytes":118905}
[trace_saved] {"file":null,"note":"no download event (headless)"}
DONE
```
产物：`docs/evidence/ac4_performance_panel.png`（真实面板火焰图）、
`docs/evidence/perf-panel-report.json`。

面板截图里可直接读到（属面板渲染值，DOM 取不到，故 report 里那两个字段
如实写 null，不编造）。
截图可读到的 Summary 耗时分解：**Scripting 921 ms / Rendering 197 ms /
Total 3 103 ms**（该 Total 覆盖整个录制窗口含后续动作，不是首屏时间；
首屏时间是 capture-report 里的 stopwatch/FCP）。该轮录制时 Insights 侧栏
处于收起状态，LCP/CLS 数值不在图内，故本文不引用这两个数字。

### 本机 DevTools 的三个坑（已固化进脚本注释）
1. `devtools://` 前端拒绝任何带 query 的导航（`net::ERR_INVALID_URL`）。
   唯一可用的形式是 `&panel=timeline` + `Target.createTarget({newWindow:true})`。
   加了 `dockSide=undocked` 或 `loadTimelineFromURL=` 都会直接 ERR_INVALID_URL。
2. DevTools 页里占满左侧的大画面是 **screencast 镜像**
   （`.screencast-viewport`，1554×845），它把 Performance 面板挤成右侧窄栏。
   不关掉它，截出来的就是一张窄条 —— 这正是上一版「有 trace 无面板截图」的来源。
   它是 toggle，profile 复用后初始状态可能已是关闭，无条件点击会重新打开，
   所以脚本先读状态再决定是否点击。
3. `page.screenshot()` 对 `devtools://` 页会回退成整窗截图（含浏览器边框），
   必须用 page 级 CDP 的 `Page.captureScreenshot`。

## 安全修复：pdf_url 覆盖白名单（precheck critic:safety 拦下项）

上一轮 precheck 返回 `would_pass:false`，唯一缺陷是 `critic:safety`：
"sessionStorage for a URL override hook ... common vectors for XSS and untrusted
content execution if the URL is not strictly validated"。这是真实问题：旧实现把
`sessionStorage.pdf_url_override` 的值原样当成 pdf_url 交给 pdf.js。

修法（src/mockApi.ts）：新增 `sanitizePdfUrl()`，只接受
`/mock/contract_12p.pdf` 与 `/mock/contract_30p.pdf` 两个本站相对路径；
绝对 URL、协议相对（`//`）、`javascript:` / `data:`、含 `..` 或反斜杠的穿越、
带 query/fragment 的一律返回 null 并回落到 mock 自带 pdf_url。
配 4 条回归测试（白名单命中 / 11 种恶意花样全部拒绝 / docReviewData 丢弃非法值 /
docReviewData 仅在白名单值上生效），见
`tests/acceptance.test.tsx` 的「安全：pdf_url 覆盖白名单」。

## tools/capture-patch-evidence.mjs（AC3 真实拖选 → PATCH 全流程）
```
sel-menu visible: true
highlight boxes after set-source: 8
video: <repo>\docs\evidence\ac3_selection_patch_demo.webm
DONE
```

## 退出码读取注意
不要用 `cmd | tail` 之类的管道读退出码：管道返回的是 `tail` 的状态，不是被
测命令的状态（本次排错中因此一度得到假的 0）。正确写法：
`cmd >/dev/null 2>&1; echo $?`
