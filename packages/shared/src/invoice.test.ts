import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  extractedCurrencyFieldSchema,
  extractedDateFieldSchema,
  extractedFieldSchema,
  extractedInvoiceSchema,
  extractedNumberFieldSchema,
  extractedStringFieldSchema,
  invoiceLineSchema,
  invoiceProcessingResultSchema,
  invoiceSourceSchema,
  invoiceStatusSchema,
  processingErrorSchema,
  processingStageSchema,
  warningCodeSchema,
  warningSchema,
  warningSeveritySchema,
  type ExtractedInvoice,
  type InvoiceProcessingResult,
  type ProcessingError,
  type Warning,
} from './index.js';

// Minimal validation inputs only; no mock invoice dataset or extracted PDF data.
const emptyInvoice: ExtractedInvoice = {
  supplierName: { value: null },
  invoiceDate: { value: null },
  invoiceNumber: { value: null },
  currency: { value: null },
  lines: [],
  totalExcludingTax: { value: null },
  taxRatePercent: { value: null },
  taxAmount: { value: null },
  totalIncludingTax: { value: null },
};
const warning: Warning = {
  code: 'FIELD_UNREADABLE',
  severity: 'warning',
  message: 'Field is unreadable',
};
const error: ProcessingError = {
  stage: 'ocr',
  code: 'UNREADABLE_DOCUMENT',
  message: 'Document could not be read',
  retryable: false,
};
const success: InvoiceProcessingResult = {
  source: { fileName: 'validation.pdf' },
  status: 'success',
  extractedData: {
    supplierName: { value: 'Synthetic supplier' },
    invoiceDate: { value: '2026-01-01' },
    invoiceNumber: { value: 'TEST-1' },
    currency: { value: 'EUR' },
    lines: [
      {
        description: { value: 'Test' },
        quantity: { value: 1 },
        unitPriceExcludingTax: { value: 0 },
        lineTotalExcludingTax: { value: 0 },
      },
    ],
    totalExcludingTax: { value: 0 },
    taxRatePercent: { value: 0 },
    taxAmount: { value: 0 },
    totalIncludingTax: { value: 0 },
  },
  warnings: [],
  processingError: null,
  processedAt: '2026-09-26T12:00:00Z',
};
const line = {
  description: { value: null },
  quantity: { value: null },
  unitPriceExcludingTax: { value: null },
  lineTotalExcludingTax: { value: null },
};

describe('invoice processing result', () => {
  it('validates the shipped synthetic offline fixture', () => {
    const data: unknown = JSON.parse(
      readFileSync(
        new URL('../../../examples/synthetic-invoices.json', import.meta.url),
        'utf8',
      ),
    );
    expect(
      invoiceProcessingResultSchema
        .array()
        .parse(data)
        .map((result) => result.status),
    ).toEqual(['success', 'needs_review', 'failed']);
  });
  it('accepts complete success without warnings', () => {
    expect(invoiceProcessingResultSchema.parse(success)).toEqual(success);
  });

  it('rejects success with warnings, missing fields or missing lines', () => {
    for (const override of [
      { warnings: [warning] },
      { extractedData: emptyInvoice },
      {
        extractedData: { ...success.extractedData, currency: { value: null } },
      },
      { extractedData: { ...success.extractedData, lines: [] } },
      { extractedData: { ...success.extractedData, lines: [line] } },
    ])
      expect(
        invoiceProcessingResultSchema.safeParse({ ...success, ...override })
          .success,
      ).toBe(false);
    expect(
      invoiceProcessingResultSchema.safeParse({
        ...success,
        status: 'needs_review',
        extractedData: emptyInvoice,
        warnings: [warning],
      }).success,
    ).toBe(true);
  });

  it('accepts a processed invoice requiring review', () => {
    const result = { ...success, status: 'needs_review', warnings: [warning] };
    expect(invoiceProcessingResultSchema.parse(result)).toEqual(result);
  });

  it('accepts failure with a traceable source and technical error', () => {
    const result = {
      ...success,
      status: 'failed',
      extractedData: null,
      processingError: error,
    };
    expect(invoiceProcessingResultSchema.parse(result)).toEqual(result);
  });

  it.each([
    { status: 'failed', extractedData: null, processingError: null },
    { status: 'failed', extractedData: null, processingError: undefined },
    { status: 'failed', processingError: error },
    { extractedData: null },
    { extractedData: undefined },
    { processingError: error },
    { status: 'needs_review', warnings: [] },
    { status: 'needs_review', warnings: [warning], extractedData: null },
    { status: 'needs_review', warnings: [warning], processingError: error },
    { status: 'pending' },
    { source: undefined },
    { warnings: undefined },
    { processedAt: undefined },
  ])('rejects inconsistent or incomplete results: %j', (override) => {
    expect(
      invoiceProcessingResultSchema.safeParse({ ...success, ...override })
        .success,
    ).toBe(false);
  });

  it.each(['', '2026-02-30T12:00:00Z', '2026-09-26', '2026-09-26T12:00:00'])(
    'rejects invalid or timezone-less timestamps: %s',
    (processedAt) => {
      expect(
        invoiceProcessingResultSchema.safeParse({ ...success, processedAt })
          .success,
      ).toBe(false);
    },
  );

  it('accepts datetime offsets', () => {
    expect(
      invoiceProcessingResultSchema.safeParse({
        ...success,
        processedAt: '2026-09-26T14:00:00+02:00',
      }).success,
    ).toBe(true);
  });
});

