import { z } from 'zod';

export * from './invoice.js';

export const pipelineStatusSchema = z.strictObject({
  status: z.literal('not_started'),
});

export type PipelineStatus = z.infer<typeof pipelineStatusSchema>;

export const PDF_MAX_BYTES = 10 * 1024 * 1024;
export const PDF_MAX_FILES = 10;
export { processInvoicesResponseSchema } from './http.js';
export type { ProcessInvoicesResponse, ApiErrorResponse } from './http.js';
