# Revue des factures JUWA

Depuis la racine, lancer `npm install`, puis `npm run dev`. Ouvrir l’adresse
affichée par Vite. L’interface est une page de consultation en français.

Pour générer les résultats, configurer la clé Mistral dans le `.env` racine puis
exécuter `npm run pipeline -- factures`. Cette commande appelle Mistral et écrit
`results/invoices.json`. Le mode « Importer des résultats JSON » ouvre ce fichier
ou un résultat synthétique conforme, sans API ni clé. `npm run web` lance aussi
l’interface seule pour cette démonstration hors ligne.

Le mode « Traiter des factures PDF » envoie les fichiers à l’API locale : 5 PDF
maximum, 5 Mio par fichier, MIME application/pdf. La clé et un quota Mistral sont
nécessaires côté serveur uniquement. Les fichiers sélectionnés sont retirables
avant l’envoi ; les états sont affichés par fichier et les résultats apparaissent
immédiatement après chaque réponse. Une facture en échec ne bloque pas la suite.
Les fichiers temporaires locaux sont supprimés après le traitement.

Le proxy Vite relie `/api` à `127.0.0.1:3001`. Le serveur refuse les origines
arbitraires. Cette configuration est réservée à l’usage local.

Les résultats sont validés avec le contrat partagé avant affichage. Un fichier
vide (`[]`) est accepté. Une importation invalide laisse les résultats précédents
inchangés. Charger un autre fichier remplace les résultats et réinitialise le filtre.

- Validées : aucune alerte dans les résultats du pipeline.
- À vérifier : données disponibles, avec des avertissements.
- En échec : message d’erreur du traitement, sans données inventées.

Les cartes se déplient au clavier ou à la souris. Elles montrent les champs,
les lignes, les avertissements et le texte source. Une valeur nulle reste
« À vérifier ». Une devise inconnue ne devient jamais EUR automatiquement.

Le fichier reste en mémoire dans le navigateur : aucun stockage durable,
aucune édition, aucune validation comptable enregistrée ni aperçu PDF.
Les très gros fichiers ne sont pas paginés. Les messages proviennent du pipeline
et sont rendus comme du texte, jamais comme du HTML.

Tests React hors réseau : `npm test` à la racine. Le projet utilise React Testing
Library et jsdom. Les données d’exemple existent uniquement dans les tests.
