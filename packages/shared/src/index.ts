import { z } from 'zod';

export const pipelineStatusSchema = z.strictObject({
  status: z.literal('not_started'),
});

export type PipelineStatus = z.infer<typeof pipelineStatusSchema>;
