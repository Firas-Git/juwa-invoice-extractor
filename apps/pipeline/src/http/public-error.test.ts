import { expect, it } from 'vitest';
import { publicProcessingMessage } from './public-error.js';

it.each([
  ['OCR_RATE_LIMITED', true, 'lecture du PDF (HTTP 429)'],
  ['LLM_RATE_LIMITED', true, 'extraction des champs (HTTP 429)'],
  ['OCR_NETWORK_ERROR', true, 'connexion réseau'],
  ['LLM_NETWORK_ERROR', true, 'connexion réseau'],
  ['MISSING_API_KEY', false, 'absente'],
  ['OCR_API_ERROR', true, 'erreur temporaire'],
  ['LLM_API_ERROR', false, 'droits du projet'],
  ['UNEXPECTED_ERROR', false, 'Impossible'],
] as const)(
  'provides a safe distinct message for %s',
  (code, retryable, expected) => {
    const message = publicProcessingMessage({
      code,
      retryable,
      stage: 'ocr',
      message: 'SECRET signed.example stack external body',
    });
    expect(message).toContain(expected);
    expect(message).not.toMatch(/SECRET|signed.example|stack|external body/);
  },
);
