/** Domain types for the contract review page (S5-DOC-021). All fictional. */

/** bbox in PDF viewport units at scale 1: [x, y, w, h] (top-left origin after
 *  pdf.js viewport transform). Order term: source_bboxes (逐字). */
export interface SourceBbox {
  page: number; // 1-based
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Order term: PATCH 接口的 location 参数. */
export interface FieldLocation {
  source_page: number;
  source_bboxes: SourceBbox[];
}

export type FieldGroup =
  | '主体信息'
  | '期限'
  | '金额'
  | '付款节点'
  | '权益'
  | '条款摘要';

export interface ContractField {
  id: string;
  org_id: string;
  site_id: string;
  name: string; // order term verbatim: 字段
  group: FieldGroup; // 主体信息 / 期限 / 金额 / 付款节点 / 权益 / 条款摘要
  value: string;
  location: FieldLocation | null;
}

/** DOC-020 response structure (mocked per order: 按 DOC-020 的响应结构先用 mock). */
export interface DocReviewData {
  document_id: string;
  org_id: string;
  site_id: string;
  page_count: number;
  pdf_url: string;
  fields: ContractField[];
}

/** PATCH /api/v1/documents/{id}/fields/{field_id}/location request body. */
export interface LocationPatchBody {
  field_id: string;
  location: FieldLocation;
}
