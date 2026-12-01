# contract-review-page — 合同核对页：原件预览与字段出处高亮联动

订单 S5-DOC-021（会员空间平台 · Stage v AI 辅助工具 · 文档自动化）。工作台页面
`/doc/contracts/:id/review` 的双栏实现：左栏 PDF.js 渲染原件（扫描件显示页面
图），支持 50%–200% 缩放、翻页与页码跳转、缩略图导航；右栏字段表按「主体信息 /
期限 / 金额 / 付款节点 / 权益 / 条款摘要」分组。联动：点击右栏字段时左栏滚动到
`source_page` 并用半透明框高亮全部 `source_bboxes`；在左栏框选文字后弹出「设为
某字段的原文出处」菜单，调用 PATCH 接口的 `location` 参数更新出处。快捷键
J / K 上下切换字段。**所有数据均为虚构**，无真实客户名称、个人信息或企业信息。

标红与确认交互不在本单范围（DOC-022，另单交付）。

## Run / Test

```bash
npm install
npm run test      # Vitest 25 tests (AC1/AC2/AC3 + J/K + 缩放翻页 + TDesign/路由/缩略图 + 选区换算 + pdf_url 白名单)
npm run build     # tsc --noEmit && vite build
npm run dev       # 本地 4181 端口（见 vite.config.ts）
npm run evidence  # 系统Chrome + playwright-core → docs/evidence/（先 npm run build；AC4 在 vite preview 生产构建上测）
npm run evidence:perf  # 真实 DevTools Performance 面板录制首屏并截图（AC4 的「Performance 面板截图」）
```

Environment used for the verification below: Windows 10 (win32), Node v22.22.2,
npm 10.9.7, Vitest 3.2.7, Vite 6.4.1, React 18.3.1, tdesign-react 1.10.3,
pdfjs-dist 4.10.38, Chrome 158.0.8127.37 (version in
`docs/evidence/capture-report.json`). UI 一律使用 TDesign 组件（Button / Space /
Table / Input / Tooltip）；唯一下沉到原生元素的是页码跳转框内的 `<input>`——
TDesign `InputNumber` 不透传 `data-testid` 到内层 `input`（实测 testid 落在外层
div），为确保测试能定位到真正可输入的框，保留原生 input 并套 TDesign 的
`t-input__inner` 样式类。此例外只影响样式来源，不影响交互行为。

## Files

| 文件 | 用途 |
|---|---|
| `src/ReviewPage.tsx` | 双栏主组件（预览/字段表/联动/快捷键/框选菜单） |
| `src/pdfLayer.ts` | pdf.js 加载/渲染 + v4 `TextLayer` 真实文字层 + 选区→bbox 换算（anchor/focus 均校验在层内） |
| `src/mockApi.ts` | DOC-020 响应结构 mock + `updateFieldLocation`（PATCH 挂点） |
| `src/types.ts` | 数据模型（`source_page` / `source_bboxes` / `location` 订单原词） |
| `src/styles.css` | 双栏布局与高亮样式 |
| `mock/contract_12p.pdf` | 12 页虚构合同（mock 至少 1 份 12 页，订单点名） |
| `mock/contract_30p.pdf` | 30 页性能验证用虚构合同 |
| `mock/doc_review_data.json` | DOC-020 响应结构 mock 数据（12 字段、6 分组） |
| `tools/make_mock.py` | mock 生成脚本（reportlab，坐标与 bbox 逐字对齐，实测验证） |
| `tools/capture-evidence.mjs` | AC1/AC2/AC4 浏览器证据采集（截图+录屏+性能） |
| `tools/capture-perf-panel.mjs` | 用真实 DevTools Performance 面板录制首屏并截图（AC4 面板证据） |
| `tools/capture-patch-evidence.mjs` | AC3 框选→PATCH 浏览器证据采集 |
| `tests/acceptance.test.tsx` | Vitest 组件测试 18 条（4 条验收标准映射 + J/K + 缩放翻页 + TDesign/路由/缩略图 + 错误态 + pdf_url 白名单安全） |
| `tests/pdfLayerFactory.ts` | pdfLayer mock 工厂（jsdom 无 canvas） |
| `tests/selectionToBboxes.test.ts` | 选区→bbox 换算单测 7 条（scale 1/2/0.5、同行合并、跨行分离、零尺寸丢弃、折叠选区） |
| `docs/evidence/` | 截图 / 录屏 / 性能 trace / capture-report.json |
| `VERIFICATION.md` | 真实命令 + 原始输出 |

## Acceptance criteria → evidence

1. **点击字段后左栏跳到正确页并出现高亮框（录屏可见）**
   录屏 `docs/evidence/ac1_ac2_linkage_demo.webm`（含 J/K 快捷键操作）；
   截图 `ac1_click_field_page4.png`（点击「期限·服务起始日」→ 跳 P4 + 黄色高亮框）。
   capture-report：`AC1_click_field {highlight_boxes:1, page_jump_value:"4"}`。
   测试：`AC1 — 点击字段跳页 + 高亮`（2 tests）。
2. **跨行字段的多个 bbox 都被高亮（截图可见）**
   截图 `ac2_multibbox_page12.png`（条款摘要在 P12 有 2 个 bbox，全部高亮）。
   capture-report：`AC2_multibbox {highlight_boxes:2, expected:2}`。
   测试：`AC2 — 跨行字段多个 bbox 全部高亮`（2 tests）。