describe('strict objects at every level', () => {
  it.each([
    [invoiceProcessingResultSchema, success],
    [
      invoiceProcessingResultSchema,
      { ...success, status: 'needs_review', warnings: [warning] },
    ],
    [
      invoiceProcessingResultSchema,
      {
        ...success,
        status: 'failed',
        extractedData: null,
        processingError: error,
      },
    ],
    [invoiceSourceSchema, success.source],
    [extractedInvoiceSchema, emptyInvoice],
    [invoiceLineSchema, line],
    [extractedStringFieldSchema, { value: null }],
    [extractedNumberFieldSchema, { value: null }],
    [extractedDateFieldSchema, { value: null }],
    [extractedCurrencyFieldSchema, { value: null }],
    [extractedFieldSchema, { value: null }],
    [warningSchema, warning],
    [processingErrorSchema, error],
  ] as const)('rejects extra keys (case %#)', (schema, input) => {
    expect(schema.safeParse({ ...input, unexpected: true }).success).toBe(
      false,
    );
  });

  it('rejects unknown nested field keys through the result schema', () => {
    expect(
      invoiceProcessingResultSchema.safeParse({
        ...success,
        extractedData: {
          ...emptyInvoice,
          supplierName: { value: null, confidence: 0.9 },
        },
      }).success,
    ).toBe(false);
  });
});

