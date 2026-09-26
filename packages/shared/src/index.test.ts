import { describe, expect, it } from 'vitest';
import { pipelineStatusSchema } from './index.js';

describe('pipeline status contract', () => {
  it('accepts the initial status', () => {
    expect(pipelineStatusSchema.parse({ status: 'not_started' })).toEqual({
      status: 'not_started',
    });
  });

  it.each([
    {},
    { status: 'completed' },
    { status: 1 },
    { status: 'not_started', unexpected: true },
  ])('rejects an invalid status payload: %j', (payload) => {
    expect(pipelineStatusSchema.safeParse(payload).success).toBe(false);
  });
});
