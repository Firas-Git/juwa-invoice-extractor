import { pipelineStatusSchema, type PipelineStatus } from '@juwa/shared';

const status: PipelineStatus = pipelineStatusSchema.parse({
  status: 'not_started',
});

export function App() {
  return (
    <main>
      <h1>JUWA Invoice Extractor</h1>
      <p>Project initialized. Invoice processing has not started.</p>
      <p>Pipeline status: {status.status}</p>
    </main>
  );
}
