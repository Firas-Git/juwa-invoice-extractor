# JUWA — Extraction et contrôle de factures fournisseurs

Pipeline TypeScript d’extraction de factures PDF et interface de revue pour un
comptable non technique. L’IA utilise exclusivement Mistral. Les montants affichés
ne sont jamais corrigés silencieusement ; les champs détectés comme incertains
sont représentés par `null` avec un avertissement.

## Installation

Prérequis : Node.js **>= 22.16.0**, npm, accès au registre npm pour l’installation.
L’extraction réelle exige une clé Mistral avec accès OCR/Chat et quota disponible.
Les tests et la démonstration JSON fonctionnent sans clé.

Depuis la racine :

```sh
npm ci
```

Le setup vise moins de cinq minutes avec les prérequis installés ; le temps dépend
du réseau et du cache npm. Une installation à cache vide avec les dernières
dépendances PDF n’a pas été chronométrée. Les commandes construisent les packages
nécessaires automatiquement. Sous PowerShell, utiliser `npm.cmd` si l’exécution
de `npm.ps1` est désactivée.

Pour l’extraction réelle, créer `.env` depuis [.env.example](.env.example)
**uniquement s’il n’existe pas déjà**, puis renseigner la clé localement :

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Sous Unix/macOS : `test -e .env || cp .env.example .env`.

| Variable            | Usage                                                       |
| ------------------- | ----------------------------------------------------------- |
| `MISTRAL_API_KEY`   | Obligatoire pour les appels réels, uniquement côté serveur. |
| `MISTRAL_LLM_MODEL` | Facultative ; défaut : `mistral-small-latest`.              |

OCR utilise `mistral-ocr-latest`. Une variable déjà définie dans le processus
prend priorité sur `.env`. Ne pas créer de variable `VITE_MISTRAL_API_KEY`.
`.env`, dépendances, builds et résultats générés sont ignorés par Git.

## Démonstration hors ligne

```sh
npm run web
```

Ouvrir `http://127.0.0.1:5173` et importer
[examples/synthetic-invoices.json](examples/synthetic-invoices.json).
Ce fichier est **entièrement synthétique**, pas le résultat d’une extraction des
PDF fournis. Il montre les trois statuts, un champ nul, des écarts et un échec.
Aucune clé ni API n’est nécessaire pour cet import.

## Pipeline réel : une commande

```sh
npm run pipeline -- factures
```

Le dossier est traité séquentiellement, sans récursion, dans l’ordre des noms.
Chaque PDF produit un résultat dans `results/invoices.json`, directement importable
dans l’interface. **La commande remplace ce fichier** : sauvegarder une ancienne
sortie avant de relancer. Les quatre PDF de [factures](factures) sont les entrées
fournies pour le test et restent inchangés.

| Statut         | Signification                                                    |
| -------------- | ---------------------------------------------------------------- |
| `success`      | Données conformes au schéma, complètes, sans alerte automatique. |
| `needs_review` | Données disponibles, avec au moins un avertissement.             |
| `failed`       | Données nulles et erreur technique associée au fichier.          |

« Sans alerte automatique » ne signifie ni approbation humaine ni exactitude
factuelle garantie. Une facture en échec ne bloque pas les suivantes. Le CLI
retourne 0 lorsque le lot est écrit, même s’il contient des échecs ; une erreur
globale de dossier ou d’écriture retourne un code non nul. Un dossier vide donne `[]`.

OCR seul, sans extraction Chat ni contrôles comptables :

```sh
npm run ocr -- factures/facture_1_meca_precision.pdf
```

Sortie : `results/ocr/<nom>.ocr.json`, avec Markdown, pages et texte natif local.

## Interface et API locale

```sh
npm run dev
```

Cette commande construit le backend puis démarre l’API sur `127.0.0.1:3001` et
l’interface sur `127.0.0.1:5173`. Elle ne lance pas automatiquement le dossier.
Après une modification TypeScript du backend, relancer ; Vite recharge le frontend.
Le backend ne s'exécute pas en mode `node --watch` : une compilation pendant une
requête interrompait le processus et sa connexion HTTP (`ECONNRESET`). Attendre
la fin des traitements avant de relancer pour prendre en compte les modifications.
Les ports doivent être libres.

