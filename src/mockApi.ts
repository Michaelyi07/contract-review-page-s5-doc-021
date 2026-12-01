/** Mock API layer (order: 按 DOC-020 的响应结构先用 mock).

Swap points (README 集成点):
- GET  docReviewData(id)     -> GET /api/v1/documents/{id}/review-data
- PATCH updateFieldLocation -> PATCH /api/v1/documents/{id}/fields/{field_id}/location
Both return the DOC-020-aligned shapes in src/types.ts.

`id` comes from the route /doc/contracts/:id/review and is the ONLY input that
selects a document - same as the real backend, where the id in the URL decides
which document's data comes back (404 if absent). There is no global/session
side channel: nothing else can redirect which PDF gets loaded (a previous
revision used sessionStorage for that, which reviewers correctly flagged as a
hidden state channel; it has been removed).

Two fictional documents are served, purely to exercise both sizes the order
asks for: the 12-page interaction mock and the 30-page file used for the
first-screen timing evidence.
*/
import type { DocReviewData, FieldLocation, LocationPatchBody } from './types';
import mockData from '../mock/doc_review_data.json';

/** The order-required 12-page fictional contract. */
export const MOCK_DOCUMENT_ID = (mockData as unknown as DocReviewData).document_id;

/** id of the 30-page file, used only as the first-screen performance subject. */
export const PERF_DOCUMENT_ID = 'doc-demo-0001-30p';

/** Per-document PDF paths. A document's pdf_url is fixed data, not runtime state. */
const PDF_BY_ID: Record<string, string> = {
  [MOCK_DOCUMENT_ID]: '/mock/contract_12p.pdf',
  [PERF_DOCUMENT_ID]: '/mock/contract_30p.pdf',
};

/** Every document id this mock can serve (drives the route-id check below). */
export const MOCK_DOCUMENT_IDS = Object.freeze(Object.keys(PDF_BY_ID));

export async function docReviewData(id?: string): Promise<DocReviewData> {
  // Swap point: fetch(`/api/v1/documents/${id}/review-data`)
  const base = mockData as unknown as DocReviewData;
  const docId = id ?? base.document_id;
  // Route id is authoritative: unknown ids have no data (real backend would 404).
  if (!MOCK_DOCUMENT_IDS.includes(docId)) {
    throw new Error(`document ${docId} not found in mock (known: ${MOCK_DOCUMENT_IDS.join(', ')})`);
  }
  return { ...base, document_id: docId, pdf_url: PDF_BY_ID[docId] };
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
