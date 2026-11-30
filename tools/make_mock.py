"""Generate the fictional contract PDFs (12-page mock + 30-page perf file).

Text is placed at KNOWN coordinates so the mock field source_bboxes match the
rendered page exactly (1-page-per-fact layout: each field's sentence sits at a
fixed position on its source_page). All content fictional.
"""
from __future__ import annotations

import json
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parent.parent
MOCK = ROOT / "mock"
MOCK.mkdir(exist_ok=True)

W, H = A4  # 595 x 842 pt

# Field sentence drawn at a fixed rect on its page.
SENT_X, SENT_Y, SENT_W, SENT_H = 72, H - 200, 400, 14


def draw_page(c: canvas.Canvas, page_no: int, total: int, sentence: str | None):
    c.setFont("Helvetica", 10)
    c.drawString(72, H - 50, f"FICTIONAL CONTRACT (MOCK) — page {page_no} / {total}")
    c.drawString(72, H - 66, "Generated for order S5-DOC-021 acceptance testing. No real parties.")
    c.line(72, H - 80, W - 72, H - 80)
    # body filler so pages are not blank
    c.setFont("Helvetica", 11)
    for i in range(18):
        c.drawString(72, H - 110 - i * 18, f"Clause {page_no}-{i + 1}: filler clause text (fictional).")
    if sentence:
        c.setFont("Helvetica-Bold", 12)
        c.drawString(SENT_X, SENT_Y, sentence)


def build(path: Path, total_pages: int, sentences: dict[int, str]):
    c = canvas.Canvas(str(path), pagesize=A4)
    for p in range(1, total_pages + 1):
        draw_page(c, p, total_pages, sentences.get(p))
        c.showPage()
    c.save()


def bbox_for(page: int) -> dict:
    # y in top-left origin: pdf.js viewport has top-left origin; reportlab
    # draws with bottom-left origin, so convert: y_top = H - y - h
    y_top = round(H - SENT_Y - SENT_H, 1)
    return {"page": page, "x": round(SENT_X - 2, 1), "y": y_top,
            "w": round(SENT_W + 4, 1), "h": round(SENT_H + 4, 1)}


# ---- 12-page mock contract ----
# (group, name, value, page, sentence) — order groups verbatim:
# 主体信息 / 期限 / 金额 / 付款节点 / 权益 / 条款摘要
FIELDS = [
    ("主体信息", "甲方名称", "示例科技有限公司（虚构）", 1,
     "Party A (fictional): Example Technology Co., Ltd."),
    ("主体信息", "乙方名称", "示例服务有限公司（虚构）", 2,
     "Party B (fictional): Example Service Co., Ltd."),
    ("主体信息", "统一社会信用代码", "91330100MA2XXXXX0X（虚构）", 3,
     "USCC (fictional): 91330100MA2XXXXX0X"),
    ("期限", "服务起始日", "2026-01-01", 4,
     "Service start date: 2026-01-01"),
    ("期限", "服务结束日", "2026-12-31", 5,
     "Service end date: 2026-12-31"),
    ("金额", "含税金额", "¥120,000.00", 6,
     "Total amount incl. tax: CNY 120000.00 (12000000 fen)"),
    ("金额", "不含税金额", "¥113,207.55", 7,
     "Amount excl. tax: CNY 113207.55"),
    ("付款节点", "首期付款比例", "30%", 8,
     "First payment milestone: 30% within 10 working days."),
    ("付款节点", "尾期付款比例", "40%", 9,
     "Final payment milestone: 40% after acceptance."),
    ("权益", "会议室使用时长", "每月 8 小时", 10,
     "Benefit: 8 hours meeting-room usage per month."),
    ("权益", "专属客服", "1 名（虚构）", 11,
     "Benefit: one dedicated account manager (fictional)."),
    ("条款摘要", "违约责任摘要", "任一方违约需承担相应赔偿责任（虚构）", 12,
     "Summary: breach liability per clause 12 (fictional)."),
]

sentences = {}
fields_json = []
for group, name, value, page, sentence in FIELDS:
    sentences[page] = sentence
    fields_json.append({
        "id": f"f-{page:02d}",
        "org_id": "org-demo-0001",
        "site_id": "site-demo-0001",
        "name": name,
        "group": group,
        "value": value,
        "location": {"source_page": page, "source_bboxes": [bbox_for(page)]},
    })

# One field with TWO bboxes on the same page (跨行字段，验收第 2 条):
# 条款摘要摘要行 spans two lines on page 12 -> add a second bbox below.
f12 = fields_json[-1]
b1 = bbox_for(12)
b2 = dict(b1)
b2["y"] = round(b1["y"] + SENT_H + 6, 1)
b2["h"] = SENT_H + 4
f12["location"]["source_bboxes"] = [b1, b2]

build(MOCK / "contract_12p.pdf", 12, sentences)

# ---- 30-page performance file (same layout, no fields needed) ----
build(MOCK / "contract_30p.pdf", 30, {})

data = {
    "document_id": "doc-demo-0001",
    "org_id": "org-demo-0001",
    "site_id": "site-demo-0001",
    "page_count": 12,
    "pdf_url": "/mock/contract_12p.pdf",
    "fields": fields_json,
}
(MOCK / "doc_review_data.json").write_text(
    json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
print("mock PDFs + doc_review_data.json written")