Deux modes sur une seule page, sans authentification ni base de données :

- **Import JSON** : le fichier reste en mémoire dans le navigateur. Un import
  invalide montre une erreur sans remplacer les résultats précédents.
- **Traitement PDF** : choisir des PDF puis cliquer sur « Traiter les factures ».
  Cette action appelle Mistral côté serveur. Limites : 10 fichiers, 10 Mio chacun.

Les cartes affichent provenance, champs, lignes, extraits OCR et avertissements.
Les nulls sont indiqués « À vérifier ». Les écarts montrent attendu/affiché.
Compteurs et filtres incluent les échecs de traitement et de transport par fichier.
Un nouveau traitement PDF réinitialise le lot ; les compteurs suivent les fichiers
terminés, pas ceux encore en attente. Les composants gèrent chargement et erreurs.

`POST /api/invoices/process` accepte des fichiers multipart nommés `files` et
retourne `{ "results": InvoiceProcessingResult[] }`. Le serveur vérifie taille,
format et origine avant traitement ; un lot multipart invalide est refusé en entier.
Vite relaie `/api` ; origines autorisées : localhost/127.0.0.1 sur le port 5173.
Le service écoute uniquement en local et traite une requête de lot à la fois.
Le build web statique ne fournit pas l’API PDF : ce mode nécessite le backend.

## Architecture et choix techniques

```text
PDF → Mistral OCR → Mistral Chat (JSON Schema) → validation Zod
    → champs incertains / conflits de désignation → contrôles comptables
    → JSON → interface React
```

| Emplacement                    | Responsabilité                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------- |
| `apps/pipeline/src/ocr`        | OCR, erreurs sûres, lecture locale du texte PDF ; rendu pour les tests de sources. |
| `apps/pipeline/src/extraction` | Prompt, sortie structurée et validation de réponse.                                |
| `apps/pipeline/src/batch`      | Dossier, reprises, isolation, avertissements et écriture JSON.                     |
| `apps/pipeline/src/validation` | Calculs comptables déterministes.                                                  |
| `apps/pipeline/src/http`       | Adaptateur HTTP local réutilisant le traitement d’une facture.                     |
| `apps/web/src`                 | Import/traitement, compteurs, filtres, cartes et formats français.                 |
| `packages/shared/src`          | Contrats Zod stricts, types dérivés et contrat HTTP.                               |
| `scripts/dev.mjs`              | Démarrage et arrêt des deux serveurs locaux.                                       |

TypeScript strict de bout en bout évite les divergences de contrat. Zod contrôle
les données externes à l’exécution, à l’écriture et à l’import. Les dépendances
injectées permettent de tester sans API. React conserve le périmètre d’une page
sans persistance. Le texte OCR et le nom de fichier sont des données non fiables,
séparées des instructions du modèle ; cette séparation n’élimine pas tout risque
d’injection ou d’erreur factuelle.

Chaque champ a une `value` typée ou null et une `evidence` optionnelle issue de
l’OCR. Le résultat contient `source.fileName`, `processedAt`, `warnings` et, en cas
d’échec, `processingError`. Le schéma refuse `success` si les données sont
incomplètes ou accompagnées d’avertissements.

Contrôles métier : quantité × prix vs total de ligne, somme des lignes vs HT,
HT × taux vs taxe, HT + taxe vs TTC. Les comparaisons utilisent des centimes arrondis
avec tolérance d’un centime. Un calcul nécessitant une valeur nulle est ignoré.
Les montants du document sont conservés même si les calculs ne concordent pas.

## Incertitude et limite Hydrofluid

Une désignation non étayée par le Markdown devient null avec `FIELD_UNREADABLE`.
La comparaison normalise espaces, Unicode NFC et gras Markdown ; un extrait
justificatif est optionnel et n’est pas une preuve indépendante du PDF.

