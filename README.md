# JUWA — Extraction et contrôle de factures fournisseurs

Ce projet transforme des factures fournisseurs PDF hétérogènes en données
structurées validées et propose une interface de revue pour les comptables.
La validation automatisée hors ligne passe ; la validation complète avec Mistral
reste à finaliser après résolution de la limite HTTP 429.

## Principes

- Préférer `null` à une valeur inventée.
- Conserver les valeurs affichées, même lorsqu’elles sont incohérentes.
- Rendre l’incertitude visible et expliquer les points à vérifier.
- Isoler les échecs par facture.
- Garder les règles comptables déterministes hors du LLM.

## Architecture

```text
Dossier de PDF
→ Mistral OCR
→ Extraction structurée Mistral
→ Validation Zod
→ Contrôles comptables déterministes
→ results/invoices.json
→ Interface comptable React
```

L’OCR lit visuellement le PDF et produit du Markdown. Le modèle de conversation
mappe ce texte vers les champs attendus. Zod valide la réponse externe ; des
avertissements signalent les champs illisibles ou manquants. Les règles TypeScript
contrôlent ensuite les calculs sans corriger les montants. Un résultat par PDF
est enregistré dans le JSON ou retourné directement à l’interface par l’API.

## Stack technique

TypeScript strict de bout en bout, Node.js, Mistral OCR, Mistral Chat en sortie
structurée JSON Schema, Zod, React + Vite, Vitest, ESLint et Prettier.
Le monorepo utilise npm workspaces.

## Structure du projet

| Répertoire        | Rôle                                                       |
| ----------------- | ---------------------------------------------------------- |
| `apps/pipeline`   | OCR, extraction, contrôles métier et traitement de dossier |
| `apps/web`        | Interface de revue en français                             |
| `packages/shared` | Schémas Zod stricts et types partagés                      |
| `factures`        | PDF sources, conservés sans modification                   |
| `results`         | Résultats générés et fichiers locaux, ignorés par Git      |

## Prérequis

- Node.js >= 22.16.0.
- npm.
- Une clé Mistral avec accès OCR et Chat, ainsi qu’un quota disponible pour les appels réels.

L’interface et les tests hors ligne ne nécessitent pas de clé.

## Installation — démarrage rapide

Depuis la racine du dépôt, avec les prérequis installés et un accès au registre
npm, ces étapes permettent une mise en route en moins de cinq minutes.
Installer les versions verrouillées dans `package-lock.json` :

```sh
npm ci
```

Créer la configuration locale, uniquement si `.env` n’existe pas déjà.

Windows :

```bat
copy .env.example .env
```

Unix / macOS :

```sh
cp .env.example .env
```

Renseigner localement `MISTRAL_API_KEY` dans `.env`. Ne jamais publier sa valeur.
`MISTRAL_LLM_MODEL` est facultatif et vaut `mistral-small-latest` par défaut.
Les commandes suivantes compilent les packages nécessaires automatiquement.

## Exécuter l’OCR seul

```sh
npm run ocr -- factures/facture_1_meca_precision.pdf
```

Cette commande appelle Mistral pour un seul PDF, sans extraction structurée.
En cas de réussite, elle écrit
`results/ocr/facture_1_meca_precision.ocr.json`.

## Exécuter le pipeline complet

```sh
npm run pipeline -- factures
```

Sortie attendue : **`results/invoices.json`**.

| Statut         | Signification                                                        |
| -------------- | -------------------------------------------------------------------- |
| `success`      | Extraction valide, sans avertissement                                |
| `needs_review` | Extraction valide, avec au moins un point à vérifier                 |
| `failed`       | Traitement impossible ; données extraites nulles et erreur conservée |

Un échec individuel ne bloque pas les factures suivantes. Les erreurs API
réessayables reçoivent jusqu’à trois tentatives par étape. Le programme termine
avec le code 0 lorsque le lot est enregistré, même avec des factures en échec ;
une erreur globale de dossier ou d’écriture entraîne un code non nul.
Un dossier vide produit `[]`.

## Lancer les deux modes

```sh
npm run dev
```

Cette commande compile le backend puis lance l’API locale (127.0.0.1:3001)
et React/Vite (127.0.0.1:5173). Sous PowerShell, utiliser `npm.cmd` si
l’exécution de scripts est désactivée. Après une modification TypeScript du
backend, relancer la commande ; React bénéficie du rechargement Vite.
`npm run web` reste disponible pour lancer uniquement l’interface.
Les commandes `pipeline`, `ocr`, `build`, `typecheck`, `lint` et `test` restent disponibles.

### Traiter des factures PDF

