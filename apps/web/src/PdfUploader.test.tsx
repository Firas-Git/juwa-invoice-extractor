// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { InvoiceProcessingResult, ExtractedInvoice } from '@juwa/shared';
import { App } from './App.js';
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function open() {
  render(<App />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Traiter des factures PDF' }),
  );
}
function select(names: string[]) {
  fireEvent.change(screen.getByLabelText('Choisir des fichiers PDF'), {
    target: {
      files: names.map(
        (name) => new File(['%PDF-'], name, { type: 'application/pdf' }),
      ),
    },
  });
}
it('uploads multipart PDFs, displays all result states and continues after failed invoice', async () => {
  const fetcher = vi.fn().mockImplementation(async (_url, init) => {
    expect(init.body).toBeInstanceOf(FormData);
    const file = init.body.get('files') as File;
    return {
      ok: true,
      json: async () => ({
        results: results().filter((r) => r.source.fileName === file.name),
      }),
    };
  });
  vi.stubGlobal('fetch', fetcher);
  open();
  select(['echec.pdf', 'validee.pdf', 'revision.pdf']);
  fireEvent.click(screen.getByRole('button', { name: 'Traiter les factures' }));
  await screen.findByText('PDF source : revision.pdf');
  expect(screen.getByLabelText('Total : 3')).toBeTruthy();
  expect(screen.getByLabelText('En échec : 1')).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(3);
});
it('rejects formats, excessive sizes and counts and allows removal and drop', () => {
  open();
  select(['bad.txt']);
  expect(screen.getByRole('alert').textContent).toContain('.pdf');
  const large = new File(['x'], 'large.pdf', { type: 'application/pdf' });
  Object.defineProperty(large, 'size', { value: 10 * 1024 * 1024 + 1 });
  fireEvent.change(screen.getByLabelText('Choisir des fichiers PDF'), {
    target: { files: [large] },
  });
  expect(screen.getByRole('alert').textContent).toContain('10 Mio');
  select(Array(11).fill('a.pdf'));
  expect(screen.getByRole('alert').textContent).toContain('10 PDF');
  fireEvent.drop(screen.getByLabelText('Traiter des factures PDF'), {
    dataTransfer: {
      files: [new File(['%PDF-'], 'drop.pdf', { type: 'application/pdf' })],
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Retirer drop.pdf' }));
  expect(screen.queryByText(/drop.pdf/)).toBeNull();
});
it('handles HTTP 429 without leaking server details and continues', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: async () => ({ error: 'SECRET' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: [results()[0]] }),
      }),
  );
  open();
  select(['echec.pdf', 'validee.pdf']);
  fireEvent.click(screen.getByRole('button', { name: 'Traiter les factures' }));
  await screen.findByText('PDF source : validee.pdf');
  expect(screen.getByText('PDF source : echec.pdf')).toBeTruthy();
  expect(screen.getByLabelText('Total : 2')).toBeTruthy();
  expect(screen.getByLabelText('En échec : 1')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toContain('quota');
  expect(document.body.textContent).not.toContain('SECRET');
});
it('announces processing before completion and validates the response', async () => {
  let finish!: (value: unknown) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    ),
  );
  open();
  select(['a.pdf']);
  expect(screen.getByText(/a.pdf · En attente/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Traiter les factures' }));
  expect(screen.getByText(/a.pdf · Traitement/)).toBeTruthy();
  finish({ ok: true, json: async () => ({ results: [{}] }) });
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toContain('invalide'),
  );
  expect(screen.getByText(/a.pdf · Échec/)).toBeTruthy();
  expect(screen.getByText('PDF source : a.pdf')).toBeTruthy();
  expect(screen.getByLabelText('En échec : 1')).toBeTruthy();
});

it('records network failures for every file without exposing exceptions', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue(new Error('SECRET_NETWORK_DETAILS')),
  );
  open();
  select(['first.pdf', 'second.pdf']);
  fireEvent.click(screen.getByRole('button', { name: 'Traiter les factures' }));
  await screen.findByText('PDF source : second.pdf');
  expect(screen.getByText('PDF source : first.pdf')).toBeTruthy();
  expect(screen.getByLabelText('Total : 2')).toBeTruthy();
  expect(screen.getByLabelText('En échec : 2')).toBeTruthy();
  expect(document.body.textContent).not.toContain('SECRET_NETWORK_DETAILS');
});
