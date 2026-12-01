/** Shared pdfLayer mock factory (imported by vi.mock in test files). */
import { vi } from 'vitest';

export const pdfLayerMock = {
  loadPdf: vi.fn(async () => ({ doc: {}, pageCount: 12 })),
  renderPage: vi.fn(async () => undefined),
  // 缩略图导航：每页渲染一次（jsdom 无 canvas，故 mock 掉真实绘制）
  renderThumbnail: vi.fn(async () => undefined),
  selectionToBboxes: vi.fn(() => [{ page: 4, x: 70, y: 186, w: 404, h: 18 }]),
};
