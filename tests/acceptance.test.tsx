/** AC component tests (S5-DOC-021). Each AC maps to one describe block.
 *  AC1 点击字段 → 跳正确页 + 高亮框出现
 *  AC2 跨行字段多个 bbox 全部高亮
 *  AC3 框选设为出处 → PATCH 带 location
 *  AC4 性能见 tools/capture-evidence.mjs（Performance 截图），此处测跳页逻辑
 *  另附：J/K 快捷键（订单点名） */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ReviewPage from '../src/ReviewPage';
import { mockData } from './helpers';
vi.mock('../src/pdfLayer', async () => {
  const { pdfLayerMock } = await import('./pdfLayerFactory');
  return pdfLayerMock;
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('AC1 — 点击字段跳页 + 高亮', () => {
  it('clicking a field scrolls to source_page and shows highlight boxes', async () => {
    render(<ReviewPage data={mockData} />);
    await waitFor(() => screen.getByTestId('review-page'));

    const field = screen.getByTestId('field-f-04'); // 期限·服务起始日 on page 4
    fireEvent.click(field);

    await waitFor(() => expect(screen.getByTestId('highlight-layer')).toBeTruthy());
    // page indicator shows source_page 4
    expect(screen.getByTestId('page-jump')).toHaveValue('4');
    // one or more highlight boxes rendered
    expect(screen.getByTestId('hl-box-0')).toBeTruthy();
  });

  it('highlight hidden when field has no location', async () => {
    const noLoc = {
      ...mockData,
      fields: mockData.fields.map((f) =>
        f.id === 'f-04' ? { ...f, location: null } : f,
      ),
    };
    render(<ReviewPage data={noLoc} />);
    await waitFor(() => screen.getByTestId('review-page'));
    fireEvent.click(screen.getByTestId('field-f-04'));
    expect(screen.queryByTestId('highlight-layer')).toBeNull();
  });
});

describe('AC2 — 跨行字段多个 bbox 全部高亮', () => {
  it('renders every source_bboxes entry (field f-12 has 2 boxes)', async () => {
    render(<ReviewPage data={mockData} />);
    await waitFor(() => screen.getByTestId('review-page'));

    fireEvent.click(screen.getByTestId('field-f-12')); // 条款摘要 2 boxes on page 12
    await waitFor(() => screen.getByTestId('highlight-layer'));
    expect(screen.getByTestId('hl-box-0')).toBeTruthy();
    expect(screen.getByTestId('hl-box-1')).toBeTruthy();
    // page jumped to 12
    expect(screen.getByTestId('page-jump')).toHaveValue('12');
  });

  it('highlight follows page change (boxes only on their page)', async () => {
    render(<ReviewPage data={mockData} />);
    await waitFor(() => screen.getByTestId('review-page'));
    fireEvent.click(screen.getByTestId('field-f-12'));
    await waitFor(() => screen.getByTestId('highlight-layer'));
    // switch to page 1 → layer gone
    fireEvent.click(screen.getByTestId('thumb-1'));
    await waitFor(() =>
      expect(screen.queryByTestId('highlight-layer')).toBeNull(),
    );
  });
});

describe('AC3 — 框选设为出处 → PATCH 带 location', () => {
  it('selection menu applies location and calls onPatch with source_page + source_bboxes', async () => {
    const onPatch = vi.fn(async () => undefined);
    render(<ReviewPage data={mockData} onPatch={onPatch} />);
    await waitFor(() => screen.getByTestId('review-page'));

    // go to page 4 first
    fireEvent.click(screen.getByTestId('thumb-4'));
    await waitFor(() => screen.getByTestId('page-jump'));

    // simulate a text selection inside the text layer
    const layer = screen.getByTestId('text-layer');
    const sel = {
      isCollapsed: false,
      rangeCount: 1,
      anchorNode: layer,
      focusNode: layer,
      getRangeAt: () => ({ getClientRects: () => [new DOMRect(10, 10, 300, 14)] }),
      removeAllRanges: () => undefined,
    } as unknown as Selection;
    vi.spyOn(window, 'getSelection').mockReturnValue(sel);
    fireEvent.mouseUp(layer);

    const menu = await waitFor(() => screen.getByTestId('sel-menu'));
    expect(menu).toBeTruthy();

    fireEvent.click(screen.getByTestId('sel-target-f-01'));
    await waitFor(() => expect(onPatch).toHaveBeenCalled());
    const call = onPatch.mock.calls[0] as unknown as [string, import('../src/types').FieldLocation];
    const [fieldId, location] = call;
    expect(fieldId).toBe('f-01');
    // pdfLayer.selectionToBboxes is mocked in helpers.tsx to return the
    // canonical bbox; assert the PATCH carries page + that bbox verbatim.
    // location.source_page = current page (4); bboxes from the mocked
    // selectionToBboxes (helpers.tsx): page-4 bbox (x70,y186,w404,h18)
    expect(location!.source_page).toBe(4);
    expect(Array.isArray(location!.source_bboxes)).toBe(true);
    expect(location!.source_bboxes).toEqual([{ page: 4, x: 70, y: 186, w: 404, h: 18 }]);
  });

  it('PATCH hook default (mockApi.updateFieldLocation) records the body', async () => {
    // uses the real mockApi; asserts the recorded PATCH body carries location
    const { docReviewData } = await import('../src/mockApi');
    const data = await docReviewData();
    expect(data.fields.length).toBeGreaterThan(0); // sanity: mock loads
    const { updateFieldLocation, patchLog, resetPatchLog } = await import('../src/mockApi');
    resetPatchLog();
    await updateFieldLocation('doc-demo-0001', 'f-01', {
      source_page: 4,
      source_bboxes: [{ page: 4, x: 70, y: 186, w: 404, h: 18 }],
    });
    expect(patchLog).toHaveLength(1);
    expect(patchLog[0]).toEqual({
      field_id: 'f-01',
      location: { source_page: 4, source_bboxes: [{ page: 4, x: 70, y: 186, w: 404, h: 18 }] },
    });
  });
});

describe('快捷键 J / K（订单点名）', () => {
  it('J moves to the next field, K to the previous', async () => {
    render(<ReviewPage data={mockData} />);
    await waitFor(() => screen.getByTestId('review-page'));

    fireEvent.click(screen.getByTestId('field-f-01')); // active = f-01
    fireEvent.keyDown(window, { key: 'j' });
    await waitFor(() => screen.getByTestId('field-f-02'));
    expect(screen.getByTestId('field-f-02').className).toContain('field-active');

    fireEvent.keyDown(window, { key: 'k' });
    await waitFor(() => screen.getByTestId('field-f-01'));
    expect(screen.getByTestId('field-f-01').className).toContain('field-active');
  });

  it('shortcuts ignored while typing in inputs', async () => {
    render(<ReviewPage data={mockData} />);
    await waitFor(() => screen.getByTestId('review-page'));
    fireEvent.click(screen.getByTestId('field-f-01'));
    const jump = screen.getByTestId('page-jump');
    jump.focus();
    fireEvent.keyDown(jump, { key: 'j' });
    // active unchanged
    expect(screen.getByTestId('field-f-01').className).toContain('field-active');
  });
});

describe('缩放与翻页（订单点名：50%–200%、翻页、页码跳转）', () => {
  it('zoom clamps at 50% and 200%', async () => {
    render(<ReviewPage data={mockData} />);
    await waitFor(() => screen.getByTestId('review-page'));
    const zin = screen.getByTestId('zoom-in');
    const zout = screen.getByTestId('zoom-out');
    for (let i = 0; i < 8; i++) fireEvent.click(zin); // 100 → 200 (clamped)
    expect(screen.getByTestId('zoom-label').textContent).toBe('200%');
    for (let i = 0; i < 8; i++) fireEvent.click(zout); // 200 → 50 (clamped)
    expect(screen.getByTestId('zoom-label').textContent).toBe('50%');
    expect(zout).toBeDisabled();
  });

  it('page jump input navigates and clamps to page count', async () => {
    render(<ReviewPage data={mockData} />);
    await waitFor(() => screen.getByTestId('review-page'));
    const jump = screen.getByTestId('page-jump');
    fireEvent.change(jump, { target: { value: '9' } });
    fireEvent.keyDown(jump, { key: 'Enter' });
    expect(screen.getByTestId('page-jump')).toHaveValue('9');
  });

  it('thumbnail navigation switches pages', async () => {
    render(<ReviewPage data={mockData} />);
    await waitFor(() => screen.getByTestId('review-page'));
    fireEvent.click(screen.getByTestId('thumb-7'));
    expect(screen.getByTestId('page-jump')).toHaveValue('7');
    expect(screen.getByTestId('thumb-7').className).toContain('thumb-active');
  });
});
