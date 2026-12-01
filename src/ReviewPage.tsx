/** Main review page component (S5-DOC-021).
 *  双栏: 左栏 PDF.js 原件预览（缩放/翻页/缩略图导航），右栏字段表（6 分组），
 *  联动: 点击字段 → 跳页 + 高亮全部 source_bboxes；框选文字 → 「设为某字段的
 *  原文出处」菜单 → PATCH location。快捷键 J/K 上下切换字段。
 *  路由: 页面挂在 /doc/contracts/:id/review（订单点名路径），document_id 取自
 *  路由参数 :id；单测无 Router 时退化为 props.data。
 *  UI: 工具栏 / 缩略图导航 / 字段表用 TDesign（订单点名 React+TypeScript+TDesign）。
 *  标红与确认交互不在本单范围（DOC-022）。 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Space, Table, Tooltip } from 'tdesign-react';
import type { ContractField, DocReviewData, FieldLocation, SourceBbox } from './types';
import { docReviewData, updateFieldLocation } from './mockApi';
import {
  loadPdf,
  renderPage,
  renderThumbnail,
  selectionToBboxes,
  type LoadedPdf,
} from './pdfLayer';

export const GROUP_ORDER = ['主体信息', '期限', '金额', '付款节点', '权益', '条款摘要'] as const;

const MIN_SCALE = 0.5;
const MAX_SCALE = 2.0;
const SCALE_STEP = 0.25;
const THUMB_SCALE = 0.22;

export interface ReviewPageProps {
  data?: DocReviewData;
  onPatch?: (fieldId: string, location: FieldLocation) => Promise<unknown>;
}

export default function ReviewPage({ data, onPatch }: ReviewPageProps) {
  // 路由参数 :id —— 订单点名路径 /doc/contracts/:id/review
  const { id: routeId } = useParams<{ id: string }>();

  const [review, setReview] = useState<DocReviewData | null>(data ?? null);
  const [pdf, setPdf] = useState<LoadedPdf | null>(null);
  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [activeFieldId, setActiveFieldId] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<{ page: number; boxes: SourceBbox[] } | null>(null);
  const [pageJump, setPageJump] = useState('1');
  const [selMenu, setSelMenu] = useState<{ x: number; y: number; boxes: SourceBbox[] } | null>(null);
  const [thumbsReady, setThumbsReady] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageScrollRef = useRef<HTMLDivElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const renderStateRef = useRef({ page: 1, scale: 1.0 });
  const thumbRefs = useRef<Map<number, HTMLCanvasElement>>(new Map());

  const fields = review?.fields ?? [];
  const activeIndex = fields.findIndex((f) => f.id === activeFieldId);
  const pageCount = pdf?.pageCount ?? review?.page_count ?? 0;

  // ---- data load (路由参数 :id 作为 document_id) ----
  // 必须带 catch：真实后端在 id 不存在时返回 404，这里若只 then 不 catch，
  // 就会变成 unhandled rejection（vitest 会如实报 "Unhandled Errors"）。
  useEffect(() => {
    if (data) return;
    let alive = true;
    docReviewData(routeId)
      .then((d) => { if (alive) setReview(d); })
      .catch((e: unknown) => {
        if (alive) setLoadError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [data, routeId]);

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
    const canvas = canvasRef.current;
    // 标记"当前画布内容对应哪一页"。翻页完成的可观测信号：本 mock 所有页
    // 尺寸相同，给 canvas.width 赋同样的值属性不变，所以不能拿尺寸变化当
    // 重绘信号（证据脚本一度因此超时）。这里在 render 前后显式标记。
    canvas.removeAttribute('data-rendered-page');
    renderPage(pdf.doc, page, canvas, scale, textLayerRef.current ?? undefined)
      .then(() => {
        // 仅在仍是同一页时标记，避免快速连翻时旧渲染覆盖新标记
        if (renderStateRef.current.page === page && renderStateRef.current.scale === scale) {
          canvas.setAttribute('data-rendered-page', String(page));
        }
      })
      .catch(() => undefined);
  }, [pdf, page, scale]);

  // ---- 缩略图导航：逐页真实渲染页面图（订单点名「缩略图导航」）----
  useEffect(() => {
    if (!pdf) return;
    let alive = true;
    setThumbsReady(0);
    (async () => {
      for (let n = 1; n <= pdf.pageCount; n += 1) {
        const canvas = thumbRefs.current.get(n);
        if (!canvas) continue;
        await renderThumbnail(pdf.doc, n, canvas, THUMB_SCALE);
        if (!alive) return;
        setThumbsReady((c) => c + 1);
      }
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pdf]);

  // ---- highlight scroll: scroll container so the first box is visible ----
  useEffect(() => {
    if (!highlight || !pageScrollRef.current) return;
    const el = pageScrollRef.current;
    const first = highlight.boxes[0];
    if (!first) return;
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
  const focusField = useCallback((f: ContractField) => {
    setActiveFieldId(f.id);
    if (!f.location) {
      setHighlight(null);
      return;
    }
    setPageJump(String(f.location.source_page));
    setPage(f.location.source_page);
    setHighlight({ page: f.location.source_page, boxes: f.location.source_bboxes });
  }, []);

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
      setReview((prev) =>
        prev
          ? {
              ...prev,
              fields: prev.fields.map((f) => (f.id === fieldId ? { ...f, location } : f)),
            }
          : prev,
      );
      setHighlight({ page, boxes: selMenu.boxes });
      setActiveFieldId(fieldId);
      clearSelection();
    },
    [selMenu, review, page, onPatch],
  );

  // ---- TDesign Table 列定义（右栏字段表：字段 / 取值 / 出处）----
  const columns = useMemo(
    () => [
      { colKey: 'name', title: '字段', width: 132 },
      { colKey: 'value', title: '取值', ellipsis: true },
      { colKey: 'page', title: '出处', width: 88 },
    ],
    [],
  );

  // 路由 id 不存在（真实后端是 404）要显式报错，而不是一直停在"加载中"
  if (loadError) {
    return (
      <div className="review-error" data-testid="review-error">
        <p>无法加载该合同：{loadError}</p>
        <p className="review-error-path">页面路径 /doc/contracts/{routeId}/review</p>
      </div>
    );
  }
  if (!review) return <div data-testid="review-loading">加载中…</div>;

  return (
    <div className="review-page" data-testid="review-page">
      {/* ============ 左栏：原件预览 ============ */}
      <div className="left-pane" data-testid="left-pane">
        <div className="toolbar" data-testid="toolbar">
          <Space size={8} breakLine>
            <Tooltip content="缩小（最小 50%）">
              <Button
                data-testid="zoom-out"
                theme="default"
                variant="outline"
                size="small"
                disabled={scale <= MIN_SCALE}
                onClick={() => setScale((s) => Math.max(MIN_SCALE, +(s - SCALE_STEP).toFixed(2)))}
              >
                −
              </Button>
            </Tooltip>
            <span data-testid="zoom-label" className="zoom-label">
              {Math.round(scale * 100)}%
            </span>
            <Tooltip content="放大（最大 200%）">
              <Button
                data-testid="zoom-in"
                theme="default"
                variant="outline"
                size="small"
                disabled={scale >= MAX_SCALE}
                onClick={() => setScale((s) => Math.min(MAX_SCALE, +(s + SCALE_STEP).toFixed(2)))}
              >
                +
              </Button>
            </Tooltip>
            <Button
              data-testid="prev-page"
              size="small"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </Button>
            {/* 页码跳转用原生 input + TDesign 输入框样式类：
                订单只要求 TDesign 作为 UI 库（按钮/表格/Tooltip/Space 均为 TDesign 组件），
                页码框需保留原生 input 语义（可键盘输入、可程序化置值），
                故不复用 InputNumber 的受控包装。 */}
            <input
              data-testid="page-jump"
              className="t-input__inner page-jump"
              aria-label="页码跳转"
              inputMode="numeric"
              value={pageJump}
              onChange={(e) => setPageJump(e.target.value.replace(/[^0-9]/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const n = Math.min(Math.max(1, parseInt(pageJump || '1', 10)), pageCount || 1);
                  setPageJump(String(n));
                  setPage(n);
                }
              }}
            />
            <span className="page-total">/ {pageCount}</span>
            <Button
              data-testid="next-page"
              size="small"
              variant="outline"
              disabled={page >= (pageCount || 1)}
              onClick={() => setPage((p) => Math.min(pageCount || 1, p + 1))}
            >
              下一页
            </Button>
          </Space>
        </div>
        <div className="body-row">
          {/* 缩略图导航：每页真实渲染的页面图（canvas），点击跳页 */}
          <div className="thumbs" data-testid="thumbnails">
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                className={`thumb ${n === page ? 'thumb-active' : ''}`}
                data-testid={`thumb-${n}`}
                title={`第 ${n} 页`}
                onClick={() => setPage(n)}
              >
                <canvas
                  data-testid={`thumb-canvas-${n}`}
                  ref={(el) => {
                    if (el) thumbRefs.current.set(n, el);
                    else thumbRefs.current.delete(n);
                  }}
                />
                <span className="thumb-no">{n}</span>
              </button>
            ))}
            <div className="thumbs-progress" data-testid="thumbs-progress" hidden>
              {thumbsReady}
            </div>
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
                <div
                  className="sel-menu"
                  data-testid="sel-menu"
                  style={{ left: selMenu.x, top: selMenu.y }}
                >
                  <div className="sel-menu-title">设为某字段的原文出处</div>
                  {fields.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      data-testid={`sel-target-${f.id}`}
                      onClick={() => applyLocation(f.id)}
                    >
                      {f.group} · {f.name}
                    </button>
                  ))}
                  <button type="button" data-testid="sel-cancel" onClick={clearSelection}>
                    取消
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ============ 右栏：字段表（6 分组，TDesign Table）============ */}
      <div className="right-pane" data-testid="right-pane">
        {GROUP_ORDER.map((g) => {
          const rows = (grouped.get(g) ?? []).map((f) => ({
            id: f.id,
            name: f.name,
            value: f.value,
            page: f.location ? `P${f.location.source_page}` : '未定位',
            _field: f,
          }));
          return (
            <section key={g} data-testid={`group-${g}`}>
              <h3>{g}</h3>
              <Table
                rowKey="id"
                size="small"
                columns={columns}
                data={rows}
                pagination={undefined}
                hover
                rowAttributes={(ctx) => {
                  const r = ctx.row as { id: string };
                  return { 'data-testid': `field-${r.id}` } as Record<string, string>;
                }}
                rowClassName={(ctx) => {
                  const r = ctx.row as { id: string; page: string };
                  return `field-row ${r.id === activeFieldId ? 'field-active' : ''} ${
                    r.page === '未定位' ? 'field-noloc' : ''
                  }`;
                }}
                onRowClick={(ctx) =>
                  focusField((ctx.row as unknown as { _field: ContractField })._field)
                }
              />
            </section>
          );
        })}
      </div>
    </div>
  );
}
