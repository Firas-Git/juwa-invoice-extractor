import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { OcrError } from '../ocr/ocr-error.js';

// Both src/config and dist/config are four directories below the repository.
export const repositoryRoot = fileURLToPath(
  new URL('../../../../', import.meta.url),
);

export interface PipelineConfig {
  mistralApiKey: string;
  mistralLlmModel: string;
}

export function readConfig(environment: NodeJS.ProcessEnv): PipelineConfig {
  const mistralApiKey = environment.MISTRAL_API_KEY?.trim();
  if (!mistralApiKey) {
    throw new OcrError(
      'MISSING_API_KEY',
      'La variable MISTRAL_API_KEY est absente ou vide. Renseignez le fichier .env à la racine.',
      false,
    );
  }
  return {
    mistralApiKey,
    mistralLlmModel:
      environment.MISTRAL_LLM_MODEL?.trim() || 'mistral-small-latest',
  };
}

export function loadConfig(): PipelineConfig {
  config({ path: new URL('../../../../.env', import.meta.url), quiet: true });
  return readConfig(process.env);
}
