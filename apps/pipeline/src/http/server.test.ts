import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PDF_LIMITS,
  processInvoicesResponseSchema,
  type ExtractedInvoice,
} from '@juwa/shared';
import { createInvoiceServer } from './server.js';
import { OcrError } from '../ocr/ocr-error.js';
import type { PipelineDependencies } from '../batch/process-file.js';

function invoice(): ExtractedInvoice {
  return {
    supplierName: { value: 'Test' },
    invoiceNumber: { value: '1' },
    invoiceDate: { value: '2026-01-01' },
    currency: { value: 'EUR' },
    lines: [
      {
        description: { value: 'Test' },
        quantity: { value: 1 },
        unitPriceExcludingTax: { value: 10 },
        lineTotalExcludingTax: { value: 10 },
      },
    ],
    totalExcludingTax: { value: 10 },
    taxRatePercent: { value: 20 },
    taxAmount: { value: 2 },
    totalIncludingTax: { value: 12 },
  };
}
function upload(
  names = ['test.pdf'],
  content: string | Uint8Array<ArrayBuffer> = '%PDF-1.7 test',
  type = 'application/pdf',
) {
  const form = new FormData();
  for (const name of names)
    form.append('files', new Blob([content], { type }), name);
  return form;
}
describe('local multipart API without Mistral', () => {
  let root: string;
  let server: ReturnType<typeof createInvoiceServer>;
  let url: string;
  let deps: PipelineDependencies;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'juwa-http-test-'));
    deps = {
      ocr: vi.fn(async () => ({
        sourceFileName: 'test.pdf',
        model: 'test',
        pages: [],
        combinedMarkdown: 'text',
        processedAt: '2026-01-01T00:00:00Z',
      })),
      extract: vi.fn(async () => invoice()),
      validateAccounting: () => [],
      now: () => new Date('2026-01-01T00:00:00Z'),
      delay: vi.fn(async () => {}),
    };
    server = createInvoiceServer(deps, root);
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('No test port');
    url = 'http://127.0.0.1:' + address.port + '/api/invoices/process';
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  });
  async function post(form: FormData, origin = 'http://127.0.0.1:5173') {
    return fetch(url, {
      method: 'POST',
      headers: { Origin: origin },
      body: form,
    });
  }
  it('processes a valid PDF and removes all temporary files', async () => {
    const response = await post(upload());
    expect(response.status).toBe(200);
    const data = processInvoicesResponseSchema.parse(await response.json());
    expect(data.results).toHaveLength(1);
    expect(data.results[0]).toMatchObject({
      status: 'success',
      source: { fileName: 'test.pdf' },
    });
    expect(await readdir(root)).toEqual([]);
  });
  it('returns one result per PDF, isolates failures and supports duplicate names', async () => {
    deps.extract = vi
      .fn()
      .mockResolvedValueOnce(invoice())
      .mockResolvedValueOnce({ ...invoice(), supplierName: { value: null } })
      .mockRejectedValueOnce(
        new OcrError('OCR_RATE_LIMITED', 'Limite atteinte.', false, 429),
      );
    const response = await post(upload(['same.pdf', 'same.pdf', 'third.PDF']));
    const data = processInvoicesResponseSchema.parse(await response.json());
    expect(data.results.map((result) => result.status)).toEqual([
      'success',
      'needs_review',
      'failed',
    ]);
    expect(data.results.map((result) => result.source.fileName)).toEqual([
      'same.pdf',
      'same.pdf',
      'third.PDF',
    ]);
    expect(await readdir(root)).toEqual([]);
  });
  it('exhausts retryable OCR 429 without exposing external details', async () => {
    deps.ocr = vi.fn(async () => {
      throw new OcrError(
        'OCR_RATE_LIMITED',
        'La limite de requêtes est atteinte.',
        true,
        429,
      );
    });
    const response = await post(upload());
    expect(response.status).toBe(200);
    expect(
      processInvoicesResponseSchema.parse(await response.json()).results[0],
    ).toMatchObject({
      status: 'failed',
      extractedData: null,
      processingError: { code: 'OCR_RATE_LIMITED', retryable: true },
    });
    expect(deps.ocr).toHaveBeenCalledTimes(3);
    expect(await readdir(root)).toEqual([]);
  });
  it.each([
    ['text.txt', '%PDF-1.7', 'application/pdf'],
    ['test.pdf', '%PDF-1.7', 'text/plain'],
    ['test.pdf', 'not a PDF', 'application/pdf'],
  ])(
    'rejects invalid extension, MIME or signature: %s %s %s',
    async (name, text, type) => {
      expect((await post(upload([name], text, type))).status).toBe(415);
      expect(deps.ocr).not.toHaveBeenCalled();
      expect(await readdir(root)).toEqual([]);
    },
  );
  it('rejects too many files, empty uploads and oversized files', async () => {
    expect(
      (await post(upload(Array.from({ length: 6 }, (_, i) => i + '.pdf'))))
        .status,
    ).toBe(400);
    expect((await post(new FormData())).status).toBe(400);
    expect(
      (
        await post(
          upload(['large.pdf'], new Uint8Array(PDF_LIMITS.maxFileBytes + 1)),
        )
      ).status,
    ).toBe(413);
    expect(deps.ocr).not.toHaveBeenCalled();
  });
  it('rejects foreign origins and malformed multipart safely', async () => {
    expect((await post(upload(), 'https://foreign.example')).status).toBe(403);
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data; boundary=abc' },
      body: 'PRIVATE',
    });
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain('PRIVATE');
  });
  it('returns HTTP 429 while another request is processing', async () => {
    let release: (() => void) | undefined;
    let started: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    deps.ocr = async () => {
      started?.();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return {
        sourceFileName: 'test.pdf',
        model: 'test',
        pages: [],
        combinedMarkdown: 'text',
        processedAt: '2026-01-01T00:00:00Z',
      };
    };
    const first = post(upload());
    await ready;
    try {
      expect((await post(upload())).status).toBe(429);
    } finally {
      release?.();
      await first;
    }
    expect(await readdir(root)).toEqual([]);
  });
});
