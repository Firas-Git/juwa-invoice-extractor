import { z } from 'zod';
export * from './http.js';

export * from './invoice.js';

export const pipelineStatusSchema = z.strictObject({
  status: z.literal('not_started'),
});

export type PipelineStatus = z.infer<typeof pipelineStatusSchema>;
