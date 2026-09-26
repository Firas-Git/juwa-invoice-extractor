import { Mistral } from '@mistralai/mistralai';
import type { ChatCompletionRequest } from '@mistralai/mistralai/models/components';
import { extractedInvoiceSchema, type ExtractedInvoice } from '@juwa/shared';
import { loadConfig } from '../config/environment.js';
import {
  ExtractionError,
  normalizeExtractionError,
} from './extraction-error.js';
import {
  EXTRACTION_SYSTEM_PROMPT,
  extractionUserPrompt,
  invoiceOutputSchema,
} from './extraction-prompt.js';

export interface ExtractionChatClient {
  complete(request: ChatCompletionRequest): Promise<unknown>;
}

function completionContent(response: unknown): string {
  if (
    typeof response === 'object' &&
    response !== null &&
    'choices' in response &&
    Array.isArray(response.choices)
  ) {
    const choice: unknown = response.choices[0];
    if (typeof choice === 'object' && choice !== null && 'message' in choice) {
      const message = choice.message;
      if (
        typeof message === 'object' &&
        message !== null &&
        'content' in message &&
        typeof message.content === 'string' &&
        message.content.trim()
      )
        return message.content;
    }
  }
  throw new ExtractionError(
    'LLM_EMPTY_RESPONSE',
    'La réponse du modèle ne contient pas de texte JSON exploitable.',
    false,
  );
}

export function createInvoiceExtractor(
  client: ExtractionChatClient,
  model = 'mistral-small-latest',
) {
  return async function extractInvoiceFromMarkdown(
    markdown: string,
    sourceFileName: string,
  ): Promise<ExtractedInvoice> {
    if (!markdown.trim())
      throw new ExtractionError(
        'EMPTY_OCR_CONTENT',
        'Le texte OCR est vide.',
        false,
      );
    let response: unknown;
    try {
      response = await client.complete({
        model,
        temperature: 0,
        messages: [
          { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
          {
            role: 'user',
            content: extractionUserPrompt(markdown, sourceFileName),
          },
        ],
        responseFormat: {
          type: 'json_schema',
          jsonSchema: {
            name: 'extracted_invoice',
            strict: true,
            schemaDefinition: invoiceOutputSchema,
          },
        },
      });
    } catch (error: unknown) {
      throw normalizeExtractionError(error);
    }
    const content = completionContent(response);
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new ExtractionError(
        'LLM_INVALID_JSON',
        'La réponse du modèle n’est pas un JSON valide.',
        false,
      );
    }
    const result = extractedInvoiceSchema.safeParse(parsed);
    if (!result.success) {
      throw new ExtractionError(
        'LLM_SCHEMA_VALIDATION_FAILED',
        'La réponse ne respecte pas le schéma de facture.',
        false,
        undefined,
        result.error.issues.map(
          (issue) => issue.path.map(String).join('.') || '$',
        ),
      );
    }
    return result.data;
  };
}

export async function extractInvoiceFromMarkdown(
  markdown: string,
  sourceFileName: string,
): Promise<ExtractedInvoice> {
  if (!markdown.trim())
    throw new ExtractionError(
      'EMPTY_OCR_CONTENT',
      'Le texte OCR est vide.',
      false,
    );
  const config = loadConfig();
  const sdk = new Mistral({
    apiKey: config.mistralApiKey,
    retryConfig: { strategy: 'none' },
  });
  return createInvoiceExtractor(
    { complete: (request) => sdk.chat.complete(request) },
    config.mistralLlmModel,
  )(markdown, sourceFileName);
}
