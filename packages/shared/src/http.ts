import { z } from 'zod';
import { invoiceProcessingResultSchema } from './invoice.js';

export const PDF_LIMITS = {
  maxFiles: 5,
  maxFileBytes: 5 * 1024 * 1024,
} as const;
export const processInvoicesResponseSchema = z.strictObject({
  results: invoiceProcessingResultSchema.array(),
});
export type ProcessInvoicesResponse = z.infer<
  typeof processInvoicesResponseSchema
>;
export const httpErrorResponseSchema = z.strictObject({
  error: z.strictObject({ code: z.string(), message: z.string() }),
});
export type HttpErrorResponse = z.infer<typeof httpErrorResponseSchema>;
