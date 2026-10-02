import { spawn } from 'node:child_process';
const children = [
  // A build rewrites loaded dist modules. Watch mode would kill active uploads
  // and OCR requests without an HTTP response; restart explicitly between jobs.
  spawn(process.execPath, ['apps/pipeline/dist/http/main.js'], {
    stdio: 'inherit',
  }),
  spawn(
    process.execPath,
    [
      'node_modules/vite/bin/vite.js',
      '--config',
      'apps/web/vite.config.ts',
      'apps/web',
    ],
    { stdio: 'inherit' },
  ),
];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}
for (const child of children) {
  child.on('error', () => {
    console.error('Impossible de lancer un serveur local.');
    stop(1);
  });
  child.on('exit', (code) => stop(code ?? 1));
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
