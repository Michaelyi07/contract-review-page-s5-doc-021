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
