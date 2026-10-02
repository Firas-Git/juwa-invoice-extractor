import type { ExtractedInvoice, Warning } from '@juwa/shared';

function normalize(text: string): string {
  return (
    text
      .normalize('NFC')
      // OCR uses Markdown strong emphasis inside descriptions. Remove paired
      // presentation markers only, retaining their text and literal single stars.
      .replace(/\*\*(\S(?:[^*\r\n]*\S)?)\*\*/gu, '$1')
      .replace(/\s+/gu, ' ')
      .trim()
  );
}

/** OCR evidence is not independent evidence of the original page's wording. */
export function conflictsWithNativeLine(
  value: string,
  nativeText: string,
): boolean {
  // Compare only uniquely reference-matched lines and intact ASCII words.
  // Damaged characters are not decoded or used to invent replacement values.
  const reference = value.match(
    /^([A-Za-z][A-Za-z0-9./_-]*\d[A-Za-z0-9./_-]*)(?=\s)/u,
  )?.[1];
  if (!reference) return false;
  const lines = nativeText
    .split('\n')
    .filter((line) => line.trim().startsWith(reference + ' '));
  if (lines.length !== 1) return false;
  const words = (text: string) =>
    (text.match(/\p{L}+/gu) ?? [])
      .filter((word) => /^[A-Za-z]{4,}$/u.test(word))
      .map((word) => word.toLowerCase());
  const nativeWords = new Set(
    words(lines[0]!.slice(lines[0]!.indexOf(reference) + reference.length)),
  );
  if (nativeWords.size === 0) return false;
  return words(value.slice(reference.length)).some(
    (word) => !nativeWords.has(word),
  );
}

export function reviewDescriptions(
  invoice: ExtractedInvoice,
  markdown: string,
  nativeText = '',
): { invoice: ExtractedInvoice; warnings: Warning[] } {
  const reviewed = structuredClone(invoice);
  const warnings: Warning[] = [];
  const source = normalize(markdown);
  reviewed.lines.forEach((line, index) => {
    const { value, evidence } = line.description;
    if (value === null) return; // buildFieldWarnings handles missing values.
    // Evidence is optional. Check the value against OCR directly, without
    // mistaking agreement with OCR for agreement with the original PDF.
    const nativeConflict = conflictsWithNativeLine(value, nativeText);
    if (source.includes(normalize(value)) && !nativeConflict) {
      if (
        typeof evidence === 'string' &&
        !source.includes(normalize(evidence))
      ) {
        line.description.evidence = null;
      }
      return;
    }
    // No supported wording is available; never invent a replacement.
    line.description = { value: null, evidence: null };
    warnings.push({
      code: 'FIELD_UNREADABLE',
      severity: 'warning',
      fieldPath: `lines.${index}.description`,
      message: nativeConflict
        ? `Ligne ${index + 1} : désignation en conflit avec la couche texte pour la même référence produit ; valeur laissée vide. Vérifiez le PDF original.`
        : `Ligne ${index + 1} : désignation non retrouvée dans le texte OCR ; valeur laissée vide. Vérifiez le document.`,
    });
  });
  return { invoice: reviewed, warnings };
}
