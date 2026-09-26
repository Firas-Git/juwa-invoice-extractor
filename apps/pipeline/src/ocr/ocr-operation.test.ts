import { Mistral } from '@mistralai/mistralai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMistralClient } from './ocr-service.js';
import { normalizeOcrError, OcrError, runOcrOperation } from './ocr-error.js';
import { reportOcrFailure } from './ocr-cli.js';

afterEach(() => vi.restoreAllMocks());

describe('operation tracking at the SDK boundary', () => {
  it.each([
    ['file_upload', 'téléversement du PDF'],
    ['signed_url', 'récupération de l’URL sécurisée'],
    ['ocr_processing', 'traitement OCR'],
  ] as const)(
    'attributes HTTP 429 to %s and reports a safe label',
    async (operation, label) => {
      const sdk = new Mistral({
        apiKey: 'unit-test-placeholder',
        retryConfig: { strategy: 'none' },
      });
      const failure = {
        statusCode: 429,
        message: 'SECRET_KEY SIGNED_URL REQUEST_BODY PDF_CONTENTS',
      };
      const upload = vi.spyOn(sdk.files, 'upload').mockRejectedValue(failure);
      const signedUrl = vi
        .spyOn(sdk.files, 'getSignedUrl')
        .mockRejectedValue(failure);
      const processOcr = vi
        .spyOn(sdk.ocr, 'process')
        .mockRejectedValue(failure);
      const client = createMistralClient('unit-test-placeholder', sdk);
      const execute = () => {
        if (operation === 'file_upload')
          return client.upload('test.pdf', new Uint8Array());
        if (operation === 'signed_url') return client.signedUrl('file-id');
        return client.process('https://example.com/signed.pdf');
      };
      const caught: unknown = await execute().catch((error: unknown) => error);
      expect(caught).toBeInstanceOf(OcrError);
      expect(caught).toMatchObject({
        operation,
        code: 'OCR_RATE_LIMITED',
        statusCode: 429,
        retryable: true,
      });
      expect(upload).toHaveBeenCalledTimes(operation === 'file_upload' ? 1 : 0);
      expect(signedUrl).toHaveBeenCalledTimes(
        operation === 'signed_url' ? 1 : 0,
      );
      expect(processOcr).toHaveBeenCalledTimes(
        operation === 'ocr_processing' ? 1 : 0,
      );

      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const previousExitCode = process.exitCode;
      try {
        reportOcrFailure(caught);
        expect(process.exitCode).toBe(1);
        expect(log).toHaveBeenCalledExactlyOnceWith(
          `Erreur [OCR_RATE_LIMITED] (HTTP 429) (étape : ${label}) : La limite de requêtes Mistral est atteinte. Réessayez plus tard.`,
        );
      } finally {
        process.exitCode = previousExitCode;
      }
    },
  );

  it('preserves an existing operation through repeated normalization', () => {
    const error = normalizeOcrError({ statusCode: 429 }, 'file_upload');
    expect(normalizeOcrError(error)).toBe(error);
    expect(normalizeOcrError(error, 'ocr_processing')).toBe(error);
  });

  it('adds an operation to an existing error without changing its other fields', () => {
    const error = new OcrError('OCR_API_ERROR', 'Échec du service.', true, 503);
    expect(normalizeOcrError(error, 'signed_url')).toMatchObject({
      code: error.code,
      message: error.message,
      statusCode: 503,
      retryable: true,
      operation: 'signed_url',
    });
    expect(error.operation).toBeUndefined();
  });

  it('returns successful operation results unchanged', async () => {
    const result = { id: 'test-id' };
    await expect(
      runOcrOperation('file_upload', async () => result),
    ).resolves.toBe(result);
  });
});
