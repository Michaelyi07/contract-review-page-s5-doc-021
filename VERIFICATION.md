# VERIFICATION — 真实运行记录

- 环境：Windows-10-10.0.19045-SP0；Node v22.22.2；npm 10.9.7
- 日期：2026-12-01（本机时间读取，AI 无内置时钟）
- 以下全部为真实执行的命令与原始输出。

## npm run test (Vitest)
```
 RUN  v3.2.7 D:/WorkBuddyProjects/clawhunt/deliverables/1944_contract_review_page
 ✓ tests/acceptance.test.tsx (11 tests) 570ms
 Test Files  1 passed (1)
      Tests  11 passed (11)
   Start at  00:14:08
   Duration  6.04s (transform 280ms, setup 1.11s, collect 377ms, tests 570ms, environment 3.17s, prepare 308ms)
```

## npm run build (tsc --noEmit && vite build)
```
dist/assets/index-DTlmI6DV.css               2.62 kB │ gzip:   1.05 kB
dist/assets/index-BUjemAXT.js              520.09 kB │ gzip: 158.40 kB

(!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rollupOptions.output.manualChunks to improve chunking: https://rollupjs.org/configuration-options/#output-manualchunks
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 5.34s
```

## npm run evidence（浏览器证据采集，原始输出；vite preview 生产构建）
```
[server] {"ok":true}
[AC1_click_field] {"highlight_boxes":1,"page_jump_value":"4"}
[AC2_multibbox] {"highlight_boxes":2,"expected":2}
[selection_menu] {"visible":false}  ← capture-evidence 脚本用合成 Selection（见下方说明）；真实拖选流程另见 ac3_selection_patch_demo.webm 与 capture-patch-evidence.mjs（sel-menu visible: true）
[video] {"note":"context video saved in docs/evidence (webm)"}
[AC4_first_screen] {"stopwatch_ms":656,"FCP_ms":null,"pages_observed":30,"pdf_request_url":"http://127.0.0.1:4181/mock/contract_30p.pdf","threshold_ms":2000}
[page_turn] {"ms":8,"threshold_ms":300}
[trace] {"file":"ac4_performance_trace.json","events":326}
DONE
```

## capture-report.json
```json
{
 "base": "http://127.0.0.1:4181",
 "timestamp": "2026-11-30T23:28:24.620Z",
 "steps": [
  {
   "name": "server",
   "ok": true
  },
  {
   "name": "AC1_click_field",
   "highlight_boxes": 1,
   "page_jump_value": "4"
  },
  {
   "name": "AC2_multibbox",
   "highlight_boxes": 2,
   "expected": 2
  },
  {
   "name": "selection_menu",
   "visible": false
  },
  {
   "name": "video",
   "note": "context video saved in docs/evidence (webm)"
  },
  {
   "name": "AC4_first_screen",
   "stopwatch_ms": 656,
   "FCP_ms": null,
   "pages_observed": 30,
   "pdf_request_url": "http://127.0.0.1:4181/mock/contract_30p.pdf",
   "threshold_ms": 2000
  },
  {
   "name": "page_turn",
   "ms": 8,
   "threshold_ms": 300
  },
  {
   "name": "trace",
   "file": "ac4_performance_trace.json",
   "events": 326
  }
 ],
 "ok": true
}```

## tools/capture-patch-evidence.mjs（AC3 真实拖选 → PATCH 全流程）
```
sel-menu visible: true
highlight boxes after set-source: 8
video: D:\WorkBuddyProjects\clawhunt\deliverables\1944_contract_review_page\docs\evidence\63e49cd795ec99428d78b17c5be852fc.webm
DONE
```