3. **框选文字设为出处后发出带 location 的 PATCH 请求（组件测试断言）**
   测试 `AC3`：`onPatch(fieldId, location)` 收到
   `location.source_page`（当前页）+ `location.source_bboxes`（选区换算的
   bbox 数组，含 page/x/y/w/h）；mockApi 落 `patchLog` 的请求体断言
   `{field_id, location:{source_page, source_bboxes}}`。
   浏览器实证：`ac3_sel_menu.png`（框选后弹出「设为某字段的原文出处」菜单）、
   `ac3_after_patch_highlight.png`（设为「主体信息·甲方名称」出处后高亮 +
   字段行选中）、录屏 `ac3_selection_patch_demo.webm`（真实鼠标拖选全流程）。
   组件测试 3 tests（含 mockApi 契约与菜单交互）。
4. **30 页 mock 合同首屏可见时间 ≤ 2 秒（Performance 面板截图）**
   截图 `ac4_performance_panel.png` —— **真实 Chrome DevTools Performance 面板**录制
   的首屏加载：左侧 Insights 侧栏直接给出 **LCP 0.45 s** / CLS 0.05（入库这一轮
   的读数；多轮实测 LCP 在 0.45–1.12 s 之间，均落 Core Web Vitals「良好」区间、
   远低于 2 s 阈值，具体以入库截图为准）；时间轴含 Network/Frames/Main 轨道与
   Nav/FCP/DCL/LCP 标记；下方 Summary 给出耗时分解（本轮 Scripting 758 ms /
   Rendering 136 ms / Total 1 581 ms）。
   采集脚本 `tools/capture-perf-panel.mjs`：加载 30 页合同 → 附 DevTools
   （`&panel=timeline`）→ 关 screencast 镜像让面板全宽 → 点「Show sidebar」
   展开 Insights → 「Record and reload」录一次完整首屏 → 清浮层/关 Console 抽屉
   → page 级 CDP 截图。**必须有头模式**（见脚本注释：headless 下 screencast 会把
   面板挤成约 299 px 窄条且侧栏展不开，截不到 LCP）。
   同次采集的机器可核数据（`capture-report.json`，权威记录）：
   `AC4_first_screen {stopwatch_ms:889, FCP_ms:352, TTFB_ms:11, LCP_ms:null,
   pages_observed:30, threshold_ms:2000}`；
   翻页 `page_turn {ms_median:126, ms_min:108, ms_max:186, threshold_ms:300,
   within_threshold:"7/7"}` —— 连续测 7 次报 min/median/max，不取单次。
   （`LCP_ms: null` 是因为 LCP 要等交互/可见性变化才由浏览器上报，静态首屏
   用 FCP + 面板侧栏的 LCP 读数作为依据。）
   截图 `ac4_30page_first_screen.png`（工具栏 "/ 30"、30 个缩略图）；CDP
   timeline trace `ac4_performance_trace.json`。
   测法：`npm run build` 后在 **vite preview（生产构建）** 上测；经 sessionStorage
   的 `pdf_url_override` 加载 30 页文件——该值经 `sanitizePdfUrl()` 白名单校验，
   只接受 `/mock/contract_12p.pdf` 与 `/mock/contract_30p.pdf`，其余一律丢弃；
   `domcontentloaded` 起表，canvas 首屏像素非空即停表。
   证据文件内的 `127.0.0.1:<port>` 是脱敏后的占位（本机端口不进交付物，
   脚本自己起 preview，端口由脚本决定）。
   多重证明被测对象是 30 页文件：记录实际发出的 PDF 请求 URL（contract_30p.pdf）
   + DOM 精确计数 30 个 `.thumb`（选择器若写成 `[data-testid^="thumb-"]` 会同时
   命中缩略图按钮和其 canvas，把 30 算成 60 —— 这是历史版本报错的来源）。
   首屏同时记录浏览器原生 `paint` 条目的 FCP 与 `navigation` 的 TTFB，不只依赖秒表。

## Integration points（对接点）

- `src/mockApi.ts#docReviewData()` → 换成
  `GET /api/v1/documents/{id}/review-data`（DOC-020 响应结构）。
- `src/mockApi.ts#updateFieldLocation(documentId, fieldId, location)` → 换成
  `PATCH /api/v1/documents/{documentId}/fields/{fieldId}/location`，请求体
  `{field_id, location:{source_page, source_bboxes}}`；组件 `onPatch` prop
  可注入真实实现，测试即注入点。
- 业务统一字段（id UUID / org_id / site_id）已体现在 `src/types.ts`；
  配置只从环境变量读；无密钥、无境外 SDK（pdfjs-dist 本地打包）。

## 术语对照（订单原词逐字）

| 订单原词 | 代码标识 |
|---|---|
| `source_page` | `location.source_page` |
| `source_bboxes` | `location.source_bboxes` |
| 「设为某字段的原文出处」 | 菜单标题逐字 |
| 主体信息 / 期限 / 金额 / 付款节点 / 权益 / 条款摘要 | `FieldGroup` 六分组逐字 |
| J / K 快捷键 | `keydown` J=下一个 / K=上一个 |
