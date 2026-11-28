import { unzipSync } from 'fflate';
import type { ExtractionLimits } from './types';
import { ExtractionError } from './types';

/**
 * Word (.docx) text extraction in the browser: the file is a ZIP of XML parts. Only the part
 * that carries the text is inflated, sizes are bounded (ZIP bombs), and XML with a document
 * type declaration is refused (entity expansion); OOXML parts never have one. Nothing in the
 * file is executed.
 */

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

type Parts = Record<string, Uint8Array>;

function unzipParts(
  data: Uint8Array,
  wanted: (name: string) => boolean,
  limits: ExtractionLimits,
): Parts {
  let total = 0;
  let parts: Parts;
  try {
    parts = unzipSync(data, {
      filter: (file) => {
        if (!wanted(file.name)) return false;
        if (file.originalSize > limits.maxPartBytes) throw new ExtractionError('file_too_large');
        total += file.originalSize;
        if (total > limits.maxUnzippedBytes) throw new ExtractionError('file_too_large');
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    throw new ExtractionError('corrupt_file');
  }
  // Declared sizes can lie: check what was actually inflated.
  let actual = 0;
  for (const part of Object.values(parts)) actual += part.byteLength;
  if (actual > limits.maxUnzippedBytes) throw new ExtractionError('file_too_large');
  return parts;
}

function parseXml(bytes: Uint8Array | undefined): Document {
  if (!bytes) throw new ExtractionError('corrupt_file');
  const text = new TextDecoder('utf-8').decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new ExtractionError('unsafe_content');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) throw new ExtractionError('corrupt_file');
  return doc;
}

function isEncryptedPackage(data: Uint8Array): boolean {
  // Password-protected Office files are OLE compound files, not ZIP archives.
  return data[0] === 0xd0 && data[1] === 0xcf && data[2] === 0x11 && data[3] === 0xe0;
}

function assertZip(data: Uint8Array): void {
  if (isEncryptedPackage(data)) throw new ExtractionError('encrypted_file');
  if (!(data[0] === 0x50 && data[1] === 0x4b)) throw new ExtractionError('unsupported_type');
}

// --------------------------------------------------------------------------------------
// Word
// --------------------------------------------------------------------------------------

export interface OfficeText {
  text: string;
  tables: boolean;
  images: boolean;
}

function headingLevel(paragraph: Element): number {
  const props = paragraph.getElementsByTagNameNS(W, 'pPr')[0];
  if (!props) return 0;
  const outline = props.getElementsByTagNameNS(W, 'outlineLvl')[0]?.getAttributeNS(W, 'val');
  if (outline !== null && outline !== undefined && /^\d$/.test(outline)) return Number(outline) + 1;
  const style = props.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val') ?? '';
  if (/^title$/i.test(style)) return 1;
  const match = /^heading\s*(\d)$/i.exec(style);
  return match ? Number(match[1]) : 0;
}

function runText(paragraph: Element): string {
  let text = '';
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (child.namespaceURI === W) {
        if (child.localName === 't') text += child.textContent ?? '';
        else if (child.localName === 'tab') text += ' ';
        else if (child.localName === 'br' || child.localName === 'cr') text += '\n';
        // Deleted text in tracked changes (w:del / w:delText) is not part of the document.
        else if (child.localName !== 'del' && child.localName !== 'delText') walk(child);
      } else {
        walk(child);
      }
    }
  };
  walk(paragraph);
  return text.trim();
}

export function extractDocx(data: Uint8Array, limits: ExtractionLimits): OfficeText {
  assertZip(data);
  const parts = unzipParts(data, (name) => name === 'word/document.xml', limits);
  const doc = parseXml(parts['word/document.xml']);
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  if (!body) throw new ExtractionError('corrupt_file');

  const blocks: string[] = [];
  let tables = false;
  const visit = (container: Element) => {
    for (const child of Array.from(container.children)) {
      if (child.namespaceURI !== W) continue;
      if (child.localName === 'p') {
        const text = runText(child);
        if (text === '') continue;
        const level = headingLevel(child);
        blocks.push(level > 0 ? `${'#'.repeat(Math.min(level, 6))} ${text}` : text);
      } else if (child.localName === 'tbl') {
        tables = true;
        for (const row of Array.from(child.getElementsByTagNameNS(W, 'tr'))) {
          const cells = Array.from(row.getElementsByTagNameNS(W, 'tc'))
            .map((cell) =>
              Array.from(cell.getElementsByTagNameNS(W, 'p'))
                .map(runText)
                .filter(Boolean)
                .join(' '),
            )
            .filter(Boolean);
          if (cells.length > 0) blocks.push(cells.join(' | '));
        }
      } else if (child.localName === 'sdt') {
        const content = child.getElementsByTagNameNS(W, 'sdtContent')[0];
        if (content) visit(content);
      }
    }
  };
  visit(body);
  const images = doc.getElementsByTagNameNS(W, 'drawing').length > 0;
  return { text: blocks.join('\n\n'), tables, images };
}
