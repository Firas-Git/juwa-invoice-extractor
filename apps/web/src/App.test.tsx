// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { InvoiceProcessingResult, ExtractedInvoice } from '@juwa/shared';
import { App } from './App.js';
import { formatDate, formatMoney, formatPercent } from './format.js';

afterEach(cleanup);
function data(): ExtractedInvoice {
  return {
    supplierName: {
      value: 'Fournisseur test',
      evidence: 'Extrait fournisseur',
    },
    invoiceNumber: { value: 'TEST-1' },
    invoiceDate: { value: '2026-01-02' },
    currency: { value: 'EUR' },
    lines: [
      {
        description: { value: 'Article test' },
        quantity: { value: 0 },
        unitPriceExcludingTax: { value: 0 },
        lineTotalExcludingTax: { value: 0 },
      },
    ],
    totalExcludingTax: { value: 0 },
    taxRatePercent: { value: 20 },
    taxAmount: { value: 0 },
    totalIncludingTax: { value: 0 },
  };
}
function results(): InvoiceProcessingResult[] {
  const common = {
    source: { fileName: 'validee.pdf' },
    processedAt: '2026-01-01T00:00:00Z',
  };
  return [
    {
      ...common,
      status: 'success',
      extractedData: data(),
      warnings: [],
      processingError: null,
    },
    {
      ...common,
      source: { fileName: 'revision.pdf' },
      status: 'needs_review',
      extractedData: { ...data(), supplierName: { value: null } },
      warnings: [
        {
          code: 'TOTAL_MISMATCH',
          severity: 'error',
          message: 'Le total est incohérent.',
          fieldPath: 'totalIncludingTax',
          expected: 10,
          actual: 0,
        },
      ],
      processingError: null,
    },
    {
      ...common,
      source: { fileName: 'echec.pdf' },
      status: 'failed',
      extractedData: null,
      warnings: [],
      processingError: {
        stage: 'ocr',
        code: 'OCR_API_ERROR',
        message: 'Le document ne peut pas être lu. <script>danger</script>',
        retryable: false,
      },
    },
  ];
}
function file(text: string, name = 'invoices.json'): File {
  const value = new File([text], name, { type: 'application/json' });
  Object.defineProperty(value, 'text', { value: async () => text });
  return value;
}
function upload(text: string, name?: string) {
  fireEvent.change(screen.getByLabelText('Choisir un fichier JSON'), {
    target: { files: [file(text, name)] },
  });
}
async function loaded(value: unknown = results()) {
  upload(JSON.stringify(value));
  await screen.findByText(/Fichier chargé/);
}
it('imports and displays a null description with an explicit warning', async () => {
  render(<App />);
  const result: InvoiceProcessingResult = {
    ...results()[0]!,
    status: 'needs_review',
    extractedData: data(),
    processingError: null,
    warnings: [
      {
        code: 'FIELD_UNREADABLE',
        severity: 'warning',
        fieldPath: 'lines.0.description',
        message: 'Comparez la désignation OCR à la page originale.',
      },
    ],
  };
  result.extractedData.lines[0]!.description = { value: null };
  await loaded([result]);
  expandFirst();
  expect(
    screen.getByText('Comparez la désignation OCR à la page originale.'),
  ).toBeDefined();
  expect(screen.getByLabelText('À vérifier : 1')).toBeDefined();
  expect(screen.getByLabelText('Sans alerte automatique : 0')).toBeDefined();
});
function expandFirst() {
  const summary = document.querySelector('summary');
  if (!summary) throw new Error('Missing summary');
  fireEvent.click(summary);
}

