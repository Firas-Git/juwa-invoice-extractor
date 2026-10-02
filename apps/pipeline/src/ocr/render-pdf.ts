import { createCanvas } from '@napi-rs/canvas';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { OcrError } from './ocr-error.js';

export const standardFontDataUrl =
  join(
    dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')),
    'standard_fonts',
  ).replaceAll('\\', '/') + '/';

/** Supplemental evidence only: never substitute this text for an invoice value. */
export async function readNativePdfText(content: Uint8Array): Promise<string> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data: Uint8Array.from(content),
    standardFontDataUrl,
  });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const text = await page.getTextContent();
      pages.push(
        text.items
          .map((item) =>
            'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '',
          )
          .join(''),
      );
      page.cleanup();
    }
    return pages.join('\n');
  } catch {
    throw new OcrError(
      'OCR_RENDER_FAILED',
      'Impossible de lire la couche texte du PDF pour vérifier les désignations.',
      false,
    );
  } finally {
    await task.destroy();
  }
}

export interface RenderedPage {
  index: number;
  png: Uint8Array;
  nativeText: string;
}

/** Render visible page content only; the PNG contains no selectable text layer. */
export async function* renderPdfPages(
  content: Uint8Array,
): AsyncGenerator<RenderedPage> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data: Uint8Array.from(content),
    standardFontDataUrl,
  });
  try {
    const pdf = await task.promise;
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const text = await page.getTextContent();
      const nativeText = text.items
        .map((item) =>
          'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '',
        )
        .join('');
      const viewport = page.getViewport({ scale: 3 }); // 216 dpi, no text-layer shortcut.
      const width = Math.ceil(viewport.width);
      const height = Math.ceil(viewport.height);
      if (width * height > 16_000_000)
        throw new Error('Page exceeds rendering limit');
      const canvas = createCanvas(width, height);
      try {
        await page.render({
          canvas: canvas as unknown as Parameters<
            typeof page.render
          >[0]['canvas'],
          viewport,
        }).promise;
        yield {
          index: number - 1,
          png: await canvas.encode('png'),
          nativeText,
        };
      } finally {
        canvas.width = 1;
        canvas.height = 1;
        page.cleanup();
      }
    }
  } catch {
    throw new OcrError(
      'OCR_RENDER_FAILED',
      'Impossible de vérifier les pages rendues du PDF.',
      false,
    );
  } finally {
    await task.destroy();
  }
}
