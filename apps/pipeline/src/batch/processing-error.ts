import type { ProcessingError } from '@juwa/shared';
import { OcrError } from '../ocr/ocr-error.js';
import { ExtractionError } from '../extraction/extraction-error.js';

export function mapProcessingError(error: unknown): ProcessingError {
  if (error instanceof OcrError) {
    const local = [
      'FILE_NOT_FOUND',
      'INVALID_FILE_TYPE',
      'FILE_READ_ERROR',
    ].includes(error.code);
    return {
      stage: local ? 'file' : 'ocr',
      code: error.code,
      message: error.message,
      retryable: error.retryable,
    };
  }
  if (error instanceof ExtractionError)
    return {
      stage: error.code === 'LLM_SCHEMA_VALIDATION_FAILED' ? 'schema' : 'llm',
      code: error.code,
      message: error.message,
      retryable: error.retryable,
    };
  return {
    stage: 'unknown',
    code: 'UNEXPECTED_ERROR',
    message: 'Une erreur inattendue a empêché le traitement de cette facture.',
    retryable: false,
  };
}

export class BatchError extends Error {
  constructor(
    public readonly code:
      'INVALID_INPUT_DIRECTORY' | 'OUTPUT_WRITE_ERROR' | 'INVALID_ARGUMENTS',
    message: string,
  ) {
    super(message);
    this.name = 'BatchError';
  }
}
