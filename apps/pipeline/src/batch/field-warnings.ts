import {
  type ExtractedInvoice,
  type Warning,
  warningSchema,
} from '@juwa/shared';

export function buildFieldWarnings(invoice: ExtractedInvoice): Warning[] {
  const warnings: Warning[] = [];
  const fields = {
    supplierName: 'nom du fournisseur',
    invoiceDate: 'date de facture',
    invoiceNumber: 'numéro de facture',
    currency: 'devise',
    totalExcludingTax: 'total HT',
    taxRatePercent: 'taux de TVA',
    taxAmount: 'montant de TVA',
    totalIncludingTax: 'total TTC',
  } as const;
  for (const key of Object.keys(fields) as Array<keyof typeof fields>) {
    if (invoice[key].value === null)
      warnings.push({
        code: 'FIELD_UNREADABLE',
        severity: 'warning',
        fieldPath: key,
        message: `Le champ « ${fields[key]} » est absent, illisible ou incertain. Vérifiez le document.`,
      });
  }
  const lineFields = {
    description: 'description',
    quantity: 'quantité',
    unitPriceExcludingTax: 'prix unitaire HT',
    lineTotalExcludingTax: 'montant HT',
  } as const;
  invoice.lines.forEach((line, index) => {
    for (const key of Object.keys(lineFields) as Array<
      keyof typeof lineFields
    >) {
      if (line[key].value === null)
        warnings.push({
          code: 'FIELD_UNREADABLE',
          severity: 'warning',
          fieldPath: `lines.${index}.${key}`,
          message: `Ligne ${index + 1} : le champ « ${lineFields[key]} » est absent, illisible ou incertain.`,
        });
    }
  });
  if (invoice.lines.length === 0)
    warnings.push({
      code: 'FIELD_MISSING',
      severity: 'warning',
      fieldPath: 'lines',
      message:
        'Aucune ligne de facture n’a pu être extraite. Vérifiez le document.',
    });
  return warningSchema.array().parse(warnings);
}