describe('accountant review', () => {
  it('shows the initial upload state', () => {
    render(<App />);
    expect(
      screen.getByRole('heading', {
        name: 'Contrôle des factures fournisseurs',
      }),
    ).toBeTruthy();
    expect(screen.getByLabelText('Choisir un fichier JSON')).toBeTruthy();
    expect(screen.queryByLabelText('Résumé des factures')).toBeNull();
  });
  it('loads valid JSON and shows summary counts', async () => {
    render(<App />);
    await loaded();
    const summary = within(screen.getByLabelText('Résumé des factures'));
    for (const label of [
      'Total : 3',
      'Sans alerte automatique : 1',
      'À vérifier : 1',
      'En échec : 1',
    ])
      expect(summary.getByLabelText(label)).toBeTruthy();
  });
  it('reports invalid JSON', async () => {
    render(<App />);
    upload('broken');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'JSON valide',
    );
  });
  it('reports invalid result structure', async () => {
    render(<App />);
    upload('[{}]');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'format attendu',
    );
  });
  it.each(['warning', 'null', 'empty lines'])(
    'rejects inconsistent success on import: %s',
    async (kind) => {
      render(<App />);
      const input = results()[0]!;
      if (input.status !== 'success')
        throw new Error('Expected success fixture');
      if (kind === 'warning')
        input.warnings = [
          {
            code: 'FIELD_MISSING',
            severity: 'warning',
            message: 'Missing field',
          },
        ];
      if (kind === 'null') input.extractedData.supplierName.value = null;
      if (kind === 'empty lines') input.extractedData.lines = [];
      upload(JSON.stringify([input]));
      expect((await screen.findByRole('alert')).textContent).toContain(
        'format attendu',
      );
      expect(screen.queryByLabelText('Résumé des factures')).toBeNull();
    },
  );

  it('filters by status', async () => {
    render(<App />);
    await loaded();
    expect(screen.getByText('3 factures affichées')).toBeTruthy();
    expect(
      screen.getByText('Fichier chargé : invoices.json · 3 factures'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'En échec 1' }));
    expect(screen.getByText('PDF source : echec.pdf')).toBeTruthy();
    expect(screen.queryByText('PDF source : validee.pdf')).toBeNull();
    expect(screen.getByText('1 facture affichée')).toBeTruthy();
    upload(JSON.stringify([results()[0]]));
    expect(
      await screen.findByText('Fichier chargé : invoices.json · 1 facture'),
    ).toBeTruthy();
    expect(screen.getByText('1 facture affichée')).toBeTruthy();
    upload('[]');
    expect(
      await screen.findByText('Fichier chargé : invoices.json · 0 factures'),
    ).toBeTruthy();
    expect(screen.getByText('0 factures affichées')).toBeTruthy();
  });
  it('shows null fields, warnings, comparisons and readable field labels', async () => {
    render(<App />);
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'À vérifier 1' }));
    expandFirst();
    expect(screen.getAllByText('À vérifier').length).toBeGreaterThan(0);
    expect(screen.getByText('Le total est incohérent.')).toBeTruthy();
    expect(screen.getByText('Total TTC · Incohérence')).toBeTruthy();
    expect(screen.getByText('Affiché : 0')).toBeTruthy();
  });
  it('renders processing errors as text, never HTML', async () => {
    render(<App />);
    await loaded();
    expect(screen.getByText(/Le document ne peut pas être lu/)).toBeTruthy();
    expect(document.querySelector('script')).toBeNull();
  });
  it('preserves zero amounts and renders source evidence', async () => {
    render(<App />);
    await loaded([results()[0]]);
    expandFirst();
    expect(screen.getAllByText(/0,00/).length).toBeGreaterThan(0);
    expect(screen.getByText('Extrait fournisseur')).toBeTruthy();
    expect(screen.getByText(/Texte source/)).toBeTruthy();
    expect(screen.queryByText('Montant non déterminé')).toBeNull();
  });
  it('accepts an empty result array and supports replacing the file', async () => {
    render(<App />);
    await loaded();
    await loaded([]);
    expect(
      await screen.findByText('Ce fichier ne contient aucune facture.'),
    ).toBeTruthy();
  });
  it('shows an empty filter state', async () => {
    render(<App />);
    await loaded([results()[0]]);
    fireEvent.click(screen.getByRole('button', { name: 'En échec 0' }));
    expect(
      screen.getByText('Aucune facture ne correspond à ce filtre.'),
    ).toBeTruthy();
  });
  it('rejects non-JSON files', async () => {
    render(<App />);
    upload('[]', 'file.pdf');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'format .json',
    );
  });
  it('accepts dropped files and announces loading', async () => {
    render(<App />);
    let finish: ((text: string) => void) | undefined;
    const dropped = new File([], 'invoices.json');
    Object.defineProperty(dropped, 'text', {
      value: () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    });
    fireEvent.drop(screen.getByLabelText('Charger les résultats'), {
      dataTransfer: { files: [dropped] },
    });
    expect(screen.getByText('Chargement du fichier…')).toBeTruthy();
    finish?.('[]');
    expect(
      await screen.findByText('Ce fichier ne contient aucune facture.'),
    ).toBeTruthy();
  });
  it('formats dates, percentages, zero and unknown currencies safely', () => {
    expect(formatDate('2026-01-02')).toBe('02/01/2026');
    expect(formatPercent(20)).toContain('20');
    expect(formatMoney(0, null)).toBe('0,00 (devise non déterminée)');
    expect(formatMoney(1, 'invalid')).toContain('devise non déterminée');
  });
});
