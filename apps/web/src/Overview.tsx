import type { InvoiceProcessingResult, InvoiceStatus } from '@juwa/shared';
export type Filter = 'all' | InvoiceStatus;
export const statusLabels = {
  success: 'Sans alerte automatique',
  needs_review: 'À vérifier',
  failed: 'En échec',
};
const categories = [
  { key: 'all', title: 'Total', filter: 'Toutes' },
  {
    key: 'success',
    title: 'Sans alerte automatique',
    filter: 'Sans alerte automatique',
  },
  { key: 'needs_review', title: 'À vérifier', filter: 'À vérifier' },
  { key: 'failed', title: 'En échec', filter: 'En échec' },
] as const;
export function counts(
  results: InvoiceProcessingResult[],
): Record<Filter, number> {
  return {
    all: results.length,
    success: results.filter((r) => r.status === 'success').length,
    needs_review: results.filter((r) => r.status === 'needs_review').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
}
export function SummaryCards({ totals }: { totals: Record<Filter, number> }) {
  return (
    <section className="summary" aria-label="Résumé des factures">
      {categories.map((item) => (
        <div className={'metric ' + item.key} key={item.key}>
          <span>{item.title}</span>
          <strong aria-label={item.title + ' : ' + totals[item.key]}>
            {totals[item.key]}
          </strong>
        </div>
      ))}
    </section>
  );
}
export function StatusFilters({
  totals,
  selected,
  onChange,
}: {
  totals: Record<Filter, number>;
  selected: Filter;
  onChange: (filter: Filter) => void;
}) {
  return (
    <nav className="filters" aria-label="Filtrer les factures">
      {categories.map((item) => (
        <button
          key={item.key}
          aria-pressed={selected === item.key}
          onClick={() => onChange(item.key)}
        >
          {item.filter} <span>{totals[item.key]}</span>
        </button>
      ))}
    </nav>
  );
}
