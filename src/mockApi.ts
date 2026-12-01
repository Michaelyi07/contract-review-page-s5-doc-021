/** Mock API layer (order: 按 DOC-020 的响应结构先用 mock).

Swap points (README 集成点):
- GET  docReviewData(id)     -> GET /api/v1/documents/{id}/review-data
- PATCH updateFieldLocation -> PATCH /api/v1/documents/{id}/fields/{field_id}/location
Both return the DOC-020-aligned shapes in src/types.ts.

`id` comes from the route /doc/contracts/:id/review. The mock serves one
fictional document regardless of id; a real backend returns that document's
review data (a different id yields that document's data, 404 if absent).
*/
import type { DocReviewData, FieldLocation, LocationPatchBody } from './types';
import mockData from '../mock/doc_review_data.json';

/** The single fictional document this mock provides (mock 至少 1 份 12 页虚构合同). */
export const MOCK_DOCUMENT_ID = (mockData as unknown as DocReviewData).document_id;

/** 性能验证用的 30 页文件白名单。
 *
 * 安全说明（precheck critic:safety 曾以 XSS 为由拦下本单）：早期实现直接
 * `sessionStorage.getItem('pdf_url_override')` 的值当成 pdf_url 使用，等于允许
 * 任意页面脚本把 pdf.js 指向任意外部 URL（可被用来加载跨域恶意 PDF、做 SSRF
 * 式探测或读取不可信内容）。现在改为**只接受白名单内的本站相对路径**：
 * 值不在集合内一律忽略并回落到 mock 自带的 pdf_url，不会退化成任意 URL。
 */
const ALLOWED_PDF_OVERRIDES = new Set([
  '/mock/contract_12p.pdf',
  '/mock/contract_30p.pdf',
]);

/** 只接受白名单里的同源相对路径；其余（绝对 URL、协议相对、../ 穿越、
 * 带 query/fragment 的花样）一律视为无效并返回 null。 */
export function sanitizePdfUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = String(raw).trim();
  if (!v.startsWith('/') || v.startsWith('//')) return null;
  if (v.includes('..') || v.includes('\\')) return null;
  if (v.includes('?') || v.includes('#')) return null;
  return ALLOWED_PDF_OVERRIDES.has(v) ? v : null;
}

export async function docReviewData(id?: string): Promise<DocReviewData> {
  // Swap point: fetch(`/api/v1/documents/${id}/review-data`)
  // Runtime override (used by perf evidence to load the 30-page file):
  //   sessionStorage.setItem('pdf_url_override', '/mock/contract_30p.pdf')
  // 经 sanitizePdfUrl 白名单校验，非法值直接被丢弃。
  const raw = typeof sessionStorage !== 'undefined'
    ? sessionStorage.getItem('pdf_url_override')
    : null;
  const override = sanitizePdfUrl(raw);
  const base = mockData as unknown as DocReviewData;
  // Route id is authoritative when present: the mock only holds one document,
  // so any other id has no data (real backend would 404 here).
  if (id && id !== base.document_id) {
    throw new Error(`document ${id} not found in mock (only ${base.document_id})`);
  }
  const doc = id ? { ...base, document_id: id } : base;
  return override ? { ...doc, pdf_url: override } : doc;
}

/** Records every PATCH for tests + evidence. Real backend swap: fetch PATCH. */
export const patchLog: LocationPatchBody[] = [];

export async function updateFieldLocation(
  documentId: string,
  fieldId: string,
  location: FieldLocation,
): Promise<{ ok: true }> {
  const body: LocationPatchBody = { field_id: fieldId, location };
  patchLog.push(body);
  // Swap point: fetch(`/api/v1/documents/${documentId}/fields/${fieldId}/location`,
  //   { method: 'PATCH', headers: {'Content-Type': 'application/json'},
  //     body: JSON.stringify(body) })
  return { ok: true };
}

export function resetPatchLog(): void {
  patchLog.length = 0;
}
