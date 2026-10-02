import { afterEach, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer as createViteServer, type ViteDevServer } from 'vite';
import {
  invoiceProcessingResultSchema,
  processInvoicesResponseSchema,
} from '@juwa/shared';
import { createInvoiceServer } from '../../pipeline/src/http/server.js';
import { OcrError } from '../../pipeline/src/ocr/ocr-error.js';
import config from '../vite.config.js';

let api: ReturnType<typeof createInvoiceServer> | undefined;
let proxy: ViteDevServer | undefined;
afterEach(async () => {
  await proxy?.close();
  if (api) {
    api.closeAllConnections();
    await new Promise<void>((resolve) => api!.close(() => resolve()));
  }
  proxy = undefined;
  api = undefined;
});

async function setup() {
  const fixture: unknown = JSON.parse(
    await readFile(
      new URL('../../../examples/synthetic-invoices.json', import.meta.url),
      'utf8',
    ),
  );
  const invoice = invoiceProcessingResultSchema.array().parse(fixture)[0]!
    .extractedData!;
  const ocr = vi.fn(async () => ({
    sourceFileName: 'synthetic.pdf',
    model: 'offline',
    pages: [],
    combinedMarkdown: invoice.lines
      .map((line) => line.description.value)
      .join('\n'),
    processedAt: new Date().toISOString(),
  }));
  api = createInvoiceServer({ ocr, extract: async () => invoice });
  api.requestTimeout = 120_000;
  await new Promise<void>((resolve) => api!.listen(0, '127.0.0.1', resolve));
  const target = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  const configuredProxy = config.server?.proxy?.['/api'];
  if (!configuredProxy || typeof configuredProxy === 'string')
    throw new Error('Expected the application proxy configuration');
  // Exercise the actual proxy options, changing only the port for isolation.
  proxy = await createViteServer({
    configFile: false,
    server: {
      host: '127.0.0.1',
      port: 0,
      hmr: false,
      watch: null,
      proxy: { '/api': { ...configuredProxy, target } },
    },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await proxy.listen();
  const url = `http://127.0.0.1:${(proxy.httpServer!.address() as AddressInfo).port}/api/invoices/process`;
  function send() {
    const body = new FormData();
    body.append(
      'files',
      new Blob(['%PDF-1.7 synthetic'], { type: 'application/pdf' }),
      'synthetic.pdf',
    );
    return fetch(url, {
      method: 'POST',
      body,
      headers: { Origin: 'http://127.0.0.1:5173' },
    });
  }
  return { ocr, send, url };
}

it('returns JSON through Vite after delayed OCR, an upstream failure, and a subsequent success', async () => {
  const { ocr, send } = await setup();
  const original = ocr.getMockImplementation()!;
  ocr.mockImplementationOnce(async () => {
    // Longer than Node's idle keep-alive timeout; active requests must survive.
    await delay(6_000);
    return original();
  });
  const first = await send();
  expect(first.status).toBe(200);
  expect(
    processInvoicesResponseSchema.parse(await first.json()).results[0]?.status,
  ).toBe('success');
  ocr.mockRejectedValueOnce(
    new OcrError('OCR_API_ERROR', 'PRIVATE_UPSTREAM_DETAILS', false),
  );
  const failure = await send();
  expect(failure.status).toBe(200);
  const failed = processInvoicesResponseSchema.parse(await failure.json());
  expect(failed.results[0]?.status).toBe('failed');
  expect(JSON.stringify(failed)).not.toContain('PRIVATE_UPSTREAM_DETAILS');
  expect(
    processInvoicesResponseSchema.parse(await (await send()).json()).results[0]
      ?.status,
  ).toBe('success');
}, 30_000);

it('returns sanitized JSON for malformed multipart and remains available after an aborted upload', async () => {
  const { url, send, ocr } = await setup();
  const invalid = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'multipart/form-data; boundary=synthetic' },
    body: 'invalid multipart',
  });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({
    error: { code: 'INVALID_MULTIPART' },
  });
  expect(ocr).not.toHaveBeenCalled();
  await new Promise<void>((resolve) => {
    const upload = request(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'multipart/form-data; boundary=synthetic',
        'Content-Length': '10000',
      },
    });
    upload.on('error', () => {}); // Deliberate client abort, not an API error.
    upload.on('close', resolve);
    upload.write('--synthetic\r\n');
    setTimeout(() => upload.destroy(), 100);
  });
  await delay(100);
  expect(
    processInvoicesResponseSchema.parse(await (await send()).json()).results[0]
      ?.status,
  ).toBe('success');
}, 30_000);
