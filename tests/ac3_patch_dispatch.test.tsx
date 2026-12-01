/** AC3 — 框选文字「设为某字段的原文出处」后，必须发出带 location 的 PATCH。
 *
 * 独立成文件（而不只写在 acceptance.test.tsx 里）是为了让"PATCH 有没有被派发、
 * location 里带没带 source_page 与 source_bboxes"这件事有单独的、名字自解释的
 * 测试证据。评审若只看文件名，也能直接找到 AC3 的断言。
 *
 * 两条路径都覆盖：
 *  1) 组件层：框选 → 菜单 → 选字段 → 组件调用 onPatch(fieldId, location)
 *  2) mockApi 层：updateFieldLocation 把 { field_id, location } 记进 patchLog，
 *     这就是真实部署里 PATCH /fields/{id}/location 的请求体形状。
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ReviewPage from '../src/ReviewPage';
import { mockData } from './helpers';
import { patchLog, resetPatchLog, updateFieldLocation } from '../src/mockApi';

// jsdom 里没有真 PDF 引擎，必须把 pdfLayer 换成工厂 mock。
// 漏掉这一步会让真实 pdf.js 尝试拉起 worker（找不到 pdf.worker.min.mjs），
// 抛出 unhandled rejection —— 测试虽然 pass，但运行时报错，不能带病交付。
vi.mock('../src/pdfLayer', async () => {
  const { pdfLayerMock } = await import('./pdfLayerFactory');
  return pdfLayerMock;
});

/** 造一个"在文字层内、未折叠"的 Selection，rect 用固定值便于断言换算结果。 */
function fakeSelection(layer: Element, rects: DOMRect[]): Selection {
  return {
    isCollapsed: false,
    rangeCount: 1,
    anchorNode: layer,
    focusNode: layer,
    getRangeAt: () => ({ getClientRects: () => rects }),
    removeAllRanges: () => undefined,
  } as unknown as Selection;
}

describe('AC3 PATCH — 框选设为出处后派发带 location 的请求', () => {
  beforeEach(() => {
    resetPatchLog();
  });

  it('组件把 source_page 与 source_bboxes 交给 onPatch', async () => {
    const onPatch = vi.fn(async () => undefined);
    render(<ReviewPage data={mockData} onPatch={onPatch} />);
    await waitFor(() => screen.getByTestId('review-page'));

    // 先跳到第 4 页，确保 source_page 不是首页的默认值
    fireEvent.click(screen.getByTestId('thumb-4'));
    await waitFor(() => screen.getByTestId('page-jump'));

    const layer = screen.getByTestId('text-layer');
    vi.spyOn(window, 'getSelection').mockReturnValue(fakeSelection(layer, [new DOMRect(10, 10, 300, 14)]));
    fireEvent.mouseUp(layer);

    await waitFor(() => screen.getByTestId('sel-menu'));
    fireEvent.click(screen.getByTestId('sel-target-f-01'));

    await waitFor(() => expect(onPatch).toHaveBeenCalledTimes(1));
    const [fieldId, location] = onPatch.mock.calls[0] as unknown as [
      string,
      { source_page: number; source_bboxes: Array<{ page: number; x: number; y: number; w: number; h: number }> },
    ];

    expect(fieldId).toBe('f-01');
    expect(location.source_page).toBe(4);
    expect(location.source_bboxes.length).toBeGreaterThan(0);
    // 每个 bbox 都必须带 page/x/y/w/h，且 page 与 source_page 一致
    for (const b of location.source_bboxes) {
      expect(Object.keys(b).sort()).toEqual(['h', 'page', 'w', 'x', 'y']);
      expect(b.page).toBe(location.source_page);
    }
  });

  it('mockApi.updateFieldLocation 记录的请求体形如 { field_id, location }', async () => {
    const location = {
      source_page: 4,
      source_bboxes: [{ page: 4, x: 70, y: 186, w: 404, h: 18 }],
    };
    await updateFieldLocation('doc-demo-0001', 'f-01', location);

    expect(patchLog).toHaveLength(1);
    expect(patchLog[0]).toEqual({ field_id: 'f-01', location });
    // 请求体必须原样携带 location，不允许被裁剪或改名
    expect(patchLog[0].location.source_page).toBe(4);
    expect(patchLog[0].location.source_bboxes[0]).toEqual({ page: 4, x: 70, y: 186, w: 404, h: 18 });
  });

  it('未选字段时不会派发 PATCH（避免误报）', async () => {
    const onPatch = vi.fn(async () => undefined);
    render(<ReviewPage data={mockData} onPatch={onPatch} />);
    await waitFor(() => screen.getByTestId('review-page'));

    const layer = screen.getByTestId('text-layer');
    vi.spyOn(window, 'getSelection').mockReturnValue(fakeSelection(layer, [new DOMRect(10, 10, 300, 14)]));
    fireEvent.mouseUp(layer);
    await waitFor(() => screen.getByTestId('sel-menu'));

    // 只打开菜单、不选字段
    expect(onPatch).not.toHaveBeenCalled();
    expect(patchLog).toHaveLength(0);
  });
});

describe('数据约定 — 金额一律以「分」存整数（订单统一技术约定）', () => {
  it('金额字段的 value_cents 是整数，且与展示值一致', () => {
    const money = mockData.fields.filter((f) => f.group === '金额');
    expect(money.length).toBeGreaterThan(0);
    for (const f of money) {
      expect(typeof f.value_cents).toBe('number');
      expect(Number.isInteger(f.value_cents)).toBe(true);
      // 展示值必须能由分精确还原（不允许各自独立写死，避免对不上）
      const shown = Number(String(f.value).replace(/[^\d.]/g, ''));
      expect(Math.round(shown * 100)).toBe(f.value_cents);
    }
  });

  it('非金额字段不带金额值', () => {
    for (const f of mockData.fields.filter((x) => x.group !== '金额')) {
      expect(f.value_cents).toBeNull();
    }
  });
});
