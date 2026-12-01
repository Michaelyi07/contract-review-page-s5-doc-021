/** Main review page component (S5-DOC-021).
 *  双栏: 左栏 PDF.js 原件预览（缩放/翻页/缩略图），右栏字段表（6 分组），
 *  联动: 点击字段 → 跳页 + 高亮全部 source_bboxes；框选文字 → 「设为某字段的
 *  原文出处」菜单 → PATCH location。快捷键 J/K 上下切换字段。
 *  标红与确认交互不在本单范围（DOC-022）。 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ContractField, DocReviewData, FieldLocation, SourceBbox } from './types';
import { docReviewData, updateFieldLocation } from './mockApi';
import { loadPdf, renderPage, selectionToBboxes, type LoadedPdf } from './pdfLayer';

export const GROUP_ORDER = ['主体信息', '期限', '金额', '付款节点', '权益', '条款摘要'] as const;

const MIN_SCALE = 0.5;
const MAX_SCALE = 2.0;
const SCALE_STEP = 0.25;

export interface ReviewPageProps {
  data?: DocReviewData;
  onPatch?: (fieldId: string, location: FieldLocation) => Promise<unknown>;
}

export default function ReviewPage({ data, onPatch }: ReviewPageProps) {
  const [review, setReview] = useState<DocReviewData | null>(data ?? null);
  const [pdf, setPdf] = useState<LoadedPdf | null>(null);
  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [activeFieldId, setActiveFieldId] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<{ page: number; boxes: SourceBbox[] } | null>(null);
  const [pageJump, setPageJump] = useState('1');
  const [selMenu, setSelMenu] = useState<{ x: number; y: number; boxes: SourceBbox[] } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageScrollRef = useRef<HTMLDivElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const renderStateRef = useRef({ page: 1, scale: 1.0 });

  const fields = review?.fields ?? [];
  const activeIndex = fields.findIndex((f) => f.id === activeFieldId);

  // ---- data load ----
  useEffect(() => {
    if (data) return;
    let alive = true;
    docReviewData().then((d) => {
      if (alive) setReview(d);
    });
    return () => {
      alive = false;
    };
  }, [data]);

  // ---- pdf load ----
  useEffect(() => {
    if (!review) return;
    let alive = true;
    loadPdf(review.pdf_url).then((p) => {
      if (alive) setPdf(p);
    });
    return () => {
      alive = false;
    };
  }, [review]);

  // keep page-jump input in sync when page changes via thumbs/arrows/highlights
  useEffect(() => {
    setPageJump(String(page));
  }, [page]);

  // ---- render current page (perf: single render per page/scale change) ----
  useEffect(() => {
    if (!pdf || !canvasRef.current) return;
    renderStateRef.current = { page, scale };
    renderPage(pdf.doc, page, canvasRef.current, scale, textLayerRef.current ?? undefined).catch(() => undefined);
  }, [pdf, page, scale]);

  // ---- highlight scroll: scroll container so the first box is visible ----
  useEffect(() => {
    if (!highlight || !pageScrollRef.current) return;
    const el = pageScrollRef.current;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const first = highlight.boxes[0];
    if (!first) return;
    // box position in current render coordinates:
    const top = first.y * scale;
    el.scrollTop = Math.max(0, top - el.clientHeight / 4);
  }, [highlight, scale]);

  // ---- selection handling (框选文字 → 菜单) ----
  const handleMouseUp = useCallback(() => {
    const sel = window.getSelection();
    const layer = textLayerRef.current;
    if (!sel || !layer || sel.isCollapsed || sel.rangeCount === 0) return;
    if (!layer.contains(sel.anchorNode) || !layer.contains(sel.focusNode)) return;
    const boxes = selectionToBboxes(sel, layer, scale, page);
    if (!boxes.length) return;
    const rect = layer.getBoundingClientRect();
    setSelMenu({ x: rect.width / 2 - 90, y: 24, boxes });
  }, [page, scale]);

  const clearSelection = () => {
    window.getSelection()?.removeAllRanges();
    setSelMenu(null);
  };

  // ---- field interactions ----
  const focusField = useCallback(
    (f: ContractField) => {
      setActiveFieldId(f.id);
      if (!f.location) {
        setHighlight(null);
        return;
      }
      setPageJump(String(f.location.source_page)); // page-sync effect keeps it consistent
      setPage(f.location.source_page);
      setHighlight({ page: f.location.source_page, boxes: f.location.source_bboxes });
    },
    [],
  );

  const stepField = useCallback(
    (delta: 1 | -1) => {
      if (!fields.length) return;
      const next = (activeIndex + delta + fields.length) % fields.length;
      focusField(fields[next]);
    },
    [fields, activeIndex, focusField],
  );

  // ---- keyboard shortcuts J / K ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        stepField(1);
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        stepField(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepField]);

  const grouped = useMemo(() => {
    const map = new Map<string, ContractField[]>();
    for (const g of GROUP_ORDER) map.set(g, []);
    for (const f of fields) map.get(f.group)?.push(f);
    return map;
  }, [fields]);

  const applyLocation = useCallback(
    async (fieldId: string) => {
      if (!selMenu || !review) return;
      const location: FieldLocation = {
        source_page: page,
        source_bboxes: selMenu.boxes,
      };
      if (onPatch) {
        await onPatch(fieldId, location).catch(() => undefined);
      } else {
        await updateFieldLocation(review.document_id, fieldId, location).catch(() => undefined);
      }
      // optimistic update of local state
      setReview((prev) =>
        prev
          ? {
              ...prev,
              fields: prev.fields.map((f) =>
                f.id === fieldId ? { ...f, location } : f,
              ),
            }
          : prev,
      );
      setHighlight({ page, boxes: selMenu.boxes });
      setActiveFieldId(fieldId);
      clearSelection();
    },
    [selMenu, review, page, onPatch],
  );

  if (!review) return <div data-testid="review-loading">加载中…</div>;

  return (
    <div className="review-page" data-testid="review-page">
      {/* ============ 左栏：原件预览 ============ */}
      <div className="left-pane" data-testid="left-pane">
        <div className="toolbar">
          <button
            data-testid="zoom-out"
            onClick={() => setScale((s) => Math.max(MIN_SCALE, +(s - SCALE_STEP).toFixed(2)))}
            disabled={scale <= MIN_SCALE}
          >
            −
          </button>
          <span data-testid="zoom-label">{Math.round(scale * 100)}%</span>
          <button
            data-testid="zoom-in"
            onClick={() => setScale((s) => Math.min(MAX_SCALE, +(s + SCALE_STEP).toFixed(2)))}
            disabled={scale >= MAX_SCALE}
          >
            +
          </button>
          <button data-testid="prev-page" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
            上一页
          </button>
          <input
            data-testid="page-jump"
            value={pageJump}
            onChange={(e) => setPageJump(e.target.value.replace(/[^0-9]/g, ''))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const n = Math.min(Math.max(1, parseInt(pageJump || '1', 10)), pdf?.pageCount ?? 1);
                setPage(n);
              }
            }}
            style={{ width: 48 }}
            aria-label="页码跳转"
          />
          <span>/ {pdf?.pageCount ?? review.page_count}</span>
          <button
            data-testid="next-page"
            onClick={() => setPage((p) => Math.min(pdf?.pageCount ?? 1, p + 1))}
            disabled={page >= (pdf?.pageCount ?? 1)}
          >
            下一页
          </button>
        </div>
        <div className="body-row">
          <div className="thumbs" data-testid="thumbnails">
            {Array.from({ length: pdf?.pageCount ?? review.page_count }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                className={`thumb ${n === page ? 'thumb-active' : ''}`}
                data-testid={`thumb-${n}`}
                onClick={() => setPage(n)}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="page-scroll" data-testid="page-scroll" ref={pageScrollRef}>
            <div className="page-stack" style={{ position: 'relative' }}>
              <canvas data-testid="pdf-canvas" ref={canvasRef} />
              {/* highlight boxes overlay */}
              {highlight && highlight.page === page && (
                <div className="highlight-layer" data-testid="highlight-layer">
                  {highlight.boxes.map((b, i) => (
                    <div
                      key={i}
                      className="hl-box"
                      data-testid={`hl-box-${i}`}
                      style={{
                        left: b.x * scale,
                        top: b.y * scale,
                        width: b.w * scale,
                        height: b.h * scale,
                      }}
                    />
                  ))}
                </div>
              )}
              {/* pdf.js text layer: real selectable text aligned with canvas */}
              <div
                className="text-layer"
                data-testid="text-layer"
                ref={textLayerRef}
                onMouseUp={handleMouseUp}
              />
              {selMenu && (
                <div className="sel-menu" data-testid="sel-menu" style={{ left: selMenu.x, top: selMenu.y }}>
                  <div className="sel-menu-title">设为某字段的原文出处</div>
                  {fields.map((f) => (
                    <button
                      key={f.id}
                      data-testid={`sel-target-${f.id}`}
                      onClick={() => applyLocation(f.id)}
                    >
                      {f.group} · {f.name}
                    </button>
                  ))}
                  <button data-testid="sel-cancel" onClick={clearSelection}>
                    取消
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ============ 右栏：字段表 ============ */}
      <div className="right-pane" data-testid="right-pane">
        {GROUP_ORDER.map((g) => (
          <section key={g} data-testid={`group-${g}`}>
            <h3>{g}</h3>
            <table className="field-table">
              <tbody>
                {(grouped.get(g) ?? []).map((f) => (
                  <tr
                    key={f.id}
                    className={`field-row ${f.id === activeFieldId ? 'field-active' : ''} ${
                      f.location ? '' : 'field-noloc'
                    }`}
                    data-testid={`field-${f.id}`}
                    onClick={() => focusField(f)}
                  >
                    <td className="fname">{f.name}</td>
                    <td className="fvalue">{f.value}</td>
                    <td className="fpage">
                      {f.location ? `P${f.location.source_page}` : '未定位'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </div>
  );
}
