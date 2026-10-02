import { expect, it } from 'vitest';
import {
  renderPdfPages,
  standardFontDataUrl,
  readNativePdfText,
} from './render-pdf.js';
import { conflictsWithNativeLine } from '../batch/description-review.js';

// Actual synthetic PDF: visible text plus optional conflicting invisible text.
function pdf(hidden = ''): Uint8Array {
  const stream = `BT /F1 18 Tf 20 100 Td (TEST-42 sealed valve) Tj ET\n${hidden ? `BT /F1 18 Tf 3 Tr 20 100 Td (${hidden}) Tj ET` : ''}`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 150] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let text = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, i) => {
    offsets.push(text.length);
    text += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const start = text.length;
  text += `xref\n0 6\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('')}trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${start}\n%%EOF`;
  return new TextEncoder().encode(text);
}

it('renders identical visible pixels despite a corrupted/conflicting invisible text layer', async () => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const damaged = pdf('SYNTH seated valve corrupted text');
  const task = getDocument({ data: damaged.slice(), standardFontDataUrl });
  try {
    const page = await (await task.promise).getPage(1);
    const text = await page.getTextContent();
    expect(
      text.items.some(
        (item) => 'str' in item && item.str.includes('corrupted'),
      ),
    ).toBe(true);
  } finally {
    await task.destroy();
  }
  const clean = [];
  for await (const page of renderPdfPages(pdf())) clean.push(page);
  const conflict = [];
  for await (const page of renderPdfPages(damaged)) conflict.push(page);
  expect(conflict[0]?.png).toEqual(clean[0]?.png);
  expect(conflict[0]?.png.slice(0, 8)).toEqual(
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  );
});

it('detects a reference-matched native/OCR conflict without choosing replacement wording', async () => {
  const native = await readNativePdfText(pdf('Corrupted supplementary text'));
  expect(conflictsWithNativeLine('TEST-42 seated valve', native)).toBe(true);
  expect(conflictsWithNativeLine('TEST-42 sealed valve', native)).toBe(false);
});

it('fails safely when the PDF cannot be parsed', async () => {
  await expect(
    readNativePdfText(new TextEncoder().encode('%PDF-invalid')),
  ).rejects.toMatchObject({ code: 'OCR_RENDER_FAILED', retryable: false });
});
