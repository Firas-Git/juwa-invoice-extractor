import {
  ConnectionError,
  RequestTimeoutError,
  RequestAbortedError,
} from '@mistralai/mistralai/models/errors';

export type ExtractionErrorCode =
  | 'EMPTY_OCR_CONTENT'
  | 'LLM_RATE_LIMITED'
  | 'LLM_NETWORK_ERROR'
  | 'LLM_API_ERROR'
  | 'LLM_EMPTY_RESPONSE'
  | 'LLM_INVALID_JSON'
  | 'LLM_SCHEMA_VALIDATION_FAILED';

export class ExtractionError extends Error {
  constructor(
    public readonly code: ExtractionErrorCode,
    message: string,
    public readonly retryable: boolean,
    public readonly statusCode?: number,
    public readonly issuePaths: string[] = [],
  ) {
    super(message);
    this.name = 'ExtractionError';
  }
}

export function normalizeExtractionError(error: unknown): ExtractionError {
  if (error instanceof ExtractionError) return error;
  const status =
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    typeof error.statusCode === 'number'
      ? error.statusCode
      : undefined;
  if (status === 429)
    return new ExtractionError(
      'LLM_RATE_LIMITED',
      'La limite de requêtes Mistral est atteinte.',
      true,
      status,
    );
  if (status !== undefined)
    return new ExtractionError(
      'LLM_API_ERROR',
      'Le service Mistral a échoué à extraire la facture.',
      status === 408 || status >= 500,
      status,
    );
  if (
    error instanceof ConnectionError ||
    error instanceof RequestTimeoutError ||
    error instanceof RequestAbortedError
  ) {
    return new ExtractionError(
      'LLM_NETWORK_ERROR',
      'La connexion à Mistral a échoué ou a expiré.',
      true,
    );
  }
  return new ExtractionError(
    'LLM_API_ERROR',
    'Une erreur est survenue pendant l’extraction.',
    false,
  );
}
