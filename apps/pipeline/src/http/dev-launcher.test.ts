import { expect, it, vi } from 'vitest';
import { spawn as realSpawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';

const { launch } = vi.hoisted(() => ({ launch: vi.fn() }));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: launch,
}));

it('keeps an in-flight API request alive when a build rewrites a loaded module', async () => {
  launch.mockImplementation(() =>
    Object.assign(new EventEmitter(), { kill: vi.fn() }),
  );
  const signals = ['SIGINT', 'SIGTERM'] as const;
  const before = signals.map((signal) => process.listeners(signal));
  const launcher = new URL('../../../../scripts/dev.mjs', import.meta.url).href;
  try {
    await import(launcher);
  } finally {
    signals.forEach((signal, i) => {
      for (const listener of process.listeners(signal))
        if (!before[i]!.includes(listener))
          process.removeListener(signal, listener);
    });
  }
  const args = launch.mock.calls[0]?.[1] as string[];
  expect(args.at(-1)).toBe('apps/pipeline/dist/http/main.js');
  const directory = await mkdtemp(join(tmpdir(), 'juwa-launcher-test-'));
  const dependency = join(directory, 'dependency.mjs');
  const entry = join(directory, 'server.mjs');
  await writeFile(dependency, 'export const value = 1;\n');
  await writeFile(
    entry,
    `
    import { createServer } from 'node:http';
    import { value } from './dependency.mjs';
    const server = createServer((req, res) => {
      console.log('PROCESSING');
      setTimeout(() => res.end(JSON.stringify({ value })), 1500);
    });
    server.listen(0, '127.0.0.1', () => console.log('READY ' + JSON.stringify({ port: server.address().port, pid: process.pid })));
  `,
  );
  // Use the real launcher's flags; only replace the entry with a synthetic API.
  const { spawn } =
    await vi.importActual<typeof import('node:child_process')>(
      'node:child_process',
    );
  const child: ReturnType<typeof realSpawn> = spawn(
    process.execPath,
    [...args.slice(0, -1), entry],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const pids = new Set<number>();
  let output = '';
  let ready!: (port: number) => void;
  let processing!: () => void;
  const listening = new Promise<number>((resolve) => {
    ready = resolve;
  });
  const started = new Promise<void>((resolve) => {
    processing = resolve;
  });
  child.stdout!.on('data', (chunk: Buffer) => {
    output += chunk.toString();
    for (const match of output.matchAll(/READY (\{[^\r\n]+\})/g)) {
      const info = JSON.parse(match[1]!) as { port: number; pid: number };
      pids.add(info.pid);
      ready(info.port);
    }
    if (output.includes('PROCESSING')) processing();
  });
  try {
    const port = await listening;
    const response = new Promise<string>((resolve, reject) => {
      const req = request(`http://127.0.0.1:${port}`, (res) => {
        let body = '';
        res.on('data', (chunk: Buffer) => {
          body += chunk.toString();
        });
        res.on('end', () => resolve(body));
        res.on('error', reject);
      });
      req.on('error', reject);
      req.end();
    });
    const assertion = expect(response).resolves.toBe('{"value":1}');
    await started;
    // Equivalent to a compiler rewriting an imported dist module.
    await writeFile(dependency, 'export const value = 2;\n');
    await assertion;
  } finally {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
    for (const pid of pids) {
      try {
        process.kill(pid);
      } catch {
        /* Already exited. */
      }
    }
    await rm(directory, { recursive: true, force: true });
  }
}, 20_000);
