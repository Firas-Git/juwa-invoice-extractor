import type {
  ExtractedField,
  ExtractedInvoice,
  InvoiceProcessingResult,
  Warning,
} from '@juwa/shared';
import { statusLabels } from './Overview.js';
import {
  formatDate,
  formatMoney,
  formatNumber,
  formatPercent,
} from './format.js';

export function FieldValue({
  field,
  format,
}: {
  field: ExtractedField;
  format?: (value: string | number) => string;
}) {
  return (
    <div>
      {field.value === null ? (
        <span className="uncertain">
          <span aria-hidden="true">! </span>À vérifier
        </span>
      ) : (
        <span>{format ? format(field.value) : String(field.value)}</span>
      )}
      {field.evidence && (
        <small className="evidence">
          Texte source : <q>{field.evidence}</q>
        </small>
      )}
    </div>
  );
}
const labels: Record<string, string> = {
  supplierName: 'Fournisseur',
  invoiceNumber: 'Numéro de facture',
  invoiceDate: 'Date',
  currency: 'Devise',
  totalExcludingTax: 'Total HT',
  taxRatePercent: 'Taux de TVA',
  taxAmount: 'Montant de TVA',
  totalIncludingTax: 'Total TTC',
  lines: 'Lignes de facture',
  description: 'Désignation',
  quantity: 'Quantité',
  unitPriceExcludingTax: 'Prix unitaire HT',
  lineTotalExcludingTax: 'Total de ligne HT',
};
function fieldLabel(path: string): string {
  const parts = path.split('.');
  if (parts[0] === 'lines' && parts[1] && /^\d+$/.test(parts[1]))
    return (
      'Ligne ' +
      (Number(parts[1]) + 1) +
      ' · ' +
      (labels[parts[2] ?? ''] ?? 'Champ à vérifier')
    );
  return labels[parts[0] ?? ''] ?? 'Champ à vérifier';
}
export function WarningPanel({ warnings }: { warnings: Warning[] }) {
  if (!warnings.length) return null;
  return (
    <section className="warnings" aria-label="Points à vérifier">
      <h3>Points à vérifier ({warnings.length})</h3>
      <ul>
        {warnings.map((warning, index) => (
          <li key={index}>
            <strong>
              {warning.fieldPath ? fieldLabel(warning.fieldPath) : 'Document'} ·{' '}
              {warning.severity === 'error'
                ? 'Incohérence'
                : warning.severity === 'info'
                  ? 'Information'
                  : 'À vérifier'}
            </strong>
            <p>{warning.message}</p>
            {(warning.expected !== undefined ||
              warning.actual !== undefined) && (
              <p className="comparison">
                {warning.expected !== undefined && (
                  <span>Attendu : {formatNumber(warning.expected)}</span>
                )}
                {warning.actual !== undefined && (
                  <span>Affiché : {formatNumber(warning.actual)}</span>
                )}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
export function InvoiceDetails({
  invoice,
  warnings,
}: {
  invoice: ExtractedInvoice;
  warnings: Warning[];
}) {
  const money = (v: string | number) =>
    formatMoney(Number(v), invoice.currency.value);
  const fields = [
    ['Fournisseur', invoice.supplierName, undefined],
    ['Numéro de facture', invoice.invoiceNumber, undefined],
    [
      'Date',
      invoice.invoiceDate,
      (v: string | number) => formatDate(String(v)),
    ],
    ['Devise', invoice.currency, undefined],
    ['Total HT', invoice.totalExcludingTax, money],
    [
      'Taux de TVA',
      invoice.taxRatePercent,
      (v: string | number) => formatPercent(Number(v)),
    ],
    ['Montant de TVA', invoice.taxAmount, money],
    ['Total TTC', invoice.totalIncludingTax, money],
  ] as const;
  return (
    <div className="invoice-details">
      <WarningPanel warnings={warnings} />
      <h3>Informations de la facture</h3>
      <dl className="fields">
        {fields.map(([label, field, format]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <FieldValue field={field} {...(format ? { format } : {})} />
            </dd>
          </div>
        ))}
      </dl>
      <h3>Lignes de facture</h3>
      {invoice.lines.length === 0 ? (
        <p className="uncertain">À vérifier : aucune ligne disponible.</p>
      ) : (
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Lignes de facture, tableau défilant"
        >
          <table>
            <caption className="sr-only">Détail des lignes de facture</caption>
            <thead>
              <tr>
                {[
                  'Désignation',
                  'Quantité',
                  'Prix unitaire HT',
                  'Total de ligne HT',
                ].map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line, index) => (
                <tr key={index}>
                  <td>
                    <FieldValue field={line.description} />
                  </td>
                  <td>
                    <FieldValue
                      field={line.quantity}
                      format={(v) => formatNumber(Number(v))}
                    />
                  </td>
                  <td>
                    <FieldValue
                      field={line.unitPriceExcludingTax}
                      format={money}
                    />
                  </td>
                  <td>
                    <FieldValue
                      field={line.lineTotalExcludingTax}
                      format={money}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
export function InvoiceCard({ result }: { result: InvoiceProcessingResult }) {
  const data = result.extractedData;
  const summary = (
    <div className="card-summary">
      <div>
        <h3>{data?.supplierName.value ?? 'Fournisseur non déterminé'}</h3>
        <p>
          {data?.invoiceNumber.value ?? 'Numéro non déterminé'} ·{' '}
          {data?.invoiceDate.value
            ? formatDate(data.invoiceDate.value)
            : 'Date non déterminée'}
        </p>
        <small className="source">PDF source : {result.source.fileName}</small>
      </div>
      <div className="card-status">
        <strong>
          {data && data.totalIncludingTax.value !== null
            ? formatMoney(data.totalIncludingTax.value, data.currency.value)
            : 'Montant non déterminé'}
        </strong>
        <span className={'badge ' + result.status}>
          {statusLabels[result.status]}
        </span>
        {result.warnings.length > 0 && (
          <span className="warning-count">
            {result.warnings.length} point(s) à vérifier
          </span>
        )}
      </div>
    </div>
  );
  if (result.status === 'failed')
    return (
      <article className="invoice-card failed-card">
        {summary}
        <p className="failure">
          Traitement impossible : {result.processingError.message}
        </p>
      </article>
    );
  return (
    <details className="invoice-card">
      <summary>
        {summary}
        <span className="expand-label">Afficher / masquer les détails</span>
      </summary>
      <InvoiceDetails
        invoice={result.extractedData}
        warnings={result.warnings}
      />
    </details>
  );
}
