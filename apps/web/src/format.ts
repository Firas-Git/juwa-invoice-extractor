export function formatDate(value: string): string {
  const date = new Date(value + 'T00:00:00Z');
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC' }).format(date);
}
export function formatMoney(value: number, currency: string | null): string {
  if (currency && /^[A-Z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat('fr-FR', {
        style: 'currency',
        currency,
      }).format(value);
    } catch {
      /* Keep the amount without inventing a currency. */
    }
  }
  return (
    new Intl.NumberFormat('fr-FR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value) + ' (devise non déterminée)'
  );
}
export const formatPercent = (value: number): string =>
  new Intl.NumberFormat('fr-FR', {
    style: 'percent',
    maximumFractionDigits: 4,
  }).format(value / 100);
export const formatNumber = (value: number): string =>
  new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 }).format(value);
