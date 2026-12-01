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
npm run test      # Vitest 11 tests (AC1/AC2/AC3 + J/K + 缩放翻页)
npm run build     # tsc --noEmit && vite build
npm run dev       # http://127.0.0.1:4181
npm run evidence  # 系统Chrome + playwright-core → docs/evidence/（先 npm run build；AC4 在 vite preview 生产构建上测）
```

Environment used for the verification below: Windows 10 (win32), Node v22.22.2,
npm 10.9.7, Vitest 3.2.7, Vite 6.4.1, React 18.3.1, tdesign-react 1.10.3
(UI 依赖已装入，本页以原生元素实现保证测试确定性), pdfjs-dist 4.10.38,
Chrome (version in `docs/evidence/capture-report.json`).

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
| `tools/capture-patch-evidence.mjs` | AC3 框选→PATCH 浏览器证据采集 |
| `tests/acceptance.test.tsx` | Vitest 组件测试（4 条验收标准映射 + 附加） |
| `tests/pdfLayerFactory.ts` | pdfLayer mock 工厂（jsdom 无 canvas） |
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
   capture-report：`AC4_first_screen {stopwatch_ms:1236, pages_observed:30,
   pdf_request_url:…/mock/contract_30p.pdf, threshold_ms:2000}`；
   翻页 `page_turn {ms:8, threshold_ms:300}`。
   截图 `ac4_30page_first_screen.png`（工具栏可见 "/ 30"，PDF 首行
   "page 1 / 30"，30 个缩略图）；CDP timeline trace
   `ac4_performance_trace.json`（290 events，devtools.timeline）。
   测法：`npm run build` 后在 **vite preview（生产构建）** 上测；
   经 sessionStorage 覆盖（`pdf_url_override`，src/mockApi.ts 读取）加载
   30 页文件；`domcontentloaded` 起表，canvas 首屏像素非空即停表；
   capture-report 同时记录实际发出的 PDF 请求 URL（contract_30p.pdf）
   与缩略图数量（30），双重证明被测对象是 30 页文件。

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
