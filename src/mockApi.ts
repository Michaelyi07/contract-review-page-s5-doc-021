/** Mock API layer (order: 按 DOC-020 的响应结构先用 mock).

Swap points (README 集成点):
- GET  docReviewData()      -> GET /api/v1/documents/{id}/review-data
- PATCH updateFieldLocation -> PATCH /api/v1/documents/{id}/fields/{field_id}/location
Both return the DOC-020-aligned shapes in src/types.ts.
*/
import type { DocReviewData, FieldLocation, LocationPatchBody } from './types';
import mockData from '../mock/doc_review_data.json';

export async function docReviewData(): Promise<DocReviewData> {
  // Swap point: fetch(`/api/v1/documents/${id}/review-data`)
  // Runtime override (used by perf evidence to load the 30-page file):
  //   sessionStorage.setItem('pdf_url_override', '/mock/contract_30p.pdf')
  const override = typeof sessionStorage !== 'undefined'
    ? sessionStorage.getItem('pdf_url_override')
    : null;
  if (override) {
    return { ...(mockData as unknown as DocReviewData), pdf_url: override };
  }
  return mockData as unknown as DocReviewData;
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
