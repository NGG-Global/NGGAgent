import type { ExtractionLimits } from './types';
import { ExtractionError } from './types';

/** The parts of pdf.js used here (kept structural so tests can use the Node build). */
export interface PdfTextItem {
  str: string;
  hasEOL?: boolean;
  height?: number;
  transform?: number[];
}
interface PdfPage {
  getTextContent(): Promise<{ items: (PdfTextItem | { type: string })[] }>;
  cleanup?(): void;
}
interface PdfDocument {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  destroy?(): Promise<void>;
}
export interface PdfLib {
  getDocument(params: Record<string, unknown>): { promise: Promise<PdfDocument> };
}

export interface PdfText {
  text: string;
  pageCount: number;
  pagesWithText: number;
}

function pageText(items: (PdfTextItem | { type: string })[]): string {
  let text = '';
  let lastY: number | null = null;
  let lastHeight = 0;
  let lineBreak = false;
  for (const item of items) {
    if (!('str' in item)) continue;
    const y = item.transform?.[5];
    if (lineBreak && item.str !== '') {
      // A wider vertical gap than a normal line marks a new paragraph.
      const gap = lastY !== null && y !== undefined ? Math.abs(lastY - y) : 0;
      text += lastHeight > 0 && gap > lastHeight * 1.8 ? '\n\n' : '\n';
      lineBreak = false;
    }
    text += item.str;
    if (item.str !== '') {
      if (y !== undefined) lastY = y;
      if (item.height) lastHeight = item.height;
    }
    if (item.hasEOL) lineBreak = true;
  }
  return text.trim();
}

/**
 * Text of a PDF's text layer, page by page. pdf.js returns right-to-left runs in logical
 * order, so Hebrew reads correctly. Pages without a text layer (scanned images) yield almost
 * nothing: they are counted, so the caller can say that OCR would be needed. Scripts in the
 * PDF are never run and fonts are not rendered.
 */
export async function extractPdf(
  data: Uint8Array,
  lib: PdfLib,
  limits: ExtractionLimits,
): Promise<PdfText> {
  let doc: PdfDocument;
  try {
    doc = await lib.getDocument({
      data,
      isEvalSupported: false,
      enableXfa: false,
      disableFontFace: true,
      useSystemFonts: false,
      stopAtErrors: false,
    }).promise;
  } catch (error) {
    const name = (error as { name?: string }).name;
    throw new ExtractionError(name === 'PasswordException' ? 'encrypted_file' : 'corrupt_file');
  }
  try {
    if (doc.numPages > limits.maxPages) throw new ExtractionError('too_many_pages');
    const pages: string[] = [];
    let pagesWithText = 0;
    let total = 0;
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      const text = pageText((await page.getTextContent()).items);
      page.cleanup?.();
      if (text.replace(/\s/g, '').length >= limits.scannedPageChars) pagesWithText += 1;
      pages.push(text);
      total += text.length;
      if (total > limits.maxTextChars * 1.5) throw new ExtractionError('text_too_long');
    }
    return {
      text: pages.filter(Boolean).join('\n\n'),
      pageCount: doc.numPages,
      pagesWithText,
    };
  } finally {
    await doc.destroy?.();
  }
}

/** pdf.js for the browser, loaded on demand with its worker from this site. */
export async function browserPdfLib(): Promise<PdfLib> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs as unknown as PdfLib;
}
