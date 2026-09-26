import { pipelineStatusSchema, type PipelineStatus } from '@juwa/shared';

const status: PipelineStatus = pipelineStatusSchema.parse({
  status: 'not_started',
});

console.log('JUWA pipeline scaffold:', status.status);
