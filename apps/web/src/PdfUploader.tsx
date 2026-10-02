import { useState } from 'react';
import {
  PDF_MAX_BYTES,
  PDF_MAX_FILES,
  processInvoicesResponseSchema,
  type InvoiceProcessingResult,
} from '@juwa/shared';
type Entry = { file: File; state: string };
export function PdfUploader({
  onResults,
  onBusy,
}: {
  onResults: (results: InvoiceProcessingResult[]) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function select(files: FileList | null) {
    if (busy || !files) return;
    const added = Array.from(files);
    if (
      added.some(
        (file) =>
          !file.name.toLowerCase().endsWith('.pdf') ||
          (file.type && file.type !== 'application/pdf'),
      )
    ) {
      setError('Seuls les fichiers .pdf sont acceptés.');
      return;
    }
    if (added.some((file) => !file.size || file.size > PDF_MAX_BYTES)) {
      setError('Chaque PDF doit peser entre 1 octet et 10 Mio.');
      return;
    }
    if (entries.length + added.length > PDF_MAX_FILES) {
      setError('Sélectionnez au maximum 10 PDF.');
      return;
    }
    setError('');
    setEntries((previous) => [
      ...previous,
      ...added.map((file) => ({ file, state: 'En attente' })),
    ]);
  }
  async function process() {
    setBusy(true);
    onBusy(true);
    setError('');
    const results: InvoiceProcessingResult[] = [];
    onResults([]);
    setEntries((previous) =>
      previous.map((entry) => ({ ...entry, state: 'En attente' })),
    );
    const update = (index: number, state: string) =>
      setEntries((previous) =>
        previous.map((entry, i) => (i === index ? { ...entry, state } : entry)),
      );
    try {
      for (const [index, entry] of entries.entries()) {
        update(index, 'Traitement');
        try {
          const form = new FormData();
          form.append(
            'files',
            entry.file.type
              ? entry.file
              : new File([entry.file], entry.file.name, {
                  type: 'application/pdf',
                }),
          );
          const response = await fetch('/api/invoices/process', {
            method: 'POST',
            body: form,
          });
          if (!response.ok)
            throw new Error(
              response.status === 429
                ? 'Service occupé ou quota atteint. Réessayez plus tard.'
                : 'Envoi impossible. Vérifiez le PDF et la disponibilité du serveur.',
            );
          const data = processInvoicesResponseSchema.safeParse(
            await response.json(),
          );
          if (
            !data.success ||
            data.data.results.length !== 1 ||
            data.data.results[0]?.source.fileName !== entry.file.name
          )
            throw new Error('Réponse du serveur invalide.');
          const result = data.data.results[0];
          results.push(result);
          update(index, result.status === 'failed' ? 'Échec' : 'Terminé');
          onResults([...results]);
        } catch (failure) {
          update(index, 'Échec');
          // Never render an external response body or technical exception.
          const message =
            failure instanceof Error &&
            [
              'Service occupé ou quota atteint. Réessayez plus tard.',
              'Envoi impossible. Vérifiez le PDF et la disponibilité du serveur.',
              'Réponse du serveur invalide.',
            ].includes(failure.message)
              ? failure.message
              : 'Connexion impossible. Réessayez plus tard.';
          setError(`${entry.file.name} : ${message}`);
          results.push({
            source: { fileName: entry.file.name },
            status: 'failed',
            extractedData: null,
            warnings: [],
            processedAt: new Date().toISOString(),
            processingError: {
              stage: 'unknown',
              code: 'PDF_TRANSPORT_ERROR',
              message,
              retryable: true,
            },
          });
          onResults([...results]);
        }
      }
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <section
      className="upload"
      aria-label="Traiter des factures PDF"
      aria-busy={busy}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        select(event.dataTransfer.files);
      }}
    >
      <div>
        <h2>Traiter des factures PDF</h2>
        <p>
          Déposez vos PDF ici ou sélectionnez-les. Le traitement utilise Mistral
          côté serveur.
        </p>
        <small id="pdf-limits">10 PDF maximum · 10 Mio par fichier</small>
      </div>
      <label className="file-button">
        Choisir des fichiers PDF
        <input
          aria-label="Choisir des fichiers PDF"
          aria-describedby="pdf-limits"
          type="file"
          accept=".pdf,application/pdf"
          multiple
          disabled={busy}
          onChange={(event) => {
            select(event.target.files);
            event.target.value = '';
          }}
        />
      </label>
      <ul aria-live="polite">
        {entries.map((entry, index) => (
          <li key={index}>
            {entry.file.name} · {entry.state}{' '}
            <button
              disabled={busy}
              onClick={() =>
                setEntries((previous) => previous.filter((_, i) => i !== index))
              }
              aria-label={`Retirer ${entry.file.name}`}
            >
              Retirer
            </button>
          </li>
        ))}
      </ul>
      <button disabled={busy || !entries.length} onClick={() => void process()}>
        Traiter les factures
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
