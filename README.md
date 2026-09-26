# JUWA Invoice Extractor

Initial recruitment assignment scaffold. No Mistral integration, PDF reading,
uploading, or invoice processing is implemented. Existing PDFs remain untouched.

## Setup

Use Node.js 22.16+ and npm 10+. Run `npm install`, then:

- `npm run build`: build shared declarations, the Node pipeline, and the web app.
- `npm run typecheck`: build shared declarations and check all workspaces.
- `npm run lint`: lint JavaScript and TypeScript; explicit `any` is forbidden.
- `npm test`: run shared schema validation tests.
- `npm run dev`: build shared types and start the Vite web development server.
- `npm run start -w @juwa/pipeline`: run the placeholder after building.
- `npm run format` / `npm run format:check`: format / check formatting.

Rebuild shared after editing its source during development. No environment
variables are required. Future credentials must stay in ignored local environment
files; never place secrets in source code or VITE_ variables.

## Files

| File                                | Purpose                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------ |
| `package.json`                      | Private npm workspace root, shared tools and orchestration scripts.                        |
| `package-lock.json`                 | Generated dependency lockfile for reproducible installation.                               |
| `tsconfig.base.json`                | Common strict TypeScript settings and additional correctness checks.                       |
| `eslint.config.js`                  | ESLint flat configuration, TypeScript rules, React hooks rules and Prettier compatibility. |
| `.prettierrc.json`                  | Formatting preferences.                                                                    |
| `.prettierignore`                   | Excludes generated assets, lockfile and PDFs from formatting.                              |
| `.gitignore`                        | Excludes dependencies, build outputs, logs and local environment files.                    |
| `.env.example`                      | Secret-free environment guidance.                                                          |
| `vitest.config.ts`                  | Node-based unit test discovery.                                                            |
| `README.md`                         | Setup, commands, scope and file inventory.                                                 |
| `packages/shared/package.json`      | Shared package exports, build scripts and Zod dependency.                                  |
| `packages/shared/tsconfig.json`     | Node-compatible ESM and declaration output configuration.                                  |
| `packages/shared/src/index.ts`      | Strict initial-status schema and its inferred TypeScript type.                             |
| `packages/shared/src/index.test.ts` | Checks valid status and rejects malformed or extra fields.                                 |
| `apps/pipeline/package.json`        | Node pipeline scripts and shared workspace dependency.                                     |
| `apps/pipeline/tsconfig.json`       | Strict Node ESM compilation configuration.                                                 |
| `apps/pipeline/src/index.ts`        | Placeholder entry point that validates and prints initial status.                          |
| `apps/web/package.json`             | React, Vite and shared workspace dependencies and scripts.                                 |
| `apps/web/tsconfig.json`            | Strict browser TypeScript and JSX configuration.                                           |
| `apps/web/vite.config.ts`           | Vite React plugin configuration.                                                           |
| `apps/web/index.html`               | HTML page and React mount point.                                                           |
| `apps/web/src/main.tsx`             | React bootstrap with a checked mount element.                                              |
| `apps/web/src/App.tsx`              | Minimal placeholder page using the shared status contract.                                 |

Generated `dist/` directories contain build artifacts and `node_modules/`
contains installed dependencies; both are ignored. No commits are made by setup.
