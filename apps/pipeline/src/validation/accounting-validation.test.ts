import { describe, expect, it } from 'vitest';
import {
  type ExtractedInvoice,
  type InvoiceLine,
  warningSchema,
} from '@juwa/shared';
import {
  fromCents,
  toCents,
  validateAccountingConsistency,
} from './accounting-validation.js';

function line(
  quantity: number | null,
  price: number | null,
  total: number | null,
): InvoiceLine {
  return {
    description: { value: null },
    quantity: { value: quantity },
    unitPriceExcludingTax: { value: price },
    lineTotalExcludingTax: { value: total },
  };
}

function invoice(overrides: Partial<ExtractedInvoice> = {}): ExtractedInvoice {
  return {
    supplierName: { value: null },
    invoiceDate: { value: null },
    invoiceNumber: { value: null },
    currency: { value: null },
    lines: [],
    totalExcludingTax: { value: null },
    taxRatePercent: { value: null },
    taxAmount: { value: null },
    totalIncludingTax: { value: null },
    ...overrides,
  };
}

function botanica(): ExtractedInvoice {
  return invoice({
    supplierName: { value: 'Studio Botanica' },
    lines: [
      line(1, 320, 320),
      line(4, 95, 285),
      line(1, 140, 140),
      line(3, 60, 180),
    ],
    totalExcludingTax: { value: 1040 },
    taxRatePercent: { value: 20 },
    taxAmount: { value: 208 },
    totalIncludingTax: { value: 1248 },
  });
}