Sélectionner ce mode, choisir ou déposer un ou plusieurs PDF, retirer si besoin
les fichiers de la liste, puis cliquer sur **Traiter les factures**.
Limites : **10 fichiers**, **10 Mio (10 485 760 octets) par fichier**.
Ces limites bornent la mémoire et le coût d’un lot interactif. Extension `.pdf`,
MIME `application/pdf` et signature `%PDF-` sont contrôlés côté serveur.
Les navigateurs qui omettent le MIME sont normalisés avant l’envoi.
Les états en attente, traitement, terminé et échec sont annoncés dans la liste.
Chaque résultat apparaît immédiatement dans les cartes, compteurs et filtres existants.

Ce mode exige une **clé Mistral valide et un quota OCR/Chat disponible**.
`MISTRAL_API_KEY` reste dans `.env` côté serveur : ne jamais créer de variable
`VITE_MISTRAL_API_KEY`. Aucun appel réel n’est effectué par les tests.
La même fonction métier sert au traitement de dossier et à l’API : OCR,
extraction structurée, Zod, avertissements de champs et contrôles comptables.
Un échec de traitement produit un résultat `failed` sans bloquer les PDF suivants.

### Importer des résultats JSON

Ouvrir un résultat déjà produit, par exemple `results/invoices.json`.
Ce mode conserve la validation `invoiceProcessingResultSchema` et constitue
un **mode de démonstration hors ligne**, sans clé, quota ni backend.
Le fichier JSON reste dans le navigateur. Les compteurs et filtres distinguent
les factures validées, à vérifier et en échec. Déplier une carte pour consulter
les lignes, avertissements et extraits source. « Validée » indique l’absence
d’avertissement automatique, pas une approbation comptable humaine.

### Contrat HTTP et limites du serveur local

`POST /api/invoices/process` accepte `multipart/form-data` avec de 1 à 10 champs
fichier nommés `files`. Réponse 200 : `{ "results": InvoiceProcessingResult[] }`,
exactement un résultat validé par PDF accepté, dans l’ordre de l’envoi (même
avec des noms identiques). L’interface envoie un PDF par requête pour afficher
les résultats progressivement. Un lot multipart invalide est refusé en entier
avant tout appel Mistral.

Les erreurs HTTP ont la forme `{ "error": { "code": string, "message": string } }` :
400 (multipart/nombre), 403 (origine/hôte), 404 (route), 405 (méthode),
413 (taille), 415 (format), 429 (serveur occupé), 500 (erreur interne).
Un HTTP 429 Mistral est repris par la politique métier existante puis devient
un résultat `failed` si les tentatives sont épuisées. Aucune erreur externe brute,
clé, URL signée ou trace technique n’est renvoyée.

Les fichiers locaux temporaires sont supprimés après succès ou échec.
Le fichier téléversé chez Mistral est également supprimé dans un bloc `finally`
après l’OCR. Une indisponibilité de l’API de suppression peut empêcher ce
nettoyage distant et produit un échec de traitement ; aucun appel réel n’a été
effectué pour vérifier le service. Un arrêt brutal du processus peut laisser
un temporaire local dans le dossier temporaire système.
Le corps multipart est borné à 101 Mio, reçu en mémoire ; un seul traitement
HTTP est autorisé à la fois. Vite relaie `/api` vers le serveur lié uniquement
à la boucle locale. Les origines autorisées sont précisément
`http://127.0.0.1:5173` et `http://localhost:5173` ; aucun CORS permissif.
Ce serveur est destiné au développement local, sans authentification ni file
persistante. Le build statique seul ne fournit pas l’API PDF. Un déploiement
nécessiterait un proxy de même origine et une politique d’accès adaptée.

## Vérifications qualité

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

Les tests couvrent les contrats de données, les arrondis et incohérences
comptables, les services OCR et extraction avec clients simulés, l’isolation
des échecs, les reprises, l’écriture JSON et les interactions de revue React.
Ils n’appellent pas Mistral.

## Modèle de données

Chaque champ extrait contient une `value` typée ou `null`, ainsi qu’une
`evidence` facultative : un court extrait OCR justificatif. Les avertissements
sont séparés des valeurs et précisent le champ concerné, la gravité et, si utile,
les valeurs attendue et affichée.

Chaque résultat conserve `source.fileName`, `processedAt` et son statut.
Une erreur technique figure dans `processingError`, avec étape, code, message
sûr et caractère réessayable ; elle n’est pas une valeur de facture.
Les objets sont stricts et les réponses sont validées à l’exécution.

## Contrôles comptables

- Quantité × prix unitaire HT comparé au total de ligne affiché.
- Somme des totaux de ligne affichés comparée au total HT.
- Total HT × taux de TVA / 100 comparé au montant de TVA.
- Total HT + TVA comparé au total TTC.

