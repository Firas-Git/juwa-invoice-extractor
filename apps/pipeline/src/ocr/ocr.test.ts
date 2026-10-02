import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ConnectionError,
  RequestTimeoutError,
  SDKError,
  ResponseValidationError,
} from '@mistralai/mistralai/models/errors';
import { readConfig, repositoryRoot } from '../config/environment.js';
import { normalizeOcrError } from './ocr-error.js';
import {
  createOcrService,
  parseOcrResponse,
  readPdf,
  type OcrClient,
} from './ocr-service.js';
import { ocrOutputPath, runOcrCli } from './ocr-cli.js';

const response = {
  model: 'mistral-ocr-test',
  pages: [
    { index: 1, markdown: 'Deuxième page' },
    { index: 0, markdown: 'Première page' },
  ],
};

describe('OCR stage without network calls', () => {
  let directory: string;
  let pdf: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'juwa-ocr-'));
    pdf = join(directory, 'invoice.pdf');
    await writeFile(pdf, '%PDF-1.7\nTest file header only');
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function fakeClient(): OcrClient {
    return {
      upload: vi.fn(async () => 'uploaded-id'),
      signedUrl: vi.fn(async () => 'https://example.com/signed.pdf'),
      process: vi.fn(async () => structuredClone(response)),
    };
  }

  it('reads a PDF and calls upload, signed URL and OCR once', async () => {
    const client = fakeClient();
    const result = await createOcrService(() => client)(pdf);
    expect(client.upload).toHaveBeenCalledExactlyOnceWith(
      'invoice.pdf',
      await readPdf(pdf),
    );
    expect(client.signedUrl).toHaveBeenCalledExactlyOnceWith('uploaded-id');
    expect(client.process).toHaveBeenCalledExactlyOnceWith(
      'https://example.com/signed.pdf',
    );
    expect(result.sourceFileName).toBe('invoice.pdf');
    expect(result.model).toBe('mistral-ocr-test');
    expect(result.pages.map((page) => page.index)).toEqual([0, 1]);
    expect(result.combinedMarkdown).toBe(
      '<!-- Page 1 -->\n\nPremière page\n\n---\n\n<!-- Page 2 -->\n\nDeuxième page',
    );
    expect(Number.isNaN(Date.parse(result.processedAt))).toBe(false);
    expect(response.pages[0]?.index).toBe(1);
  });

  it.each([false, true])(
    'removes uploaded files after OCR (failure: %s)',
    async (failure) => {
      const client = fakeClient();
      client.remove = vi.fn(async () => {});
      if (failure)
        client.process = vi.fn(async () => {
          throw new Error('PRIVATE');
        });
      const action = createOcrService(() => client)(pdf);
      if (failure) await expect(action).rejects.toThrow();
      else await action;
      expect(client.remove).toHaveBeenCalledExactlyOnceWith('uploaded-id');
    },
  );

  it.each([false, true])(
    'preserves the primary outcome when cleanup fails (OCR failure: %s)',
    async (failure) => {
      const client = fakeClient();
      const primary = normalizeOcrError({ statusCode: 429 }, 'ocr_processing');
      const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
      client.remove = vi.fn(async () => {
        throw new Error('SECRET_REMOTE_DETAILS');
      });
      if (failure)
        client.process = vi.fn(async () => {
          throw primary;
        });
      const action = createOcrService(() => client)(pdf);
      if (failure) await expect(action).rejects.toBe(primary);
      else expect((await action).pages).toHaveLength(2);
      expect(client.upload).toHaveBeenCalledTimes(1);
      expect(client.process).toHaveBeenCalledTimes(1);
      expect(client.remove).toHaveBeenCalledExactlyOnceWith('uploaded-id');
      expect(log).toHaveBeenCalledExactlyOnceWith(
        'OCR_REMOTE_CLEANUP_FAILED : suppression distante impossible ; vérifiez le stockage Mistral.',
      );
    },
  );

  it('rejects missing files before constructing an API client', async () => {
    const factory = vi.fn(fakeClient);
    await expect(
      createOcrService(factory)(join(directory, 'missing.pdf')),
    ).rejects.toMatchObject({ code: 'FILE_NOT_FOUND', retryable: false });
    expect(factory).not.toHaveBeenCalled();
  });

  it('rejects non-PDF extensions, invalid headers and directories', async () => {
    const text = join(directory, 'invoice.txt');
    await writeFile(text, '%PDF-1.7');
    await expect(readPdf(text)).rejects.toMatchObject({
      code: 'INVALID_FILE_TYPE',
    });
    await writeFile(pdf, 'not a PDF');
    await expect(readPdf(pdf)).rejects.toMatchObject({
      code: 'INVALID_FILE_TYPE',
    });
    const folder = join(directory, 'folder.pdf');
    await mkdir(folder);
    await expect(readPdf(folder)).rejects.toMatchObject({
      code: 'INVALID_FILE_TYPE',
    });
  });

  it('accepts uppercase PDF extensions', async () => {
    const path = join(directory, 'invoice.PDF');
    await writeFile(path, '%PDF-1.7');
    await expect(readPdf(path)).resolves.toBeInstanceOf(Uint8Array);
  });

  it.each([undefined, '', '  \n'])(
    'rejects a missing or blank API key',
    (key) => {
      expect(() =>
        readConfig(key === undefined ? {} : { MISTRAL_API_KEY: key }),
      ).toThrow(expect.objectContaining({ code: 'MISSING_API_KEY' }));
    },
  );

  it('reads a key without logging it', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(readConfig({ MISTRAL_API_KEY: ' unit-test-placeholder ' })).toEqual({
      mistralApiKey: 'unit-test-placeholder',
      mistralLlmModel: 'mistral-small-latest',
    });
    expect(log).not.toHaveBeenCalled();
  });

  it('uses a predictable root output path', () => {
    expect(ocrOutputPath('factures/facture_1_meca_precision.pdf')).toBe(
      join(
        repositoryRoot,
        'results',
        'ocr',
        'facture_1_meca_precision.ocr.json',
      ),
    );
    expect(ocrOutputPath('factures/invoice.PDF', directory)).toBe(
      join(directory, 'results', 'ocr', 'invoice.ocr.json'),
    );
  });

  it.each([{ args: [] }, { args: ['one.pdf', 'two.pdf'] }])(
    'rejects invalid CLI arguments before OCR',
    async ({ args }) => {
      const processPdf = vi.fn();
      await expect(runOcrCli(args, processPdf)).rejects.toMatchObject({
        code: 'INVALID_ARGUMENTS',
      });
      expect(processPdf).not.toHaveBeenCalled();
    },
  );

  it.each([
    null,
    {},
    { ...response, model: '' },
    { ...response, pages: [] },
    { ...response, pages: [{ index: 0, markdown: 123 }] },
    { ...response, pages: [{ index: -1, markdown: '' }] },
    {
      ...response,
      pages: [
        { index: 0, markdown: '' },
        { index: 0, markdown: '' },
      ],
    },
    { ...response, pages: [{ index: 1, markdown: '' }] },
  ])('rejects malformed OCR responses: %j', (input) => {
    expect(() => parseOcrResponse(input, 'invoice.pdf')).toThrow(
      expect.objectContaining({ code: 'OCR_INVALID_RESPONSE' }),
    );
  });

  it('permits a blank scanned page without inventing text', () => {
    expect(
      parseOcrResponse(
        { model: 'ocr', pages: [{ index: 0, markdown: '' }] },
        'invoice.pdf',
      ).pages[0]?.markdown,
    ).toBe('');
  });

  it.each(['upload', 'signedUrl', 'process'] as const)(
    'normalizes failures from %s without retrying',
    async (method) => {
      const client = fakeClient();
      const failure = vi.fn(async () => {
        throw { statusCode: 429, message: 'private response' };
      });
      client[method] = failure;
      await expect(createOcrService(() => client)(pdf)).rejects.toMatchObject({
        code: 'OCR_RATE_LIMITED',
        retryable: true,
        statusCode: 429,
      });
      expect(failure).toHaveBeenCalledTimes(1);
    },
  );

  it('rejects invalid upload identifiers and signed URLs', async () => {
    const client = fakeClient();
    client.upload = async () => '';
    await expect(createOcrService(() => client)(pdf)).rejects.toMatchObject({
      code: 'OCR_INVALID_RESPONSE',
    });
    client.upload = async () => 'id';
    client.signedUrl = async () => 'invalid-url';
    await expect(createOcrService(() => client)(pdf)).rejects.toMatchObject({
      code: 'OCR_INVALID_RESPONSE',
    });
    expect(client.process).not.toHaveBeenCalled();
  });
});

