/** selectionToBboxes 真实换算单测（上轮审查 M6：原来的 bbox 断言是 mock 常量自证，
 *  即测试只证明了「mock 返回什么就用什么」，没验证换算逻辑本身）。
 *  这里直接调用真实实现，用构造的 DOM rect + 不同 renderScale 验证：
 *  屏幕坐标 → PDF 单位（scale=1 坐标系）的位移与缩放、合并相邻碎片、异常输入。
 *  不 mock pdfLayer，因此断言的是真实算法。 */
import { describe, expect, it } from 'vitest';
import { selectionToBboxes } from '../src/pdfLayer';

/** jsdom 不做布局，range.getClientRects() 恒为空，故就地替换该方法以注入可控 rect。 */
function withRects(rects: DOMRect[], fn: () => void) {
  const proto = Range.prototype as unknown as { getClientRects: () => DOMRect[] };
  const original = proto.getClientRects;
  proto.getClientRects = () => rects;
  try {
    fn();
  } finally {
    proto.getClientRects = original;
  }
}

function rect(left: number, top: number, w: number, h: number): DOMRect {
  return { left, top, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

/** 构造一个容器（其 client rect 原点为 originLeft/originTop）与一段选中范围。 */
function makeSelection(rects: DOMRect[], originLeft = 100, originTop = 50) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  container.getBoundingClientRect = () =>
    ({ left: originLeft, top: originTop, width: 600, height: 800, right: originLeft + 600, bottom: originTop + 800, x: originLeft, y: originTop, toJSON: () => ({}) } as DOMRect);
  const textNode = document.createTextNode('服务期限自 2026 年 1 月 1 日起');
  container.appendChild(textNode);
  const range = document.createRange();
  range.selectNodeContents(textNode);
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
  return { sel, container, cleanup: () => { sel.removeAllRanges(); container.remove(); } };
}

describe('selectionToBboxes — 屏幕坐标到 PDF 单位的真实换算', () => {
  it('divides by renderScale and subtracts the container origin (scale 1)', () => {
    const r = rect(140, 90, 200, 16); // 相对容器原点偏移 (40, 40)
    const { sel, container, cleanup } = makeSelection([r]);
    try {
      withRects([r], () => {
        const boxes = selectionToBboxes(sel, container, 1, 3);
        expect(boxes).toHaveLength(1);
        expect(boxes[0]).toMatchObject({ page: 3, x: 40, y: 40, w: 200, h: 16 });
      });
    } finally {
      cleanup();
    }
  });

  it('halves the coordinates at renderScale 2 (screen px are 2x PDF units)', () => {
    const r = rect(140, 90, 200, 16); // 偏移 (40, 40) → scale 2 下应为 (20, 20)，宽高减半
    const { sel, container, cleanup } = makeSelection([r]);
    try {
      withRects([r], () => {
        const boxes = selectionToBboxes(sel, container, 2, 5);
        expect(boxes[0]).toMatchObject({ page: 5, x: 20, y: 20, w: 100, h: 8 });
      });
    } finally {
      cleanup();
    }
  });

  it('at renderScale 0.5 doubles the coordinates (zoom-out must inflate)', () => {
    const r = rect(140, 90, 100, 10);
    const { sel, container, cleanup } = makeSelection([r]);
    try {
      withRects([r], () => {
        const boxes = selectionToBboxes(sel, container, 0.5, 1);
        expect(boxes[0]).toMatchObject({ x: 80, y: 80, w: 200, h: 20 });
      });
    } finally {
      cleanup();
    }
  });

  it('merges fragments on the same line into one bbox spanning their union', () => {
    // 同一行两段（y 相同）：应合成 x=40..340 的一个框
    const a = rect(140, 90, 100, 16);
    const b = rect(260, 90, 80, 16);
    const { sel, container, cleanup } = makeSelection([a, b]);
    try {
      withRects([a, b], () => {
        const boxes = selectionToBboxes(sel, container, 1, 2);
        expect(boxes).toHaveLength(1);
        expect(boxes[0].x).toBeCloseTo(40);
        expect(boxes[0].x + boxes[0].w).toBeCloseTo(240); // 340-100
        expect(boxes[0].y).toBeCloseTo(40);
      });
    } finally {
      cleanup();
    }
  });

  it('keeps separate lines as separate bboxes (multi-line selection)', () => {
    const a = rect(140, 90, 200, 16);
    const b = rect(140, 130, 160, 16); // 下一行，y 差 40 > 0.6*h
    const { sel, container, cleanup } = makeSelection([a, b]);
    try {
      withRects([a, b], () => {
        const boxes = selectionToBboxes(sel, container, 1, 4);
        expect(boxes).toHaveLength(2);
        expect(boxes[0].y).toBeLessThan(boxes[1].y);
      });
    } finally {
      cleanup();
    }
  });

  it('drops degenerate zero-size rects', () => {
    const bad = rect(140, 90, 0, 0);
    const good = rect(140, 200, 100, 16);
    const { sel, container, cleanup } = makeSelection([bad, good]);
    try {
      withRects([bad, good], () => {
        const boxes = selectionToBboxes(sel, container, 1, 1);
        expect(boxes).toHaveLength(1);
        expect(boxes[0].w).toBe(100);
      });
    } finally {
      cleanup();
    }
  });

  it('returns [] for a collapsed selection', () => {
    const { sel, container, cleanup } = makeSelection([rect(140, 90, 100, 16)]);
    try {
      sel.collapseToStart();
      expect(selectionToBboxes(sel, container, 1, 1)).toEqual([]);
    } finally {
      cleanup();
    }
  });
});
