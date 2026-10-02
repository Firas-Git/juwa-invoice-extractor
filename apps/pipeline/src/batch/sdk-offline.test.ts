import { afterEach, expect, it, vi } from 'vitest';
import { Mistral } from '@mistralai/mistralai';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { invoiceProcessingResultSchema } from '@juwa/shared';
import { createMistralClient, createOcrService } from '../ocr/ocr-service.js';
import { createInvoiceExtractor } from '../extraction/extraction-service.js';
import { processInvoiceFolder } from './process-folder.js';

afterEach(() => vi.unstubAllGlobals());

it('runs the actual SDK serialization and folder pipeline entirely against synthetic HTTP responses', async () => {
  const fixtures: unknown = JSON.parse(
    await readFile(
      new URL('../../../../examples/synthetic-invoices.json', import.meta.url),
      'utf8',
    ),
  );
  const invoice = invoiceProcessingResultSchema.array().parse(fixtures)[0]!
    .extractedData;
  if (!invoice) throw new Error('Missing synthetic invoice');
  invoice.lines.forEach((line) => {
    line.description.evidence = line.description.value;
  });
  const requests: string[] = [];
  // No fallback to native fetch: unexpected routes fail locally. No .env is loaded.
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      if (!(input instanceof Request)) throw new Error('Expected SDK Request');
      const route = `${input.method} ${new URL(input.url).pathname}`;
      requests.push(route);
      let response: unknown;
      switch (route) {
        case 'POST /v1/files': {
          const form = await input.formData();
          expect(form.get('purpose')).toBe('ocr');
          const file = form.get('file');
          expect(file).toBeInstanceOf(File);
          expect(await (file as File).text()).toBe(
            '%PDF-1.7\nSYNTHETIC HEADER ONLY',
          );
          response = {
            id: 'synthetic-file',
            object: 'file',
            bytes: 32,
            created_at: 0,
            filename: 'synthetic.pdf',
            purpose: 'ocr',
            sample_type: 'ocr',
            source: 'upload',
          };
          break;
        }
        case 'GET /v1/files/synthetic-file/url':
          response = { url: 'https://example.invalid/synthetic.pdf' };
          break;
        case 'POST /v1/ocr':
          expect(await input.json()).toMatchObject({
            model: 'mistral-ocr-latest',
            document: {
              type: 'document_url',
              document_url: 'https://example.invalid/synthetic.pdf',
            },
            include_image_base64: false,
          });
          response = {
            model: 'synthetic-ocr',
            pages: [
              {
                index: 0,
                markdown: invoice.lines
                  .map((line) => line.description.value)
                  .join('\n'),
                images: [],
                dimensions: null,
              },
            ],
            usage_info: { pages_processed: 1 },
          };
          break;
        case 'DELETE /v1/files/synthetic-file':
          response = { id: 'synthetic-file', object: 'file', deleted: true };
          break;
        case 'POST /v1/chat/completions':
          expect(await input.json()).toMatchObject({
            model: 'mistral-small-latest',
            temperature: 0,
            response_format: {
              type: 'json_schema',
              json_schema: {
                name: 'extracted_invoice',
                strict: true,
                schema: { type: 'object' },
              },
            },
          });
          response = {
            id: 'synthetic-chat',
            object: 'chat.completion',
            model: 'synthetic-chat',
            created: 0,
            usage: {},
            choices: [
              {
                index: 0,
                finish_reason: 'stop',
                message: {
                  role: 'assistant',
                  content: JSON.stringify(invoice),
                },
              },
            ],
          };
          break;
        default:
          throw new Error('Unexpected offline SDK route');
      }
      return new Response(JSON.stringify(response), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  const sdk = new Mistral({
    apiKey: 'synthetic-not-a-credential',
    retryConfig: { strategy: 'none' },
  });
  const directory = await mkdtemp(join(tmpdir(), 'juwa-sdk-offline-'));
  try {
    await writeFile(
      join(directory, 'synthetic.pdf'),
      '%PDF-1.7\nSYNTHETIC HEADER ONLY',
    );
    const output = join(directory, 'synthetic-results.json');
    const results = await processInvoiceFolder(directory, output, {
      ocr: createOcrService(() =>
        createMistralClient('synthetic-not-a-credential', sdk),
      ),
      extract: createInvoiceExtractor({
        complete: (request) => sdk.chat.complete(request),
      }),
      delay: async () => {},
    });
    expect(results[0]?.status).toBe('success');
    expect(results[0]?.extractedData).toEqual(invoice);
    expect(
      invoiceProcessingResultSchema
        .array()
        .parse(JSON.parse(await readFile(output, 'utf8'))),
    ).toEqual(results);
    expect(requests).toEqual([
      'POST /v1/files',
      'GET /v1/files/synthetic-file/url',
      'POST /v1/ocr',
      'DELETE /v1/files/synthetic-file',
      'POST /v1/chat/completions',
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
