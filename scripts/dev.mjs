import { spawn } from 'node:child_process';

// npm_execpath is supplied by npm; no shell or additional dependency needed.
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Lancer avec npm run dev.');
const children = [
  spawn(process.execPath, ['apps/pipeline/dist/http/main.js'], {
    stdio: 'inherit',
  }),
  spawn(process.execPath, [npm, 'run', 'dev', '-w', '@juwa/web'], {
    stdio: 'inherit',
  }),
];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else child.kill('SIGTERM');
  }
}
for (const child of children) {
  child.on('error', () => stop(1));
  child.on('exit', (code) => stop(code ?? 0));
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