describe('safe API error normalization', () => {
  it.each([
    [401, false],
    [429, true],
    [503, true],
  ] as const)('retains HTTP %i and retryability', (status, retryable) => {
    const error = new SDKError('private key and document', {
      response: new Response('', { status }),
      request: new Request('https://example.com'),
      body: 'private body',
    });
    const normalized = normalizeOcrError(error);
    expect(normalized.statusCode).toBe(status);
    expect(normalized.retryable).toBe(retryable);
    expect(normalized.code).toBe(
      status === 429 ? 'OCR_RATE_LIMITED' : 'OCR_API_ERROR',
    );
    expect(JSON.stringify(normalized)).not.toContain('private');
    expect(normalized.message).not.toContain('private');
  });

  it.each([new ConnectionError('private'), new RequestTimeoutError('private')])(
    'normalizes SDK network failures',
    (error) => {
      expect(normalizeOcrError(error)).toMatchObject({
        code: 'OCR_NETWORK_ERROR',
        retryable: true,
      });
    },
  );

  it('normalizes SDK response validation failures without exposing the body', () => {
    const error = new ResponseValidationError('private', {
      response: new Response('', { status: 200 }),
      request: new Request('https://example.com'),
      body: 'private',
      cause: null,
      rawValue: 'private',
      rawMessage: 'private',
    });
    expect(normalizeOcrError(error)).toMatchObject({
      code: 'OCR_INVALID_RESPONSE',
      retryable: false,
      statusCode: 200,
    });
  });

  it('does not expose unknown errors', () => {
    expect(normalizeOcrError(new Error('private')).message).not.toContain(
      'private',
    );
  });
});
