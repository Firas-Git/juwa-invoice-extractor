import { useRef, useState } from 'react';
import {
  invoiceProcessingResultSchema,
  type InvoiceProcessingResult,
} from '@juwa/shared';
export function ResultsUploader({
  onLoad,
}: {
  onLoad: (results: InvoiceProcessingResult[], name: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  async function load(files: FileList | null) {
    const ticket = ++sequence.current;
    setError('');
    setLoading(false);
    const file = files?.[0];
    if (
      !file ||
      files?.length !== 1 ||
      !file.name.toLowerCase().endsWith('.json')
    ) {
      setError('Sélectionnez un seul fichier au format .json.');
      return;
    }
    setLoading(true);
    try {
      const text = await file.text();
      if (ticket !== sequence.current) return;
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        setError('Le fichier ne contient pas un JSON valide.');
        return;
      }
      const result = invoiceProcessingResultSchema.array().safeParse(data);
      if (!result.success) {
        setError(
          'Ce fichier ne contient pas des résultats de factures au format attendu.',
        );
        return;
      }
      onLoad(result.data, file.name);
    } catch {
      if (ticket === sequence.current)
        setError('Impossible de lire ce fichier. Veuillez réessayer.');
    } finally {
      if (ticket === sequence.current) setLoading(false);
    }
  }
  return (
    <section
      className="upload"
      aria-label="Charger les résultats"
      aria-busy={loading}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void load(e.dataTransfer.files);
      }}
    >
      <div>
        <h2>Importer des résultats JSON</h2>
        <p>
          Ouvrez un résultat déjà produit (results/invoices.json), y compris
          hors ligne.
        </p>
        <small id="accepted">
          Format accepté : .json · Le fichier reste dans votre navigateur.
        </small>
      </div>
      <label className="file-button">
        Choisir un fichier JSON
        <input
          aria-label="Choisir un fichier JSON"
          aria-describedby="accepted"
          type="file"
          accept=".json"
          onChange={(e) => {
            void load(e.target.files);
            e.target.value = '';
          }}
        />
      </label>
      {loading && <p role="status">Chargement du fichier…</p>}
      {error && (
        <p className="error" role="alert">
          {error} Les résultats déjà affichés restent inchangés.
        </p>
      )}
    </section>
  );
}
