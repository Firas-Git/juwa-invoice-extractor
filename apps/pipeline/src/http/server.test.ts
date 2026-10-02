import { afterEach, describe, expect, it, vi } from 'vitest';
import { basename } from 'node:path';
import { access } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import {
  processInvoicesResponseSchema,
  type ExtractedInvoice,
} from '@juwa/shared';
import type { PipelineDependencies } from '../batch/process-folder.js';
import { createInvoiceServer } from './server.js';
import { OcrError } from '../ocr/ocr-error.js';
function invoice(): ExtractedInvoice {
  return {
    supplierName: { value: 'Test supplier' },
    invoiceDate: { value: '2026-01-01' },
    invoiceNumber: { value: 'TEST-1' },
    currency: { value: 'EUR' },
    lines: [
      {
        description: { value: 'Test line' },
        quantity: { value: 1 },
        unitPriceExcludingTax: { value: 100 },
        lineTotalExcludingTax: { value: 100 },
      },
    ],
    totalExcludingTax: { value: 100 },
    taxRatePercent: { value: 20 },
    taxAmount: { value: 20 },
    totalIncludingTax: { value: 120 },
  };
}
function dependencies(): PipelineDependencies {
  return {
    ocr: vi.fn(async (path) => ({
      sourceFileName: basename(path),
      model: 'test',
      pages: [],
      combinedMarkdown: 'offline OCR Test line',
      processedAt: '2026-01-01T00:00:00Z',
    })),
    extract: vi.fn(async () => invoice()),
    validateAccounting: vi.fn(() => []),
    now: () => new Date('2026-01-01T00:00:00Z'),
    delay: vi.fn(async () => {}),
  };
}

const servers: ReturnType<typeof createInvoiceServer>[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    ),
  );
});
async function setup(deps = dependencies()) {
  const server = createInvoiceServer(deps);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (body: FormData, headers: Record<string, string> = {}) =>
    fetch(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/invoices/process`,
      { method: 'POST', headers: { Host: '127.0.0.1:3001', ...headers }, body },
    );
}
function form(
  names = ['a.pdf'],
  content = '%PDF-1.7 test',
  type = 'application/pdf',
) {
  const data = new FormData();
  for (const name of names)
    data.append('files', new Blob([content], { type }), name);
  return data;
}
describe('HTTP PDF offline', () => {
  it('processes multiple PDFs through existing services and removes temporary files', async () => {
    const deps = dependencies();
    const send = await setup(deps);
    const response = await send(form(['a.pdf', 'a.pdf']));
    expect(response.status).toBe(200);
    const body = processInvoicesResponseSchema.parse(await response.json());
    expect(body.results.map((r: { status: string }) => r.status)).toEqual([
      'success',
      'success',
    ]);
    for (const call of vi.mocked(deps.ocr).mock.calls)
      await expect(access(call[0])).rejects.toThrow();
  });
  it.each([
    ['bad.txt', 'application/pdf', '%PDF-'],
    ['bad.pdf', 'text/plain', '%PDF-'],
    ['bad.pdf', 'application/pdf', 'fake'],
  ])('rejects invalid format %s %s', async (name, type, content) => {
    const deps = dependencies();
    expect(
      (await (await setup(deps))(form([name], content, type))).status,
    ).toBe(415);
    expect(deps.ocr).not.toHaveBeenCalled();
  });
  it('rejects oversized PDF', async () => {
    expect(
      (
        await (
          await setup()
        )(form(['a.pdf'], '%PDF-' + 'x'.repeat(10 * 1024 * 1024)))
      ).status,
    ).toBe(413);
  });
  it('rejects empty and excessive batches and foreign origins', async () => {
    const send = await setup();
    expect((await send(form([]))).status).toBe(400);
    expect((await send(form(Array(11).fill('a.pdf')))).status).toBe(400);
    expect(
      (await send(form(), { Origin: 'https://evil.example' })).status,
    ).toBe(403);
  });
  it('continues after exhausted upstream 429 retries, sanitizes errors and returns needs_review', async () => {
    const deps = dependencies();
    const original = deps.ocr;
    deps.ocr = vi.fn(async (path) => {
      if (basename(path) === '0.pdf')
        throw new OcrError(
          'OCR_RATE_LIMITED',
          'PRIVATE https://signed.example SECRET',
          true,
        );
      return original(path);
    });
    deps.extract = async () => ({
      ...invoice(),
      supplierName: { value: null },
    });
    const response = await (
      await setup(deps)
    )(form(['failed.pdf', 'review.pdf']));
    const body = processInvoicesResponseSchema.parse(await response.json());
    expect(body.results.map((r: { status: string }) => r.status)).toEqual([
      'failed',
      'needs_review',
    ]);
    expect(JSON.stringify(body)).not.toMatch(
      /PRIVATE|signed.example|SECRET|stack/,
    );
    expect(deps.ocr).toHaveBeenCalledTimes(4);
    for (const call of vi.mocked(deps.ocr).mock.calls)
      await expect(access(call[0])).rejects.toThrow();
  });
  it('returns HTTP 429 while another request is processing', async () => {
    const deps = dependencies();
    let release!: () => void;
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = deps.ocr;
    deps.ocr = async (path) => {
      started();
      await gate;
      return original(path);
    };
    const send = await setup(deps);
    const first = send(form());
    await ready;
    try {
      expect((await send(form())).status).toBe(429);
    } finally {
      release();
    }
    expect((await first).status).toBe(200);
  });
});
