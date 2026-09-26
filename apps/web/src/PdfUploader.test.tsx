// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { PDF_LIMITS, type InvoiceProcessingResult } from '@juwa/shared';
import { PdfUploader } from './PdfUploader.js';
import { App } from './App.js';
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const failed: InvoiceProcessingResult = {
  source: { fileName: 'a.pdf' },
  status: 'failed',
  extractedData: null,
  warnings: [],
  processingError: {
    code: 'OCR_RATE_LIMITED',
    stage: 'ocr',
    message: 'Limite atteinte.',
    retryable: true,
  },
  processedAt: '2026-01-01T00:00:00Z',
};
const extracted = {
  supplierName: { value: 'Test PDF' },
  invoiceNumber: { value: '1' },
  invoiceDate: { value: '2026-01-01' },
  currency: { value: 'EUR' },
  lines: [],
  totalExcludingTax: { value: 0 },
  taxRatePercent: { value: 0 },
  taxAmount: { value: 0 },
  totalIncludingTax: { value: 0 },
};
const success: InvoiceProcessingResult = {
  ...failed,
  status: 'success',
  extractedData: extracted,
  warnings: [],
  processingError: null,
};
const review: InvoiceProcessingResult = {
  ...failed,
  status: 'needs_review',
  extractedData: extracted,
  warnings: [
    {
      code: 'FIELD_MISSING',
      fieldPath: 'lines',
      message: 'Vérifier les lignes.',
      severity: 'warning',
    },
  ],
  processingError: null,
};
function choose(files: File[]) {
  fireEvent.change(screen.getByLabelText('Choisir des PDF'), {
    target: { files },
  });
}
const pdf = (name = 'a.pdf') =>
  new File(['%PDF-1.7'], name, { type: 'application/pdf' });
describe('PDF mode offline', () => {
  it('lists dropped PDFs and allows removal before submission', () => {
    render(<PdfUploader onResults={() => {}} onBusy={() => {}} />);
    fireEvent.drop(screen.getByLabelText('Sélectionner des PDF'), {
      dataTransfer: { files: [pdf()] },
    });
    expect(screen.getByText('a.pdf — En attente')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retirer a.pdf' }));
    expect(screen.queryByText('a.pdf — En attente')).toBeNull();
  });
  it('rejects bad formats and oversized files accessibly', () => {
    render(<PdfUploader onResults={() => {}} onBusy={() => {}} />);
    choose([new File(['text'], 'a.txt', { type: 'text/plain' })]);
    expect(screen.getByRole('alert').textContent).toContain('uniquement');
    const huge = pdf();
    Object.defineProperty(huge, 'size', { value: PDF_LIMITS.maxFileBytes + 1 });
    choose([huge]);
    expect(screen.getByRole('alert').textContent).toContain('5 Mio');
  });
  it('shows success, review and failed results immediately in existing cards', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: [success] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [{ ...review, source: { fileName: 'b.pdf' } }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [{ ...failed, source: { fileName: 'c.pdf' } }],
        }),
      });
    vi.stubGlobal('fetch', request);
    render(<App />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Traiter des factures PDF' }),
    );
    choose([pdf(), pdf('b.pdf'), pdf('c.pdf')]);
    fireEvent.click(
      screen.getByRole('button', { name: 'Traiter les factures' }),
    );
    expect(await screen.findByText('c.pdf — Échec')).toBeTruthy();
    expect(screen.getByText('a.pdf — Terminé')).toBeTruthy();
    expect(screen.getByText('b.pdf — Terminé')).toBeTruthy();
    expect(screen.getByLabelText('Total : 3')).toBeTruthy();
    for (const label of ['Validées : 1', 'À vérifier : 1', 'En échec : 1'])
      expect(screen.getByLabelText(label)).toBeTruthy();
    expect(request).toHaveBeenCalledWith(
      '/api/invoices/process',
      expect.objectContaining({ method: 'POST', body: expect.any(FormData) }),
    );
  });
  it('continues after HTTP 429 and never displays the remote body', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => 'SECRET',
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [{ ...success, source: { fileName: 'b.pdf' } }],
        }),
      });
    vi.stubGlobal('fetch', request);
    const onResults = vi.fn();
    render(<PdfUploader onResults={onResults} onBusy={() => {}} />);
    choose([pdf(), pdf('b.pdf')]);
    fireEvent.click(
      screen.getByRole('button', { name: 'Traiter les factures' }),
    );
    await screen.findByText('b.pdf — Terminé');
    expect(screen.getByText('a.pdf — Échec')).toBeTruthy();
    expect(screen.queryByText('SECRET')).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
    expect(onResults).toHaveBeenLastCalledWith([
      expect.objectContaining({ status: 'success' }),
    ]);
  });
  it('rejects invalid server results', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ results: [{}] }) })),
    );
    const onResults = vi.fn();
    render(<PdfUploader onResults={onResults} onBusy={() => {}} />);
    choose([pdf()]);
    fireEvent.click(
      screen.getByRole('button', { name: 'Traiter les factures' }),
    );
    await waitFor(() => expect(screen.getByText('a.pdf — Échec')).toBeTruthy());
    expect(onResults).toHaveBeenCalledExactlyOnceWith([]);
  });
});
