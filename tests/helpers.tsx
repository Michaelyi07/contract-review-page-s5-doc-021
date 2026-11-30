/** Data fixture with preloaded mock data (no real PDF needed for tests).
 *  PDF layer mocking lives in tests/pdfLayer.mock.ts. */
import type { DocReviewData } from '../src/types';
import raw from '../mock/doc_review_data.json';

export const mockData = raw as unknown as DocReviewData;
