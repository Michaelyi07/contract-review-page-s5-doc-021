/** PDF layer: pdf.js rendering + selection → bboxes. Isolated so tests can
 *  mock it via vi.mock. pdf.js viewport origin = top-left, matching our bbox
 *  contract (source_bboxes y measured from page top at scale 1). */
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { SourceBbox } from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export interface LoadedPdf {
  doc: pdfjsLib.PDFDocumentProxy;
  pageCount: number;
}

export async function loadPdf(url: string): Promise<LoadedPdf> {
  const task = pdfjsLib.getDocument({ url, isEvalSupported: false });
  const doc = await task.promise;
  return { doc, pageCount: doc.numPages };
}

/** Current pdf.js render task, so a newer page/scale render can cancel the
 *  previous in-flight one (prevents stale-page overwrite on fast paging). */
let currentRenderTask: { cancel: () => void } | null = null;

export async function renderPage(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNum: number,
  canvas: HTMLCanvasElement,
  scale: number,
  textLayerDiv?: HTMLDivElement,
): Promise<void> {
  currentRenderTask?.cancel();
  currentRenderTask = null;
  const page = await doc.getPage(pageNum);
  const viewport = page.getViewport({ scale });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');
  const task = page.render({ canvasContext: ctx, viewport });
  currentRenderTask = task;
  try {
    await task.promise;
  } catch (e) {
    if (e instanceof pdfjsLib.RenderingCancelledException || String(e).includes('cancel')) {
      return; // superseded by a newer render
    }
    throw e;
  } finally {
    if (currentRenderTask === task) currentRenderTask = null;
  }
  if (textLayerDiv) {
    // Official pdf.js text layer (v4 API): real selectable text aligned with canvas.
    textLayerDiv.innerHTML = '';
    const textContent = await page.getTextContent();
    const { TextLayer } = await import('pdfjs-dist');
    const textLayer = new TextLayer({
      textContentSource: textContent,
      container: textLayerDiv,
      viewport,
    });
    await textLayer.render();
  }
}

/** Render one page into a thumbnail canvas (缩略图导航用).
 *  Kept separate from renderPage so thumbnailing cannot cancel or corrupt the
 *  main-page render task, and so it can run at a much smaller scale. */
export async function renderThumbnail(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNum: number,
  canvas: HTMLCanvasElement,
  scale: number,
): Promise<void> {
  const page = await doc.getPage(pageNum);
  const viewport = page.getViewport({ scale });
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');
  await page.render({ canvasContext: ctx, viewport }).promise;
}

/** pdf.js text-layer selection → our SourceBbox[] (viewport units, scale 1).
 *  Walks the selection's client rects; each rect is converted from screen px
 *  to PDF units via the current render scale. Origin = top-left of the text
 *  layer (pdf.js viewport convention), matching the source_bboxes contract. */
export function selectionToBboxes(
  selection: Selection,
  container: HTMLElement,
  renderScale: number,
  currentPage: number,
): SourceBbox[] {
  if (selection.isCollapsed || selection.rangeCount === 0) return [];
  const boxes: SourceBbox[] = [];
  const range = selection.getRangeAt(0);
  const rects = Array.from(range.getClientRects());
  const containerRect = container.getBoundingClientRect();
  for (const r of rects) {
    if (r.width < 1 || r.height < 1) continue;
    boxes.push({
      page: currentPage,
      x: (r.left - containerRect.left) / renderScale,
      y: (r.top - containerRect.top) / renderScale,
      w: r.width / renderScale,
      h: r.height / renderScale,
    });
  }
  return mergeAdjacent(boxes);
}

/** Merge same-line rects (fragments) into one bbox per text line. */
function mergeAdjacent(boxes: SourceBbox[]): SourceBbox[] {
  const sorted = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: SourceBbox[] = [];
  for (const b of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.y - b.y) < last.h * 0.6) {
      const x2 = Math.max(last.x + last.w, b.x + b.w);
      last.x = Math.min(last.x, b.x);
      last.w = x2 - last.x;
      last.h = Math.max(last.h, b.h);
    } else {
      out.push({ ...b });
    }
  }
  return out;
}