describe('accounting consistency', () => {
  it('accepts Méca-Précision with five consistent lines', () => {
    const input = invoice({
      supplierName: { value: 'Méca-Précision' },
      lines: [
        line(4, 486, 1944),
        line(12, 38.5, 462),
        line(6, 152, 912),
        line(1, 290, 290),
        line(1, 145, 145),
      ],
      totalExcludingTax: { value: 3753 },
      taxRatePercent: { value: 20 },
      taxAmount: { value: 750.6 },
      totalIncludingTax: { value: 4503.6 },
    });
    expect(validateAccountingConsistency(input)).toEqual([]);
  });

  it('reports only the two displayed inconsistencies in Studio Botanica', () => {
    const warnings = validateAccountingConsistency(botanica());
    expect(warnings).toEqual([
      {
        code: 'LINE_TOTAL_MISMATCH',
        severity: 'error',
        message: expect.stringContaining('Ligne 2'),
        fieldPath: 'lines.1.lineTotalExcludingTax',
        expected: 380,
        actual: 285,
      },
      {
        code: 'SUBTOTAL_MISMATCH',
        severity: 'error',
        message: expect.stringContaining('total HT'),
        fieldPath: 'totalExcludingTax',
        expected: 925,
        actual: 1040,
      },
    ]);
    expect(warningSchema.array().parse(warnings)).toEqual(warnings);
  });

  it('accepts Scan 2009 tax rounding', () => {
    expect(
      validateAccountingConsistency(
        invoice({
          totalExcludingTax: { value: 338.95 },
          taxRatePercent: { value: 19.6 },
          taxAmount: { value: 66.43 },
          totalIncludingTax: { value: 405.38 },
        }),
      ),
    ).toEqual([]);
  });

  it('skips all checks for null values and an empty line array', () => {
    expect(validateAccountingConsistency(invoice())).toEqual([]);
    expect(
      validateAccountingConsistency(
        invoice({ totalExcludingTax: { value: 100 } }),
      ),
    ).toEqual([]);
  });

  it.each([line(null, 10, 999), line(2, null, 999), line(2, 10, null)])(
    'skips a line with a missing required operand: %j',
    (incomplete) => {
      expect(
        validateAccountingConsistency(invoice({ lines: [incomplete] })),
      ).toEqual([]);
    },
  );

  it('does not sum an incomplete set of displayed line totals', () => {
    expect(
      validateAccountingConsistency(
        invoice({
          lines: [line(1, 100, 100), line(2, 10, null)],
          totalExcludingTax: { value: 500 },
        }),
      ),
    ).toEqual([]);
  });

  it('can sum displayed totals even when quantity and unit price are unreadable', () => {
    expect(
      validateAccountingConsistency(
        invoice({
          lines: [line(null, null, 100)],
          totalExcludingTax: { value: 200 },
        }),
      ),
    ).toEqual([
      expect.objectContaining({
        code: 'SUBTOTAL_MISMATCH',
        expected: 100,
        actual: 200,
      }),
    ]);
  });

  it.each(['totalExcludingTax', 'taxRatePercent', 'taxAmount'] as const)(
    'skips tax when %s is null',
    (field) => {
      expect(
        validateAccountingConsistency(
          invoice({
            totalExcludingTax: { value: 100 },
            taxRatePercent: { value: 20 },
            taxAmount: { value: 99 },
            [field]: { value: null },
          }),
        ),
      ).toEqual([]);
    },
  );

  it.each(['totalExcludingTax', 'taxAmount', 'totalIncludingTax'] as const)(
    'skips total when %s is null',
    (field) => {
      expect(
        validateAccountingConsistency(
          invoice({
            totalExcludingTax: { value: 100 },
            taxAmount: { value: 20 },
            totalIncludingTax: { value: 999 },
            [field]: { value: null },
          }),
        ),
      ).toEqual([]);
    },
  );

  it('rounds decimal quantity products once', () => {
    expect(
      validateAccountingConsistency(
        invoice({ lines: [line(1.5, 10.01, 15.02)] }),
        { toleranceCents: 0 },
      ),
    ).toEqual([]);
  });

  it('checks zero values rather than treating them as missing', () => {
    expect(
      validateAccountingConsistency(invoice({ lines: [line(0, 10, 1)] })),
    ).toEqual([expect.objectContaining({ expected: 0, actual: 1 })]);
  });

  const cases = [
    {
      code: 'LINE_TOTAL_MISMATCH',
      expected: 100,
      make: (actual: number) => invoice({ lines: [line(2, 50, actual)] }),
    },
    {
      code: 'SUBTOTAL_MISMATCH',
      expected: 100,
      make: (actual: number) =>
        invoice({
          lines: [line(null, null, 100)],
          totalExcludingTax: { value: actual },
        }),
    },
    {
      code: 'TAX_MISMATCH',
      expected: 20,
      make: (actual: number) =>
        invoice({
          totalExcludingTax: { value: 100 },
          taxRatePercent: { value: 20 },
          taxAmount: { value: actual },
        }),
    },
    {
      code: 'TOTAL_MISMATCH',
      expected: 120,
      make: (actual: number) =>
        invoice({
          totalExcludingTax: { value: 100 },
          taxAmount: { value: 20 },
          totalIncludingTax: { value: actual },
        }),
    },
  ];

  describe.each(cases)('$code tolerance', ({ code, expected, make }) => {
    it.each([-1, 0, 1])('accepts a difference of %i cent', (difference) => {
      expect(
        validateAccountingConsistency(make(expected + difference / 100)),
      ).toEqual([]);
    });
    it.each([-2, 2])('reports a difference of %i cents', (difference) => {
      const actual = expected + difference / 100;
      expect(validateAccountingConsistency(make(actual))).toEqual([
        expect.objectContaining({ code, severity: 'error', expected, actual }),
      ]);
    });
    it('accepts custom tolerance and supports exact comparisons', () => {
      expect(
        validateAccountingConsistency(make(expected + 0.02), {
          toleranceCents: 2,
        }),
      ).toEqual([]);
      expect(
        validateAccountingConsistency(make(expected + 0.01), {
          toleranceCents: 0,
        }),
      ).toHaveLength(1);
    });
  });

  it.each([-1, 0.5, NaN, Infinity])(
    'rejects invalid tolerance: %s',
    (toleranceCents) => {
      expect(() =>
        validateAccountingConsistency(invoice(), { toleranceCents }),
      ).toThrow(RangeError);
    },
  );

  it('does not mutate invoice values or evidence', () => {
    const input = botanica();
    input.lines[1]!.lineTotalExcludingTax.evidence = '285,00';
    const before = structuredClone(input);
    validateAccountingConsistency(input);
    expect(input).toEqual(before);
  });
});

describe('cent conversion', () => {
  it('rounds amounts and converts cents back to monetary units', () => {
    expect(toCents(66.4342)).toBe(6643);
    expect(toCents(1.236)).toBe(124);
    expect(fromCents(6643)).toBe(66.43);
    expect(toCents(0)).toBe(0);
  });
});
