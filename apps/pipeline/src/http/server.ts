import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { tmpdir } from 'node:os';
import {
  PDF_LIMITS,
  processInvoicesResponseSchema,
  type HttpErrorResponse,
  type ProcessInvoicesResponse,
  invoiceProcessingResultSchema,
} from '@juwa/shared';
import {
  processInvoiceFile,
  type PipelineDependencies,
} from '../batch/process-file.js';

class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const maxBody = PDF_LIMITS.maxFiles * PDF_LIMITS.maxFileBytes + 64 * 1024;
function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBody) {
        chunks.length = 0;
        reject(
          new HttpError(
            413,
            'UPLOAD_TOO_LARGE',
            'Le volume des fichiers dépasse la limite autorisée.',
          ),
        );
      } else chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', () =>
      reject(
        new HttpError(400, 'INVALID_UPLOAD', 'Le transfert a été interrompu.'),
      ),
    );
    request.on('aborted', () =>
      reject(
        new HttpError(400, 'INVALID_UPLOAD', 'Le transfert a été interrompu.'),
      ),
    );
  });
}
function send(
  response: ServerResponse,
  status: number,
  body: ProcessInvoicesResponse | HttpErrorResponse,
) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(body));
}

export function createInvoiceServer(
  dependencies: Partial<PipelineDependencies> = {},
  temporaryRoot = tmpdir(),
) {
  let busy = false;
  return createServer((request, response) => {
    void (async () => {
      let ownsSlot = false;
      try {
        // Loopback binding, Host and Origin checks also protect against browser
        // cross-origin requests and DNS rebinding. No permissive CORS headers.
        if (
          !/^(localhost|127\.0\.0\.1):\d+$/.test(request.headers.host ?? '') ||
          (request.headers.origin !== undefined &&
            !['http://localhost:5173', 'http://127.0.0.1:5173'].includes(
              request.headers.origin,
            )) ||
          request.headers['sec-fetch-site'] === 'cross-site'
        ) {
          throw new HttpError(
            403,
            'ORIGIN_FORBIDDEN',
            'Origine de la requête non autorisée.',
          );
        }
        if (request.url !== '/api/invoices/process')
          throw new HttpError(404, 'NOT_FOUND', 'Adresse introuvable.');
        if (request.method !== 'POST')
          throw new HttpError(
            405,
            'METHOD_NOT_ALLOWED',
            'Méthode non autorisée.',
          );
        if (busy)
          throw new HttpError(
            429,
            'SERVER_BUSY',
            'Un traitement est déjà en cours. Réessayez après sa fin.',
          );
        const contentType = request.headers['content-type'] ?? '';
        if (!contentType.toLowerCase().startsWith('multipart/form-data;'))
          throw new HttpError(
            415,
            'INVALID_UPLOAD',
            'Envoyez des fichiers PDF au format multipart.',
          );
        if (Number(request.headers['content-length'] ?? 0) > maxBody)
          throw new HttpError(
            413,
            'UPLOAD_TOO_LARGE',
            'Le volume des fichiers dépasse la limite autorisée.',
          );
        busy = true;
        ownsSlot = true;
        const body = await readBody(request);
        let form: FormData;
        try {
          form = await new Request('http://localhost/upload', {
            method: 'POST',
            headers: { 'Content-Type': contentType },
            body: new Blob([new Uint8Array(body)]),
          }).formData();
        } catch {
          throw new HttpError(
            400,
            'INVALID_UPLOAD',
            'Le transfert de fichiers est invalide.',
          );
        }
        const entries = [...form.entries()];
        if (entries.length < 1 || entries.length > PDF_LIMITS.maxFiles)
          throw new HttpError(
            400,
            'FILE_COUNT',
            'Sélectionnez de 1 à 5 fichiers PDF.',
          );
        const files: File[] = [];
        for (const [key, value] of entries) {
          if (
            key !== 'files' ||
            typeof value === 'string' ||
            value.type !== 'application/pdf' ||
            extname(value.name).toLowerCase() !== '.pdf' ||
            /[/\\]/.test(value.name) ||
            Array.from(value.name).some(
              (character) => character.charCodeAt(0) < 32,
            ) ||
            !value.name.trim()
          ) {
            throw new HttpError(
              415,
              'INVALID_FILE_TYPE',
              'Chaque fichier doit être un PDF avec le type application/pdf.',
            );
          }
          if (value.size === 0 || value.size > PDF_LIMITS.maxFileBytes)
            throw new HttpError(
              413,
              'FILE_TOO_LARGE',
              'Chaque PDF doit être non vide et ne pas dépasser 5 Mio.',
            );
          if ((await value.slice(0, 5).text()) !== '%PDF-')
            throw new HttpError(
              415,
              'INVALID_FILE_TYPE',
              'Un fichier ne contient pas un en-tête PDF valide.',
            );
          files.push(value);
        }
        const temporaryDirectory = await mkdtemp(
          join(temporaryRoot, 'juwa-upload-'),
        );
        const results: ProcessInvoicesResponse['results'] = [];
        try {
          for (const [index, file] of files.entries()) {
            // Server-generated paths prevent collisions and path traversal.
            const path = join(temporaryDirectory, index + '.pdf');
            try {
              await writeFile(path, new Uint8Array(await file.arrayBuffer()));
              results.push(
                await processInvoiceFile(path, file.name, dependencies),
              );
            } catch {
              results.push(
                invoiceProcessingResultSchema.parse({
                  source: { fileName: file.name },
                  status: 'failed',
                  extractedData: null,
                  warnings: [],
                  processingError: {
                    stage: 'unknown',
                    code: 'PROCESSING_FAILED',
                    message: 'Le traitement de ce fichier a échoué.',
                    retryable: false,
                  },
                  processedAt: new Date().toISOString(),
                }),
              );
            }
          }
        } finally {
          await rm(temporaryDirectory, { recursive: true, force: true });
        }
        send(response, 200, processInvoicesResponseSchema.parse({ results }));
      } catch (error: unknown) {
        const safe =
          error instanceof HttpError
            ? error
            : new HttpError(
                500,
                'SERVER_ERROR',
                'Le serveur ne peut pas traiter cette demande.',
              );
        send(response, safe.status, {
          error: { code: safe.code, message: safe.message },
        });
      } finally {
        if (ownsSlot) busy = false;
      }
    })();
  });
}
