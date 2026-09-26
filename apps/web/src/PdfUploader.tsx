import { useState } from 'react';
import {
  PDF_LIMITS,
  processInvoicesResponseSchema,
  type InvoiceProcessingResult,
} from '@juwa/shared';

type Entry = {
  file: File;
  state: 'En attente' | 'Traitement' | 'Terminé' | 'Échec';
  error?: string;
};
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
    const incoming = Array.from(files);
    if (
      incoming.some(
        (file) =>
          !file.name.toLowerCase().endsWith('.pdf') ||
          file.type !== 'application/pdf',
      )
    ) {
      setError('Sélectionnez uniquement des fichiers PDF.');
      return;
    }
    if (
      incoming.some(
        (file) => file.size === 0 || file.size > PDF_LIMITS.maxFileBytes,
      )
    ) {
      setError('Chaque fichier doit être non vide et ne pas dépasser 5 Mio.');
      return;
    }
    if (entries.length + incoming.length > PDF_LIMITS.maxFiles) {
      setError('Vous pouvez sélectionner au maximum 5 PDF.');
      return;
    }
    setError('');
    setEntries([
      ...entries,
      ...incoming.map((file): Entry => ({ file, state: 'En attente' })),
    ]);
  }
  async function processFiles() {
    setBusy(true);
    onBusy(true);
    setError('');
    const results: InvoiceProcessingResult[] = [];
    setEntries(
      entries.map((entry) => ({ file: entry.file, state: 'En attente' })),
    );
    onResults([]);
    for (const [index, entry] of entries.entries()) {
      let failureMessage =
        'Traitement indisponible. Vérifiez le fichier et la disponibilité du serveur, puis réessayez.';
      setEntries((previous) =>
        previous.map((item, i) =>
          i === index ? { file: item.file, state: 'Traitement' } : item,
        ),
      );
      try {
        const form = new FormData();
        form.append('files', entry.file);
        const response = await fetch('/api/invoices/process', {
          method: 'POST',
          body: form,
        });
        if (!response.ok) {
          failureMessage =
            response.status === 429
              ? 'Le serveur est occupé. Réessayez plus tard.'
              : response.status === 413
                ? 'Le fichier dépasse la taille autorisée.'
                : 'Le serveur n’a pas pu traiter ce fichier.';
          throw new Error('HTTP failure');
        }
        const data: unknown = await response.json();
        const parsed = processInvoicesResponseSchema.safeParse(data);
        if (
          !parsed.success ||
          parsed.data.results.length !== 1 ||
          parsed.data.results[0]?.source.fileName !== entry.file.name
        )
          throw new Error('Réponse inattendue du serveur.');
        const result = parsed.data.results[0];
        if (!result) throw new Error('Résultat absent.');
        results.push(result);
        onResults([...results]);
        setEntries((previous) =>
          previous.map((item, i) =>
            i === index
              ? {
                  file: item.file,
                  state: result.status === 'failed' ? 'Échec' : 'Terminé',
                }
              : item,
          ),
        );
      } catch {
        // Never display remote bodies or arbitrary exception messages.
        setEntries((previous) =>
          previous.map((item, i) =>
            i === index
              ? {
                  file: item.file,
                  state: 'Échec',
                  error: failureMessage,
                }
              : item,
          ),
        );
      }
    }
    setBusy(false);
    onBusy(false);
  }
  return (
    <section
      className="upload"
      aria-label="Sélectionner des PDF"
      aria-busy={busy}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        select(e.dataTransfer.files);
      }}
    >
      <div>
        <h2>Traiter des factures PDF</h2>
        <p>
          Déposez vos PDF ou sélectionnez-les. Le traitement nécessite un accès
          Mistral disponible.
        </p>
        <small id="pdf-limits">
          5 fichiers maximum · 5 Mio par PDF · Les fichiers sont envoyés au
          serveur pour traitement.
        </small>
      </div>
      <label className="file-button">
        Choisir des PDF
        <input
          type="file"
          multiple
          accept=".pdf,application/pdf"
          disabled={busy}
          aria-label="Choisir des PDF"
          aria-describedby="pdf-limits"
          onChange={(e) => {
            select(e.target.files);
            e.target.value = '';
          }}
        />
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <ul className="pdf-queue" aria-live="polite">
        {entries.map((entry, index) => (
          <li key={index}>
            <span>
              {entry.file.name} — {entry.state}
            </span>
            {!busy && (
              <button
                onClick={() =>
                  setEntries(entries.filter((_, i) => i !== index))
                }
                aria-label={'Retirer ' + entry.file.name}
              >
                Retirer
              </button>
            )}
            {entry.error && <p className="error">{entry.error}</p>}
          </li>
        ))}
      </ul>
      <button
        className="process-button"
        disabled={busy || entries.length === 0}
        onClick={() => void processFiles()}
      >
        {busy ? 'Traitement en cours…' : 'Traiter les factures'}
      </button>
    </section>
  );
}
