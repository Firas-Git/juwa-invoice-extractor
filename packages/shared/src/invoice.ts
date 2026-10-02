import { z } from 'zod';

export const invoiceStatusSchema = z.enum([
  'success',
  'needs_review',
  'failed',
]);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;

// Values are required, but null explicitly represents missing or unreadable data.
const nonEmptyStringSchema = z.string().trim().min(1);
const evidenceSchema = nonEmptyStringSchema.nullable().optional();

export const extractedStringFieldSchema = z.strictObject({
  value: nonEmptyStringSchema.nullable(),
  evidence: evidenceSchema,
});
export type ExtractedStringField = z.infer<typeof extractedStringFieldSchema>;

export const extractedNumberFieldSchema = z.strictObject({
  value: z.number().nonnegative().nullable(),
  evidence: evidenceSchema,
});
export type ExtractedNumberField = z.infer<typeof extractedNumberFieldSchema>;

export const extractedDateFieldSchema = z.strictObject({
  value: z.iso.date().nullable(),
  evidence: evidenceSchema,
});
export type ExtractedDateField = z.infer<typeof extractedDateFieldSchema>;

// EUR appears in the supplied invoices, but must be supported by the source.
// Validate code shape without substituting a currency when it is unreadable.
export const extractedCurrencyFieldSchema = z.strictObject({
  value: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  evidence: evidenceSchema,
});
export type ExtractedCurrencyField = z.infer<
  typeof extractedCurrencyFieldSchema
>;

export const extractedFieldSchema = z.union([
  extractedStringFieldSchema,
  extractedNumberFieldSchema,
]);
export type ExtractedField = z.infer<typeof extractedFieldSchema>;

export const invoiceLineSchema = z.strictObject({
  description: extractedStringFieldSchema,
  quantity: extractedNumberFieldSchema,
  unitPriceExcludingTax: extractedNumberFieldSchema,
  lineTotalExcludingTax: extractedNumberFieldSchema,
});
export type InvoiceLine = z.infer<typeof invoiceLineSchema>;

export const extractedInvoiceSchema = z.strictObject({
  supplierName: extractedStringFieldSchema,
  invoiceDate: extractedDateFieldSchema,
  invoiceNumber: extractedStringFieldSchema,
  currency: extractedCurrencyFieldSchema,
  lines: z.array(invoiceLineSchema),
  totalExcludingTax: extractedNumberFieldSchema,
  // Percentage points: 20 represents 20%, not 0.20.
  taxRatePercent: extractedNumberFieldSchema,
  taxAmount: extractedNumberFieldSchema,
  totalIncludingTax: extractedNumberFieldSchema,
});
export type ExtractedInvoice = z.infer<typeof extractedInvoiceSchema>;

export const warningCodeSchema = z.enum([
  'FIELD_UNREADABLE',
  'FIELD_MISSING',
  'LINE_TOTAL_MISMATCH',
  'SUBTOTAL_MISMATCH',
  'TAX_MISMATCH',
  'TOTAL_MISMATCH',
  'OCR_LOW_QUALITY',
]);
export type WarningCode = z.infer<typeof warningCodeSchema>;

export const warningSeveritySchema = z.enum(['info', 'warning', 'error']);
export type WarningSeverity = z.infer<typeof warningSeveritySchema>;

export const warningSchema = z.strictObject({
  code: warningCodeSchema,
  severity: warningSeveritySchema,
  message: nonEmptyStringSchema,
  fieldPath: nonEmptyStringSchema.optional(),
  expected: z.number().optional(),
  actual: z.number().optional(),
});
export type Warning = z.infer<typeof warningSchema>;

export const processingStageSchema = z.enum([
  'file',
  'ocr',
  'llm',
  'schema',
  'unknown',
]);
export type ProcessingStage = z.infer<typeof processingStageSchema>;

export const processingErrorSchema = z.strictObject({
  stage: processingStageSchema,
  code: nonEmptyStringSchema,
  message: nonEmptyStringSchema,
  retryable: z.boolean(),
});
export type ProcessingError = z.infer<typeof processingErrorSchema>;

export const invoiceSourceSchema = z.strictObject({
  // Validate without trimming: preserve the actual filename for traceability.
  fileName: z.string().refine((value) => value.trim().length > 0, {
    message: 'Source filename must not be empty',
  }),
});
export type InvoiceSource = z.infer<typeof invoiceSourceSchema>;

const resultShape = {
  source: invoiceSourceSchema,
  warnings: z.array(warningSchema),
  processedAt: z.iso.datetime({ offset: true }),
};

// A result retains its source even when extraction fails. The pipeline
// must emit one result per input PDF; a single-result schema cannot enforce that.
export const invoiceProcessingResultSchema = z
  .discriminatedUnion('status', [
    z.strictObject({
      ...resultShape,
      status: z.literal(invoiceStatusSchema.enum.success),
      warnings: z.array(warningSchema).length(0),
      extractedData: extractedInvoiceSchema,
      processingError: z.null(),
    }),
    z.strictObject({
      ...resultShape,
      status: z.literal(invoiceStatusSchema.enum.needs_review),
      extractedData: extractedInvoiceSchema,
      warnings: z.array(warningSchema).min(1),
      processingError: z.null(),
    }),
    z.strictObject({
      ...resultShape,
      status: z.literal(invoiceStatusSchema.enum.failed),
      extractedData: z.null(),
      processingError: processingErrorSchema,
    }),
  ])
  .superRefine((result, ctx) => {
    if (result.status !== 'success') return;
    const invoice = result.extractedData;
    const missing = Object.entries(invoice).some(
      ([key, field]) =>
        key !== 'lines' && 'value' in field && field.value === null,
    );
    const incompleteLines =
      invoice.lines.length === 0 ||
      invoice.lines.some((line) =>
        Object.values(line).some((field) => field.value === null),
      );
    if (missing || incompleteLines) {
      ctx.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'Incomplete invoices require review.',
      });
    }
  });
export type InvoiceProcessingResult = z.infer<
  typeof invoiceProcessingResultSchema
>;
