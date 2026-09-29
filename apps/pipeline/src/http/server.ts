import { publicProcessingMessage } from './public-error.js';
import { createServer, type IncomingMessage } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PDF_MAX_BYTES,
  PDF_MAX_FILES,
  processInvoicesResponseSchema,
  type ApiErrorResponse,
  type ProcessInvoicesResponse,
} from '@juwa/shared';
import {
  processInvoicePdf,
  type PipelineDependencies,
} from '../batch/process-folder.js';

class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
const maxBody = PDF_MAX_FILES * PDF_MAX_BYTES + 1024 * 1024;
async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBody)
      throw new HttpError(
        413,
        'TOO_LARGE',
        'La requête dépasse la taille autorisée.',
      );
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}
export function createInvoiceServer(
  dependencies: Partial<PipelineDependencies> = {},
) {
  let busy = false;
  return createServer(async (req, res) => {
    const send = (
      status: number,
      body: ProcessInvoicesResponse | ApiErrorResponse,
    ) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(body));
    };
    let directory: string | undefined;
    let acquired = false;
    try {
      if (
        ![
          `127.0.0.1:${req.socket.localPort}`,
          `localhost:${req.socket.localPort}`,
        ].includes(req.headers.host ?? '')
      )
        throw new HttpError(403, 'FORBIDDEN', 'Accès refusé.');
      if (
        req.headers.origin &&
        !['http://localhost:5173', 'http://127.0.0.1:5173'].includes(
          req.headers.origin,
        )
      )
        throw new HttpError(403, 'FORBIDDEN', 'Origine refusée.');
      if (req.url !== '/api/invoices/process')
        throw new HttpError(404, 'NOT_FOUND', 'Route introuvable.');
      if (req.method !== 'POST')
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Utilisez POST.');
      if (busy)
        throw new HttpError(
          429,
          'BUSY',
          'Un traitement est déjà en cours. Réessayez plus tard.',
        );
      busy = true;
      acquired = true;
      const contentType = req.headers['content-type'] ?? '';
      if (!contentType.toLowerCase().startsWith('multipart/form-data;'))
        throw new HttpError(
          415,
          'INVALID_FORMAT',
          'Un envoi multipart/form-data est requis.',
        );
      if (Number(req.headers['content-length']) > maxBody)
        throw new HttpError(
          413,
          'TOO_LARGE',
          'La requête dépasse la taille autorisée.',
        );
      const body = await readBody(req);
      let form;
      try {
        form = await new Request('http://localhost', {
          method: 'POST',
          headers: { 'Content-Type': contentType },
          body: new Uint8Array(body),
        }).formData();
      } catch {
        throw new HttpError(
          400,
          'INVALID_MULTIPART',
          'Envoi multipart invalide.',
        );
      }
      const files = form.getAll('files');
      if (
        !files.length ||
        files.length > PDF_MAX_FILES ||
        [...form.keys()].some((key) => key !== 'files')
      )
        throw new HttpError(
          400,
          'INVALID_COUNT',
          'Envoyez de 1 à 10 PDF dans le champ files.',
        );
      for (const file of files) {
        if (
          typeof file === 'string' ||
          file.type !== 'application/pdf' ||
          !file.name.toLowerCase().endsWith('.pdf')
        )
          throw new HttpError(
            415,
            'INVALID_FORMAT',
            'Seuls les fichiers .pdf de type application/pdf sont acceptés.',
          );
        if (file.size > PDF_MAX_BYTES)
          throw new HttpError(
            413,
            'TOO_LARGE',
            'Chaque PDF doit peser au maximum 10 Mio.',
          );
        if (
          file.size === 0 ||
          Buffer.from(await file.slice(0, 5).arrayBuffer()).toString(
            'ascii',
          ) !== '%PDF-'
        )
          throw new HttpError(
            415,
            'INVALID_FORMAT',
            'Le contenu doit être un PDF.',
          );
      }
      directory = await mkdtemp(join(tmpdir(), 'juwa-http-'));
      const results = [];
      for (const [index, file] of files.entries()) {
        if (typeof file === 'string') continue;
        const path = join(directory, `${index}.pdf`);
        await writeFile(path, new Uint8Array(await file.arrayBuffer()));
        const result = await processInvoicePdf(
          path,
          file.name.replace(/.*[/\\]/, ''),
          dependencies,
        );
        // Only fixed public error text crosses the HTTP boundary.
        if (result.processingError)
          result.processingError.message = publicProcessingMessage(
            result.processingError,
          );
        results.push(result);
      }
      await rm(directory, { recursive: true, force: true });
      directory = undefined;
      send(200, processInvoicesResponseSchema.parse({ results }));
    } catch (error) {
      req.resume();
      const safe =
        error instanceof HttpError
          ? error
          : new HttpError(
              500,
              'INTERNAL_ERROR',
              'Le traitement n’a pas pu aboutir.',
            );
      send(safe.status, { error: { code: safe.code, message: safe.message } });
    } finally {
      if (directory)
        await rm(directory, { recursive: true, force: true }).catch(() => {});
      if (acquired) busy = false;
    }
  });
}
