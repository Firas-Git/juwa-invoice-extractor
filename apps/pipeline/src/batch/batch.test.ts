import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
  invoiceProcessingResultSchema,
  type ExtractedInvoice,
} from '@juwa/shared';
import { processInvoiceFolder, type PipelineDependencies } from './index.js';
import { buildFieldWarnings } from './field-warnings.js';
import { withRetry } from './retry.js';
import { runPipelineCli } from './cli.js';
import { OcrError } from '../ocr/ocr-error.js';
import { ExtractionError } from '../extraction/index.js';
import { mapProcessingError } from './processing-error.js';

function invoice(): ExtractedInvoice {
  return {
    supplierName: { value: 'Test supplier' },
    invoiceDate: { value: '2026-01-01' },
    invoiceNumber: { value: 'TEST-1' },
    currency: { value: 'EUR' },
    lines: [
      {
        description: { value: 'Test line', evidence: 'Test line' },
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

describe('folder pipeline offline', () => {
  let directory: string;
  let input: string;
  let output: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'juwa-batch-'));
    input = join(directory, 'input');
    output = join(directory, 'nested', 'results.json');
    await mkdir(input);
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('discovers PDFs in deterministic order, ignores other files and writes validated JSON', async () => {
    for (const name of ['z.pdf', 'a.PDF', 'ignore.txt'])
      await writeFile(join(input, name), 'offline fixture');
    await mkdir(join(input, 'folder.pdf'));
    const deps = dependencies();
    const result = await processInvoiceFolder(input, output, deps);
    expect(result.map((item) => item.source.fileName)).toEqual([
      'a.PDF',
      'z.pdf',
    ]);
    expect(result.every((item) => item.status === 'success')).toBe(true);
    expect(
      result.every((item) => item.processedAt === '2026-01-01T00:00:00.000Z'),
    ).toBe(true);
    expect(deps.extract).toHaveBeenCalledTimes(2);
    expect(deps.extract).toHaveBeenCalledWith('offline OCR Test line', 'a.PDF');
    const text = await readFile(output, 'utf8');
    expect(text).toContain('\n  {');
    expect(
      invoiceProcessingResultSchema.array().parse(JSON.parse(text)),
    ).toEqual(result);
  });

  it('records a failed invoice and continues with the next one', async () => {
    for (const name of ['a.pdf', 'b.pdf'])
      await writeFile(join(input, name), 'offline fixture');
    const deps = dependencies();
    const original = deps.ocr;
    deps.ocr = async (path) => {
      if (basename(path) === 'a.pdf')
        throw new OcrError('FILE_READ_ERROR', 'Lecture impossible.', false);
      return original(path);
    };
    const result = await processInvoiceFolder(input, output, deps);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      source: { fileName: 'a.pdf' },
      status: 'failed',
      extractedData: null,
      processingError: { stage: 'file', retryable: false },
    });
    expect(result[1]?.status).toBe('success');
  });

  it('marks null fields for review and deduplicates matching warnings', async () => {
    await writeFile(join(input, 'a.pdf'), 'offline fixture');
    const data = invoice();
    data.supplierName.value = null;
    const deps = dependencies();
    deps.extract = async () => data;
    deps.validateAccounting = () => buildFieldWarnings(data);
    const [result] = await processInvoiceFolder(input, output, deps);
    expect(result).toMatchObject({
      status: 'needs_review',
      processingError: null,
    });
    expect(result?.warnings).toHaveLength(1);
    expect(result?.warnings[0]).toMatchObject({
      code: 'FIELD_UNREADABLE',
      fieldPath: 'supplierName',
      severity: 'warning',
    });
  });

  it('marks an accounting warning for review without changing displayed data', async () => {
    await writeFile(join(input, 'a.pdf'), 'offline fixture');
    const deps = dependencies();
    deps.validateAccounting = () => [
      {
        code: 'TOTAL_MISMATCH',
        severity: 'error',
        fieldPath: 'totalIncludingTax',
        message: 'Le total TTC est incohérent.',
        expected: 121,
        actual: 120,
      },
    ];
    const [result] = await processInvoiceFolder(input, output, deps);
    expect(result).toMatchObject({
      status: 'needs_review',
      processingError: null,
      extractedData: invoice(),
    });
  });

  it('classifies malformed extraction as schema failure', async () => {
    await writeFile(join(input, 'a.pdf'), 'offline fixture');
    const deps = dependencies();
    deps.extract = async () => ({
      ...invoice(),
      invoiceDate: { value: 'invalid date' },
    });
    const [result] = await processInvoiceFolder(input, output, deps);
    expect(result).toMatchObject({
      status: 'failed',
      extractedData: null,
      processingError: { stage: 'schema' },
    });
  });

  it('retries extraction without repeating successful OCR', async () => {
    await writeFile(join(input, 'a.pdf'), 'offline fixture');
    const deps = dependencies();
    deps.extract = vi
      .fn()
      .mockRejectedValueOnce(
        new ExtractionError('LLM_RATE_LIMITED', 'Limite atteinte.', true),
      )
      .mockResolvedValue(invoice());
    expect((await processInvoiceFolder(input, output, deps))[0]?.status).toBe(
      'success',
    );
    expect(deps.ocr).toHaveBeenCalledTimes(1);
    expect(deps.extract).toHaveBeenCalledTimes(2);
    expect(deps.delay).toHaveBeenCalledExactlyOnceWith(500);
  });

  it('writes an empty array for an empty folder', async () => {
    expect(await processInvoiceFolder(input, output, dependencies())).toEqual(
      [],
    );
    expect(await readFile(output, 'utf8')).toBe('[]\n');
  });

  it('rejects missing or non-directory input and invalid output', async () => {
    await expect(
      processInvoiceFolder(join(input, 'missing'), output, dependencies()),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT_DIRECTORY' });
    const file = join(input, 'file.txt');
    await writeFile(file, 'text');
    await expect(
      processInvoiceFolder(file, output, dependencies()),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT_DIRECTORY' });
    await expect(
      processInvoiceFolder(input, input, dependencies()),
    ).rejects.toMatchObject({ code: 'OUTPUT_WRITE_ERROR' });
  });

  it('CLI returns zero for recorded invoice failures and nonzero for batch failures', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await writeFile(join(input, 'a.pdf'), 'offline fixture');
    const deps = dependencies();
    deps.ocr = async () => {
      throw new Error('PRIVATE DOCUMENT AND KEY');
    };
    expect(await runPipelineCli([input], deps, output)).toBe(0);
    expect(log).toHaveBeenCalledWith('[1/1] a.pdf');
    expect(log).toHaveBeenCalledWith(
      'Total : 1 | success : 0 | needs_review : 0 | failed : 1',
    );
    expect(await readFile(output, 'utf8')).not.toContain('PRIVATE');
    expect(await runPipelineCli([], deps, output)).toBe(1);
    expect(await runPipelineCli([join(input, 'missing')], deps, output)).toBe(
      1,
    );
    expect(await runPipelineCli([input], deps, input)).toBe(1);
  });
});

describe('warnings and safe error mapping', () => {
  it('covers all null fields with precise unique paths and handles empty lines', () => {
    const data = invoice();
    for (const [key, field] of Object.entries(data))
      if (key !== 'lines' && !Array.isArray(field)) field.value = null;
    for (const line of data.lines)
      for (const field of Object.values(line)) field.value = null;
    const warnings = buildFieldWarnings(data);
    expect(warnings).toHaveLength(12);
    expect(new Set(warnings.map((warning) => warning.fieldPath)).size).toBe(12);
    expect(
      warnings.every(
        (warning) =>
          warning.code === 'FIELD_UNREADABLE' && warning.severity === 'warning',
      ),
    ).toBe(true);
    data.lines = [];
    expect(buildFieldWarnings(data)).toContainEqual(
      expect.objectContaining({ code: 'FIELD_MISSING', fieldPath: 'lines' }),
    );
  });

  it.each([
    [new OcrError('OCR_RATE_LIMITED', 'Limite atteinte.', true), 'ocr'],
    [new ExtractionError('LLM_INVALID_JSON', 'JSON invalide.', false), 'llm'],
    [
      new ExtractionError(
        'LLM_SCHEMA_VALIDATION_FAILED',
        'Schéma invalide.',
        false,
      ),
      'schema',
    ],
    [new Error('PRIVATE'), 'unknown'],
  ] as const)(
    'maps error stage without leaking unexpected details (case %#)',
    (error, stage) => {
      const mapped = mapProcessingError(error);
      expect(mapped.stage).toBe(stage);
      expect(JSON.stringify(mapped)).not.toContain('PRIVATE');
      expect(mapped).not.toHaveProperty('stack');
    },
  );
});

describe('retry policy', () => {
  it('stops after three failures with only 500 and 1000 ms delays', async () => {
    const error = new OcrError('OCR_RATE_LIMITED', 'Limite atteinte.', true);
    const action = vi.fn(async () => {
      throw error;
    });
    const wait = vi.fn(async () => {});
    await expect(withRetry(action, wait)).rejects.toBe(error);
    expect(action).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual([[500], [1000]]);
  });

  it('does not retry non-retryable errors', async () => {
    const error = new ExtractionError(
      'LLM_INVALID_JSON',
      'JSON invalide.',
      false,
    );
    const action = vi.fn(async () => {
      throw error;
    });
    const wait = vi.fn(async () => {});
    await expect(withRetry(action, wait)).rejects.toBe(error);
    expect(action).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });
});
