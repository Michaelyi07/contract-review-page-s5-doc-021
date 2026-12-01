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
import { MOCK_DOCUMENT_ID, sanitizePdfUrl, docReviewData } from '../src/mockApi';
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
    // TDesign Button 把 disabled 渲染成 class（t-button--disabled）而非原生属性，
    // 因此以 zoom-label 的实际数值为断言正源（这才是用户可见的结果）。
    const zin = screen.getByTestId('zoom-in');
    const zout = screen.getByTestId('zoom-out');
    for (let i = 0; i < 8; i++) fireEvent.click(zin); // 100 → 200（clamped）
    expect(screen.getByTestId('zoom-label').textContent).toBe('200%');
    // 到上界后再点不越界
    fireEvent.click(zin);
    expect(screen.getByTestId('zoom-label').textContent).toBe('200%');
    await waitFor(() =>
      expect(screen.getByTestId('zoom-in').className).toContain('t-is-disabled'),
    );
    for (let i = 0; i < 8; i++) fireEvent.click(zout); // 200 → 50（clamped）
    expect(screen.getByTestId('zoom-label').textContent).toBe('50%');
    fireEvent.click(zout);
    expect(screen.getByTestId('zoom-label').textContent).toBe('50%');
    await waitFor(() =>
      expect(screen.getByTestId('zoom-out').className).toContain('t-is-disabled'),
    );
  });

  it('page jump input navigates and clamps to page count', async () => {
    render(<ReviewPage data={mockData} />);
    await waitFor(() => screen.getByTestId('review-page'));
    // TDesign InputNumber 受控：以 value 展示，改值走 onChange。
    // 输入 9 后回车 → 跳到第 9 页；input 值与页码状态同步
    fireEvent.change(screen.getByTestId('page-jump'), { target: { value: '9' } });
    fireEvent.keyDown(screen.getByTestId('page-jump'), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('page-jump')).toHaveValue('9'));
    // 超出页数（12）→ 夹到 12
    fireEvent.change(screen.getByTestId('page-jump'), { target: { value: '99' } });
    fireEvent.keyDown(screen.getByTestId('page-jump'), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('page-jump')).toHaveValue('12'));
    // 小于 1 → 夹到 1
    fireEvent.change(screen.getByTestId('page-jump'), { target: { value: '0' } });
    fireEvent.keyDown(screen.getByTestId('page-jump'), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('page-jump')).toHaveValue('1'));
  });

  it('thumbnail navigation renders real page images and switches pages', async () => {
    render(<ReviewPage data={mockData} />);
    await waitFor(() => screen.getByTestId('review-page'));
    // 缩略图导航不是纯数字按钮：每页有一个 canvas 承载页面图
    expect(screen.getByTestId('thumb-canvas-1')).toBeTruthy();
    expect(screen.getByTestId('thumb-canvas-12')).toBeTruthy();
    fireEvent.click(screen.getByTestId('thumb-7'));
    await waitFor(() => expect(screen.getByTestId('page-jump')).toHaveValue('7'));
    expect(screen.getByTestId('thumb-7').className).toContain('thumb-active');
    // 每页都调用了一次缩略图渲染（12 页 → 12 次）
    const { pdfLayerMock } = await import('./pdfLayerFactory');
    await waitFor(() =>
      expect((pdfLayerMock.renderThumbnail as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(12),
    );
  });
});

/** 订单点名的三项硬要求（上轮独立审查判为缺失，此处以测试锁定机制存在）：
 *  M1 React+TypeScript+TDesign 真实使用、M2 路由路径、M3 缩略图导航。 */
describe('订单点名：TDesign 真实使用 / 路由 / 缩略图', () => {
  it('renders TDesign components, not bare HTML (t-* class hooks present)', async () => {
    render(<ReviewPage data={mockData} />);
    await waitFor(() => screen.getByTestId('review-page'));
    // 工具栏按钮与翻页是 TDesign Button
    expect(screen.getByTestId('zoom-in').className).toContain('t-button');
    expect(screen.getByTestId('next-page').className).toContain('t-button');
    // 字段表是 TDesign Table
    const table = document.querySelector('.t-table');
    expect(table).toBeTruthy();
    // 分组标题仍在（6 组逐字保留）
    for (const g of ['主体信息', '期限', '金额', '付款节点', '权益', '条款摘要']) {
      expect(screen.getByTestId(`group-${g}`)).toBeTruthy();
    }
  });

  it('mounts at the ordered path /doc/contracts/:id/review and reads :id', async () => {
    const { MemoryRouter, Route, Routes } = await import('react-router-dom');
    render(
      <MemoryRouter initialEntries={[`/doc/contracts/${MOCK_DOCUMENT_ID}/review`]}>
        <Routes>
          <Route path="/doc/contracts/:id/review" element={<ReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => screen.getByTestId('review-page'));
    // 路由命中该路径并渲染出核对页（非空数据）
    expect(screen.getByTestId('field-f-01')).toBeTruthy();
  });

  it('unknown route id surfaces an error instead of silently serving mock', async () => {
    const { MemoryRouter, Route, Routes } = await import('react-router-dom');
    render(
      <MemoryRouter initialEntries={['/doc/contracts/no-such-doc/review']}>
        <Routes>
          <Route path="/doc/contracts/:id/review" element={<ReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );
    // mock 只有一份文档：未知 id 必须进入错误态（真实后端是 404），
    // 而不是一直停在 "加载中"（旧测试只断言 loading，等于放过了
    // 未捕获的 promise rejection —— vitest 会报 Unhandled Errors）。
    const errBox = await screen.findByTestId('review-error');
    expect(errBox.textContent).toContain('no-such-doc');
    expect(screen.queryByTestId('review-page')).toBeNull();
  });
});

describe('安全：pdf_url 覆盖白名单（precheck critic:safety 拦下项的回归测试）', () => {
  const orig = '/mock/contract_12p.pdf';

  it('接受白名单内的本站相对路径', () => {
    expect(sanitizePdfUrl('/mock/contract_30p.pdf')).toBe('/mock/contract_30p.pdf');
    expect(sanitizePdfUrl('/mock/contract_12p.pdf')).toBe('/mock/contract_12p.pdf');
  });

  it('拒绝绝对 URL / 协议相对 / 跨域 / 穿越 / 带 query 的所有花样', () => {
    const bad = [
      'http://evil.example/x.pdf',
      'https://evil.example/x.pdf',
      '//evil.example/x.pdf',
      'javascript:alert(1)',
      'data:application/pdf;base64,AAAA',
      '/mock/../../etc/passwd',
      '/mock/contract_30p.pdf?x=1',
      '/mock/contract_30p.pdf#frag',
      '\\\\evil\\share\\x.pdf',
      '/mock/other.pdf',
      '',
    ];
    for (const v of bad) expect(sanitizePdfUrl(v)).toBeNull();
  });

  it('docReviewData 丢弃非法覆盖值，回落到 mock 自带 pdf_url', async () => {
    sessionStorage.setItem('pdf_url_override', 'https://evil.example/x.pdf');
    const d = await docReviewData(MOCK_DOCUMENT_ID);
    expect(d.pdf_url).toBe(orig);
    sessionStorage.removeItem('pdf_url_override');
  });

  it('docReviewData 只在白名单值上生效', async () => {
    sessionStorage.setItem('pdf_url_override', '/mock/contract_30p.pdf');
    const d = await docReviewData(MOCK_DOCUMENT_ID);
    expect(d.pdf_url).toBe('/mock/contract_30p.pdf');
    sessionStorage.removeItem('pdf_url_override');
  });
});