Les montants sont convertis en centimes entiers avec `Math.round(montant * 100)`.
Les produits sont arrondis au centime après multiplication, en conservant les
quantités décimales. Les comparaisons tolèrent un écart d’un centime.
Un contrôle est ignoré si une donnée nécessaire est nulle ; aucun sous-total
n’est calculé à partir de lignes incomplètes.

**Exemple Studio Botanica :** la ligne affiche 4 × 95 = 285, alors que le montant
attendu est 380. La somme des lignes affichées vaut 925, contre un total HT affiché
de 1040. Les valeurs 285 et 1040 sont conservées et deux avertissements sont
générés. La TVA reste contrôlée à partir du total HT affiché.

## Gestion des erreurs et sécurité

Les secrets restent dans `.env`, ignoré par Git ; aucun secret n’est commité.
Les résultats générés sont également ignorés. Les messages techniques sont sûrs,
sans clé, URL signée, contenu OCR ni trace d’exécution.

Les reprises sont limitées à trois tentatives, avec attentes de 500 puis 1000 ms,
sans attente après le dernier échec. Les erreurs non réessayables ne sont pas
relancées. L’isolation par fichier protège la suite du lot.

Les frontières de confiance sont validées : réponse structurée du modèle,
résultats avant écriture et JSON importé dans le navigateur. Le texte OCR et le
nom de fichier sont traités comme des données non fiables, séparées des
instructions système. Cette séparation ne garantit pas, à elle seule,
l’absence d’injection d’instructions ou d’erreur factuelle.

## Limites connues

- Traitement séquentiel et non récursif.
- Ni base de données ni persistance dans l’interface web.
- Aucun aperçu PDF ni workflow de correction manuelle.
- Une reprise OCR répète actuellement le téléversement.
- Remplacement du fichier de sortie non atomique ; aucun point de reprise.
- Documents longs non découpés en segments.
- Qualité factuelle à évaluer sur un jeu de factures annotées : conformité au
  schéma ne signifie pas exactitude des valeurs.
- Compatibilité Mistral en conditions réelles à revalider dès qu’un quota
  fonctionnel ou la clé de projet proposée par JUWA est disponible.

## Passer de 4 à 4 000 factures par mois

Stocker les PDF dans un stockage objet et déposer les travaux dans une file.
Des workers à concurrence bornée traiteraient les étapes, avec idempotence fondée
sur l’empreinte du fichier et stockage persistant des travaux et résultats.

Prévoir des reprises avec attente exponentielle, une file des travaux en échec
définitif et une file de revue humaine. Observer latence, coût et taux d’échec
par étape. Un jeu d’évaluation annoté permettrait de mesurer l’exactitude par
champ, la complétude des lignes et le taux de factures nécessitant une revue,
avant de choisir modèles et seuils opérationnels.

## Choix techniques

- **TypeScript de bout en bout** : mêmes conventions et types entre traitement
  et interface.
- **Contrat Zod partagé** : validation à l’exécution et types dérivés d’une même
  définition.
- **OCR et extraction séparés** : responsabilités distinctes, testables avec
  des clients simulés.
- **Contrôles métier déterministes** : calculs explicables, reproductibles,
  indépendants des réponses du modèle.
- **Import JSON** : interface volontairement simple, sans serveur applicatif
  supplémentaire ni stockage de documents côté web.

Ces choix limitent l’infrastructure et ne
fournissent pas de suivi persistant. Séparer OCR et extraction facilite le
diagnostic, au prix de deux étapes API. Le contrat partagé réduit les divergences
de format sans garantir l’exactitude factuelle des données extraites.

## Temps passé

À renseigner manuellement par Firas.

| Poste                  | Temps                     |
| ---------------------- | ------------------------- |
| B1 — Pipeline          | À compléter avant l’envoi |
| B2 — Interface         | À compléter avant l’envoi |
| Tests et documentation | À compléter avant l’envoi |
| Total                  | À compléter avant l’envoi |

## Statut des appels réels

La validation automatisée hors ligne et les tests unitaires passent.
La première tentative réelle d’OCR a renvoyé **HTTP 429**, signalant la limite
actuelle de l’espace de travail Mistral. L’erreur a été normalisée en
`OCR_RATE_LIMITED` et la commande s’est arrêtée avec un code non nul, comme prévu.
Le diagnostic de quota précis n’a pas été confirmé indépendamment ; ce premier
journal ne permettait pas non plus d’identifier l’opération API en échec.

**Aucun succès du pipeline complet avec l’API réelle n’est revendiqué.**
Aucun résultat réel d’OCR ou d’extraction n’a été généré à la suite de cet échec.
Les quatre PDF n’ont pas été traités avec succès.
Un quota fonctionnel ou la clé proposée par JUWA reste nécessaire pour la
validation finale de bout en bout. Les démonstrations synthétiques de l’interface
ne constituent pas une preuve de réussite de l’extraction réelle.
