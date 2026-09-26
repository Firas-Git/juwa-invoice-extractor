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
est enregistré dans le JSON, puis chargé manuellement dans l’interface. Le mode
PDF de l’interface réutilise ce traitement et affiche directement les résultats
de l’API locale, sans fichier de résultats permanent.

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

Le mode JSON de l’interface et les tests hors ligne ne nécessitent pas de clé.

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

## Lancer l’interface

```sh
npm run dev
```

La commande compile les packages et lance React sur `127.0.0.1:5173` et l’API
sur `127.0.0.1:3001`. Vite relaie `/api` vers le serveur. `npm run web` conserve
le lancement de React seul pour la démonstration JSON hors ligne.

- **Traiter des factures PDF** : sélectionner ou déposer au maximum 5 PDF de
  5 Mio chacun, retirer les fichiers indésirables, puis lancer le traitement.
  Une clé serveur et un quota Mistral disponible sont nécessaires. La progression
  indique « En attente », « Traitement », « Terminé » ou « Échec ». Les fichiers
  sont envoyés un par un et les résultats apparaissent dès réception.
- **Importer des résultats JSON** : ouvrir un résultat déjà produit, notamment
  `results/invoices.json`. Un fichier synthétique conforme permet aussi une
  démonstration hors ligne, sans clé ni appel Mistral.

Les compteurs et filtres distinguent les factures
validées, à vérifier et en échec. Déplier une carte pour consulter les lignes,
avertissements et extraits de texte source. Les valeurs nulles sont signalées
par « À vérifier ».

Les résultats restent dans la mémoire du navigateur. Le mode PDF appelle l’API
locale ; les appels Mistral et la clé restent côté serveur. Le mode JSON ne fait
aucun appel serveur. Le statut « Validée » indique l’absence d’avertissement
automatique, pas une approbation comptable humaine.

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

`POST /api/invoices/process` accepte un multipart avec des champs `files` et
retourne `{ "results": [...] }`, validé par le contrat partagé. Le serveur vérifie
le MIME `application/pdf`, l’extension, la signature PDF, le nombre et la taille
avant les appels externes. Un lot accepté retourne HTTP 200, même si des factures
sont en échec. Les erreurs de requête utilisent 400/413/415, les origines refusées
403, et un serveur occupé 429. Les erreurs HTTP contiennent seulement un code et
un message sûr. Les temporaires locaux sont supprimés dans un bloc `finally`,
y compris après échec ; cela ne supprime pas les copies téléversées chez Mistral.

L’API écoute uniquement sur loopback, contrôle Host et Origin et ne propose pas
de CORS permissif. Elle est conçue pour un usage local, sans authentification.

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
- Une seule requête HTTP de traitement à la fois. Les multipart sont chargés
  en mémoire, avec un plafond de 25 Mio plus 64 Kio de métadonnées. Pas de reprise
  automatique côté navigateur : une erreur réseau reste signalée dans la file
  sans inventer de résultat. Un arrêt brutal peut laisser un temporaire à nettoyer.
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
- **Deux modes d’entrée** : import JSON hors ligne et traitement PDF via une API
  locale minimale, partageant les composants de revue et le contrat de données.

Ces choix limitent l’infrastructure et ne fournissent pas de suivi persistant.
Séparer OCR et extraction facilite le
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
