import {
  warningSchema,
  type ExtractedInvoice,
  type Warning,
} from '@juwa/shared';

export interface AccountingValidationOptions {
  toleranceCents?: number;
}

export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

/** Compare displayed amounts without replacing extracted values. */
export function validateAccountingConsistency(
  invoice: ExtractedInvoice,
  options: AccountingValidationOptions = {},
): Warning[] {
  const toleranceCents = options.toleranceCents ?? 1;
  if (!Number.isSafeInteger(toleranceCents) || toleranceCents < 0) {
    throw new RangeError('toleranceCents must be a non-negative safe integer');
  }

  const warnings: Warning[] = [];
  function compare(
    code: Warning['code'],
    fieldPath: string,
    expectedCents: number,
    actualCents: number,
    message: string,
  ): void {
    if (Math.abs(expectedCents - actualCents) > toleranceCents) {
      warnings.push({
        code,
        severity: 'error',
        message,
        fieldPath,
        expected: fromCents(expectedCents),
        actual: fromCents(actualCents),
      });
    }
  }

  invoice.lines.forEach((line, index) => {
    const quantity = line.quantity.value;
    const unitPrice = line.unitPriceExcludingTax.value;
    const lineTotal = line.lineTotalExcludingTax.value;
    if (quantity !== null && unitPrice !== null && lineTotal !== null) {
      // Round the product once, retaining decimal quantities and unit prices.
      compare(
        'LINE_TOTAL_MISMATCH',
        `lines.${index}.lineTotalExcludingTax`,
        toCents(quantity * unitPrice),
        toCents(lineTotal),
        `Ligne ${index + 1} : le montant HT affiché ne correspond pas à la quantité multipliée par le prix unitaire HT.`,
      );
    }
  });

  const subtotal = invoice.totalExcludingTax.value;
  const rate = invoice.taxRatePercent.value;
  const tax = invoice.taxAmount.value;
  const total = invoice.totalIncludingTax.value;
  const displayedLineTotals = invoice.lines.map(
    (line) => line.lineTotalExcludingTax.value,
  );
  if (
    subtotal !== null &&
    displayedLineTotals.length > 0 &&
    displayedLineTotals.every((value) => value !== null)
  ) {
    compare(
      'SUBTOTAL_MISMATCH',
      'totalExcludingTax',
      displayedLineTotals.reduce((sum, value) => sum + toCents(value), 0),
      toCents(subtotal),
      'Le total HT affiché ne correspond pas à la somme des montants HT affichés sur les lignes.',
    );
  }

  if (subtotal !== null && rate !== null && tax !== null) {
    compare(
      'TAX_MISMATCH',
      'taxAmount',
      toCents((subtotal * rate) / 100),
      toCents(tax),
      'Le montant de TVA affiché ne correspond pas au taux de TVA appliqué au total HT affiché.',
    );
  }

  if (subtotal !== null && tax !== null && total !== null) {
    compare(
      'TOTAL_MISMATCH',
      'totalIncludingTax',
      toCents(subtotal) + toCents(tax),
      toCents(total),
      'Le total TTC affiché ne correspond pas à la somme du total HT et du montant de TVA affichés.',
    );
  }

  return warningSchema.array().parse(warnings);
}
