import { useState } from 'react';
import type { InvoiceProcessingResult } from '@juwa/shared';
import { PdfUploader } from './PdfUploader.js';
import { ResultsUploader } from './ResultsUploader.js';
import {
  SummaryCards,
  StatusFilters,
  counts,
  type Filter,
} from './Overview.js';
import { InvoiceCard } from './InvoiceCard.js';
import './styles.css';
export function App() {
  const [results, setResults] = useState<InvoiceProcessingResult[] | null>(
    null,
  );
  const [mode, setMode] = useState<'json' | 'pdf'>('json');
  const [busy, setBusy] = useState(false);
  const [filename, setFilename] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [revision, setRevision] = useState(0);
  const visible =
    results?.filter((result) => filter === 'all' || result.status === filter) ??
    [];
  return (
    <main className="dashboard">
      <header>
        <span className="brand">
          JUWA <span>· Espace comptabilité</span>
        </span>
        <h1>Contrôle des factures fournisseurs</h1>
        <p>
          Consultez les montants extraits et repérez les informations à vérifier
          avant votre validation comptable.
        </p>
      </header>
      <nav aria-label="Mode d’entrée">
        <button
          disabled={busy}
          aria-pressed={mode === 'pdf'}
          onClick={() => setMode('pdf')}
        >
          Traiter des factures PDF
        </button>
        <button
          disabled={busy}
          aria-pressed={mode === 'json'}
          onClick={() => setMode('json')}
        >
          Importer des résultats JSON
        </button>
      </nav>
      <div hidden={mode !== 'pdf'}>
        <PdfUploader
          onBusy={setBusy}
          onResults={(data) => {
            setResults(data);
            setFilename('Traitement PDF');
            setFilter('all');
            setRevision((v) => v + 1);
          }}
        />
      </div>
      <div hidden={mode !== 'json'}>
        <ResultsUploader
          onLoad={(data, name) => {
            setResults(data);
            setFilename(name);
            setFilter('all');
            setRevision((v) => v + 1);
          }}
        />
      </div>
      {results !== null && (
        <>
          <p className="loaded" role="status">
            Fichier chargé : {filename} · {results.length}{' '}
            {results.length === 1 ? 'facture' : 'factures'}
          </p>
          <SummaryCards totals={counts(results)} />
          <section aria-label="Factures">
            <div className="list-heading">
              <h2>Factures fournisseurs</h2>
              <span>
                {visible.length}{' '}
                {visible.length === 1
                  ? 'facture affichée'
                  : 'factures affichées'}
              </span>
            </div>
            <StatusFilters
              totals={counts(results)}
              selected={filter}
              onChange={setFilter}
            />
            <div className="invoice-list" key={revision}>
              {visible.length ? (
                visible.map((result, index) => (
                  <InvoiceCard
                    key={result.source.fileName + ':' + index}
                    result={result}
                  />
                ))
              ) : (
                <p className="empty">
                  {results.length === 0
                    ? 'Ce fichier ne contient aucune facture.'
                    : 'Aucune facture ne correspond à ce filtre.'}
                </p>
              )}
            </div>
          </section>
        </>
      )}
      <footer>
        Les montants affichés reprennent les données du document. Aucun montant
        n’est corrigé automatiquement. « Sans alerte automatique » ne constitue
        pas une approbation comptable humaine.
      </footer>
    </main>
  );
}