Après OCR, PDF.js lit localement la couche texte. Pour une désignation commençant
par une référence alphanumérique contenant un chiffre, le contrôle cherche une
unique ligne native de même référence. Il compare les mots ASCII alphabétiques
d’au moins quatre lettres, sans distinguer la casse. Un conflit entraîne null et
un avertissement, jamais une valeur de remplacement. Les références absentes ou
ambiguës n’entraînent pas une revue systématique.

Les quatre PDF ont été traités par Mistral lors des vérifications précédentes.
Botanica conserve deux écarts comptables signalés. Hydrofluid possède une image
lisible et une couche texte corrompue superposée ; une désignation a été mal lue
par OCR. Le rejeu des réponses réelles sauvegardées avec le contrôle natif a rendu
**cette seule désignation null avec avertissement**, sans changer les autres valeurs.
Ce rejeu était hors ligne : il ne constitue pas une nouvelle extraction complète.
Une seconde lecture Mistral du rendu avait répété la faute ; elle n’est pas dans
le chemin normal. Le contrôle local n’ajoute donc aucun appel IA.

Ce mécanisme ne détecte pas toutes les erreurs OCR. Lignes natives tronquées ou
repliées et reformatage peuvent provoquer des faux positifs ; mots courts/non ASCII,
références manquantes, scans sans texte ou erreurs communes aux sources peuvent être
manqués. Une concordance ne garantit pas la justesse. La lecture native impossible
produit un échec isolé. Les résultats réels restent locaux et ne sont pas livrés ;
aucun résultat synthétique ne prouve la fidélité d’une extraction réelle.

## Erreurs, sécurité et autres limites

- Erreurs réessayables : trois tentatives maximum par étape, attentes de 500 puis
  1000 ms ; retries SDK désactivés. Une reprise OCR répète le téléversement.
- Les messages publics n’incluent ni clé, URL signée ni corps d’erreur externe.
  Le fichier Mistral est supprimé dans `finally`. Un échec de suppression émet
  `OCR_REMOTE_CLEANUP_FAILED` sans remplacer le résultat ou l’erreur initiale ;
  vérifier le stockage Mistral si cela survient. Les temporaires HTTP sont nettoyés,
  sauf possibilité de résidu après arrêt brutal.
- Traitement séquentiel, pas de reprise persistante ni d’écriture atomique des
  résultats. Pas de découpage des documents longs, de pagination UI ni d’annulation.
- Pas d’avoirs/montants négatifs ni de multi-TVA. Les calculs reposent sur les
  nombres flottants JavaScript et des arrondis ; aucune exactitude générale revendiquée.
- Ni aperçu PDF ni édition/validation comptable enregistrée. Le serveur local
  sans authentification n’est pas destiné à être exposé en production.

## Vérifications hors ligne

```sh
npm test
npm run typecheck
npm run lint
npm run format:check
npm run build
```

Les tests couvrent schémas, montants/arrondis, réponses invalides, reprises, nettoyage,
isolation par fichier, conflits de couche texte, transport HTTP et interface.
Les données sont synthétiques ; les clients Mistral sont simulés. Un test utilise
le vrai SDK avec HTTP intercepté. Aucun test n’appelle Mistral.
Les tests de rendu PDF restent utiles même si le rendu n’est pas exécuté en production.

## Passer de 4 à 4 000 factures par mois

Déposer les travaux dans une file et les PDF dans un stockage objet. Ajouter des
workers à concurrence bornée, idempotence par empreinte, état persistant, reprises
avec attente exponentielle et revue humaine des cas ambigus. Suivre coûts, latences
et erreurs. Un jeu annoté permettrait d’évaluer les modèles et seuils avant déploiement.

## Temps passé

À compléter honnêtement par Firas avant l’envoi. Les dates des commits ne mesurent
pas le temps actif. Préciser si les corrections finales sont incluses.

| Partie                 | Temps       |
| ---------------------- | ----------- |
| B1 — Pipeline          | À compléter |
| B2 — Interface         | À compléter |
| Tests et documentation | À compléter |
| Total                  | À compléter |