describe('extracted fields', () => {
  it('preserves taxRatePercent in percentage points', () => {
    const invoice = extractedInvoiceSchema.parse({
      ...emptyInvoice,
      taxRatePercent: { value: 20 },
    });
    expect(invoice.taxRatePercent.value).toBe(20);
  });

  it.each(['', '   ', '\t\n'])(
    'rejects empty extracted strings and evidence: %j',
    (value) => {
      expect(extractedStringFieldSchema.safeParse({ value }).success).toBe(
        false,
      );
      for (const schema of [
        extractedStringFieldSchema,
        extractedNumberFieldSchema,
        extractedDateFieldSchema,
        extractedCurrencyFieldSchema,
      ]) {
        expect(schema.safeParse({ value: null, evidence: value }).success).toBe(
          false,
        );
      }
    },
  );

  it('trims extracted strings and evidence', () => {
    expect(
      extractedStringFieldSchema.parse({
        value: '  supporting value  ',
        evidence: '  OCR text  ',
      }),
    ).toEqual({ value: 'supporting value', evidence: 'OCR text' });
  });

  it.each([undefined, null, 'OCR supporting text'])(
    'accepts optional nullable evidence: %s',
    (evidence) => {
      expect(
        extractedStringFieldSchema.safeParse({ value: null, evidence }).success,
      ).toBe(true);
    },
  );

  it.each([{}, { value: true }, { value: 'text', evidence: 1 }])(
    'rejects malformed fields: %j',
    (input) => {
      expect(extractedFieldSchema.safeParse(input).success).toBe(false);
    },
  );

  it.each([null, 0, 1.25])(
    'accepts nullable non-negative numbers: %s',
    (value) => {
      expect(extractedNumberFieldSchema.safeParse({ value }).success).toBe(
        true,
      );
    },
  );

  it.each([-1, NaN, Infinity, -Infinity, '1'])(
    'rejects invalid numbers without coercion: %s',
    (value) => {
      expect(extractedNumberFieldSchema.safeParse({ value }).success).toBe(
        false,
      );
    },
  );

  it.each([
    'totalExcludingTax',
    'taxRatePercent',
    'taxAmount',
    'totalIncludingTax',
  ])('rejects negative %s', (field) => {
    expect(
      extractedInvoiceSchema.safeParse({
        ...emptyInvoice,
        [field]: { value: -1 },
      }).success,
    ).toBe(false);
  });

  it.each(['quantity', 'unitPriceExcludingTax', 'lineTotalExcludingTax'])(
    'rejects negative line %s',
    (field) => {
      expect(
        invoiceLineSchema.safeParse({ ...line, [field]: { value: -1 } })
          .success,
      ).toBe(false);
    },
  );

  it.each([
    '2025-02-29',
    '2026-02-30',
    '2026-13-01',
    '2026-04-31',
    '26/09/2026',
    '2026-9-26',
    '2026-09-26T00:00:00Z',
  ])('rejects invalid invoice dates: %s', (value) => {
    expect(extractedDateFieldSchema.safeParse({ value }).success).toBe(false);
  });

  it.each([null, '2024-02-29', '2026-09-26'])(
    'accepts valid invoice dates: %s',
    (value) => {
      expect(extractedDateFieldSchema.safeParse({ value }).success).toBe(true);
    },
  );

  it.each([null, 'EUR', 'USD'])(
    'accepts nullable currency codes: %s',
    (value) => {
      expect(extractedCurrencyFieldSchema.parse({ value })).toEqual({ value });
    },
  );

  it.each(['eur', 'EU', 'EURO', '€', 123])(
    'rejects malformed currency codes: %s',
    (value) => {
      expect(extractedCurrencyFieldSchema.safeParse({ value }).success).toBe(
        false,
      );
    },
  );

  it('requires currency explicitly instead of defaulting it', () => {
    expect(extractedCurrencyFieldSchema.safeParse({}).success).toBe(false);
    expect(
      extractedInvoiceSchema.safeParse({ ...emptyInvoice, currency: undefined })
        .success,
    ).toBe(false);
  });
});

describe('warnings, errors, and source metadata', () => {
  it.each(['', '   ', '\t\n'])(
    'rejects empty warning field paths: %j',
    (fieldPath) => {
      expect(warningSchema.safeParse({ ...warning, fieldPath }).success).toBe(
        false,
      );
    },
  );

  it('trims warning field paths', () => {
    expect(
      warningSchema.parse({
        ...warning,
        fieldPath: '  taxRatePercent  ',
      }).fieldPath,
    ).toBe('taxRatePercent');
  });

  it.each(['', '   '])('rejects empty required strings: %j', (value) => {
    expect(invoiceSourceSchema.safeParse({ fileName: value }).success).toBe(
      false,
    );
    expect(
      warningSchema.safeParse({ ...warning, message: value }).success,
    ).toBe(false);
    expect(
      processingErrorSchema.safeParse({ ...error, message: value }).success,
    ).toBe(false);
    expect(
      processingErrorSchema.safeParse({ ...error, code: value }).success,
    ).toBe(false);
  });

  it('preserves the exact source filename', () => {
    expect(
      invoiceSourceSchema.parse({ fileName: ' invoice.pdf' }).fileName,
    ).toBe(' invoice.pdf');
  });

  it('accepts separate warning comparison metadata', () => {
    const input = {
      ...warning,
      fieldPath: 'lines.0.lineTotalExcludingTax',
      expected: 10,
      actual: 9,
    };
    expect(warningSchema.parse(input)).toEqual(input);
  });

  it.each([
    invoiceStatusSchema,
    warningCodeSchema,
    warningSeveritySchema,
    processingStageSchema,
  ])('rejects unsupported enum values (case %#)', (schema) => {
    expect(schema.safeParse('unsupported').success).toBe(false);
    for (const value of schema.options)
      expect(schema.safeParse(value).success).toBe(true);
  });

  it('requires a boolean retryable value', () => {
    expect(
      processingErrorSchema.safeParse({ ...error, retryable: 'false' }).success,
    ).toBe(false);
  });
});
