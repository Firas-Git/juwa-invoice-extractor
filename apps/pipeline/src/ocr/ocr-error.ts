import {
  ConnectionError,
  RequestTimeoutError,
  RequestAbortedError,
  ResponseValidationError,
} from '@mistralai/mistralai/models/errors';

export type OcrOperation = 'file_upload' | 'signed_url' | 'ocr_processing';

export type OcrErrorCode =
  | 'FILE_NOT_FOUND'
  | 'INVALID_FILE_TYPE'
  | 'FILE_READ_ERROR'
  | 'MISSING_API_KEY'
  | 'OCR_RATE_LIMITED'
  | 'OCR_NETWORK_ERROR'
  | 'OCR_API_ERROR'
  | 'OCR_INVALID_RESPONSE'
  | 'OCR_RENDER_FAILED'
  | 'OUTPUT_WRITE_ERROR'
  | 'INVALID_ARGUMENTS';

export class OcrError extends Error {
  constructor(
    public readonly code: OcrErrorCode,
    message: string,
    public readonly retryable: boolean,
    public readonly statusCode?: number,
    public readonly operation?: OcrOperation,
  ) {
    super(message);
    this.name = 'OcrError';
  }
}

export function normalizeOcrError(
  error: unknown,
  operation?: OcrOperation,
): OcrError {
  const normalized = normalizeError(error);
  if (normalized.operation !== undefined || operation === undefined)
    return normalized;
  return new OcrError(
    normalized.code,
    normalized.message,
    normalized.retryable,
    normalized.statusCode,
    operation,
  );
}

export async function runOcrOperation<T>(
  operation: OcrOperation,
  execute: () => Promise<T>,
): Promise<T> {
  try {
    return await execute();
  } catch (error: unknown) {
    throw normalizeOcrError(error, operation);
  }
}

function normalizeError(error: unknown): OcrError {
  if (error instanceof OcrError) return error;
  const statusCode =
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    typeof error.statusCode === 'number'
      ? error.statusCode
      : undefined;
  if (error instanceof ResponseValidationError) {
    return new OcrError(
      'OCR_INVALID_RESPONSE',
      'La réponse OCR reçue est invalide.',
      false,
      statusCode,
    );
  }
  if (statusCode === 429) {
    return new OcrError(
      'OCR_RATE_LIMITED',
      'La limite de requêtes Mistral est atteinte. Réessayez plus tard.',
      true,
      statusCode,
    );
  }
  if (statusCode !== undefined) {
    return new OcrError(
      'OCR_API_ERROR',
      'Le service Mistral a refusé ou échoué à traiter la demande OCR.',
      statusCode === 408 || statusCode >= 500,
      statusCode,
    );
  }
  if (
    error instanceof ConnectionError ||
    error instanceof RequestTimeoutError ||
    error instanceof RequestAbortedError
  ) {
    return new OcrError(
      'OCR_NETWORK_ERROR',
      'La connexion au service Mistral a échoué ou a expiré.',
      true,
    );
  }
  // Never retain the original error: SDK messages can include response bodies.
  return new OcrError(
    'OCR_API_ERROR',
    'Une erreur est survenue pendant la demande OCR.',
    false,
  );
}
