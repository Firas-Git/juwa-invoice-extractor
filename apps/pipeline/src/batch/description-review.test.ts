import { describe, expect, it } from 'vitest';
import { processInvoicePdf } from './process-folder.js';
import type { ExtractedInvoice } from '@juwa/shared';

function invoice(value: string | null, evidence?: string): ExtractedInvoice {
  return {
    supplierName: { value: 'Synthetic supplier' },
    invoiceDate: { value: '2026-01-01' },
    invoiceNumber: { value: 'SYNTH-1' },
    currency: { value: 'EUR' },
    lines: [
      {
        description: { value, evidence },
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

async function run(
  data: ExtractedInvoice,
  markdown: string,
  nativeText?: string,
) {
  return processInvoicePdf('synthetic.pdf', 'synthetic.pdf', {
    ocr: async () => ({
      ...(nativeText !== undefined ? { nativeText } : {}),
      sourceFileName: 'synthetic.pdf',
      model: 'synthetic',
      pages: [{ index: 0, markdown }],
      combinedMarkdown: markdown,
      processedAt: '2026-01-01T00:00:00Z',
    }),
    extract: async () => data,
  });
}

describe('description review through the pipeline (no network)', () => {
  it('nulls wording conflicting with the same product reference in a corrupted native layer', async () => {
    const data = invoice('TEST-42 seated valve', 'TEST-42 seated valve');
    const result = await run(
      data,
      'TEST-42 seated valve',
      'TEST-42 sealed valve â■■ QtÃ© 3',
    );
    expect(result.status).toBe('needs_review');
    expect(result.extractedData?.lines[0]?.description).toEqual({
      value: null,
      evidence: null,
    });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      code: 'FIELD_UNREADABLE',
      fieldPath: 'lines.0.description',
    });
    expect(data.lines[0]?.description.value).toBe('TEST-42 seated valve');
    expect(result.extractedData?.totalIncludingTax.value).toBe(12);
  });
  it.each([
    'TEST-42 sealed valve â■■ QtÃ© 3',
    '',
    'Another document without a matching reference',
    'TEST-42 sealed valve\nTEST-42 seated valve',
  ])(
    'does not invent a conflict without unique contradicting evidence (%s)',
    async (native) => {
      const result = await run(
        invoice('TEST-42 sealed valve'),
        'TEST-42 sealed valve',
        native,
      );
      expect(result.status).toBe('success');
      expect(result.warnings).toEqual([]);
    },
  );
  it('ignores paired OCR bold markers without losing qualifiers or accepting changed wording', async () => {
    const markdown = '**SYNTH-7 valve** rated 12 V';
    const supported = await run(
      invoice('SYNTH-7 valve rated 12 V', markdown),
      markdown,
    );
    expect(supported.status).toBe('success');
    expect(supported.warnings).toEqual([]);
    expect(supported.extractedData?.lines[0]?.description.value).toBe(
      'SYNTH-7 valve rated 12 V',
    );
    const unsupported = await run(
      invoice('SYNTH-7 valve rated 24 V', markdown),
      markdown,
    );
    expect(unsupported.status).toBe('needs_review');
    expect(unsupported.extractedData?.lines[0]?.description.value).toBeNull();
    expect(unsupported.warnings[0]?.code).toBe('FIELD_UNREADABLE');
  });

  it('does not strip literal single asterisks from product wording', async () => {
    const result = await run(invoice('SYNTH AB', 'SYNTH A*B'), 'SYNTH A*B');
    expect(result.extractedData?.lines[0]?.description.value).toBeNull();
  });
  it('documents that matching incorrect OCR cannot establish original-page accuracy', async () => {
    // Synthetic original page says "sealed valve". Both OCR and LLM say
    // "seated valve". Agreement between them is not independent verification.
    const originalPageText = 'SYNTH-7 sealed valve';
    const wrongOcr = 'SYNTH-7 seated valve';
    expect(wrongOcr).not.toBe(originalPageText);
    const data = invoice(wrongOcr, wrongOcr);
    const result = await run(data, wrongOcr);
    expect(result.status).toBe('success');
    expect(result.extractedData?.lines[0]?.description.value).toBe(wrongOcr);
    expect(result.warnings).toEqual([]);
    expect(data.lines[0]?.description.value).toBe(wrongOcr);
  });

  it.each([
    ['invented replacement', 'SYNTH-7 seated valve'],
    ['unsupported wording', 'fabricated evidence'],
    ['unsupported wording', undefined],
  ])(
    'nulls unsupported wording or evidence instead of guessing (%s)',
    async (value, evidence) => {
      const data = invoice(value, evidence);
      const result = await run(data, 'SYNTH-7 seated valve');
      expect(result.status).toBe('needs_review');
      expect(result.extractedData?.lines[0]?.description).toEqual({
        value: null,
        evidence: null,
      });
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          code: 'FIELD_UNREADABLE',
          fieldPath: 'lines.0.description',
        }),
      );
      expect(data.lines[0]?.description.value).toBe(value);
    },
  );

  it('accepts whitespace normalization without flagging a populated description', async () => {
    const result = await run(
      invoice('SYNTH-7 valve', 'SYNTH-7\nvalve'),
      'SYNTH-7   valve',
    );
    expect(result.extractedData?.lines[0]?.description.value).toBe(
      'SYNTH-7 valve',
    );
    expect(result.status).toBe('success');
    expect(result.warnings).toEqual([]);
  });

  it.each([undefined, 'SYNTH-7', 'fabricated evidence'])(
    'does not require optional evidence when the value occurs in OCR (%s)',
    async (evidence) => {
      const result = await run(
        invoice('SYNTH-7 valve', evidence),
        'SYNTH-7 valve',
      );
      expect(result.status).toBe('success');
      expect(result.warnings).toEqual([]);
      expect(result.extractedData?.lines[0]?.description.value).toBe(
        'SYNTH-7 valve',
      );
      if (evidence === 'fabricated evidence')
        expect(result.extractedData?.lines[0]?.description.evidence).toBeNull();
    },
  );

  it('keeps an already uncertain description null with a field warning', async () => {
    const result = await run(invoice(null), 'Unreadable synthetic line');
    expect(result.extractedData?.lines[0]?.description.value).toBeNull();
    expect(result.warnings.map((warning) => warning.code)).toEqual([
      'FIELD_UNREADABLE',
    ]);
  });
});
