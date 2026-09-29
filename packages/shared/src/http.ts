import { z } from 'zod';
import { invoiceProcessingResultSchema } from './invoice.js';
export const processInvoicesResponseSchema = z.strictObject({
  results: invoiceProcessingResultSchema.array(),
});
export type ProcessInvoicesResponse = z.infer<
  typeof processInvoicesResponseSchema
>;
export interface ApiErrorResponse {
  error: { code: string; message: string };
}
