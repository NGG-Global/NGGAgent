import { ExtractionError } from './types';

export interface DecodedText {
  text: string;
  legacyEncoding: boolean;
}

/**
 * Text files: UTF-8 (with or without a byte order mark), UTF-16 with a byte order mark, or
 * the legacy Windows Hebrew code page (1255) that older Israeli systems still export.
 * Binary content (NUL bytes) is refused.
 */
export function decodeText(bytes: Uint8Array): DecodedText {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), legacyEncoding: false };
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), legacyEncoding: false };
  }
  if (bytes.subarray(0, 8192).includes(0)) throw new ExtractionError('unsupported_type');
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), legacyEncoding: false };
  } catch {
    return { text: new TextDecoder('windows-1255').decode(bytes), legacyEncoding: true };
  }
}

/**
 * Markdown keeps its headings (they guide chunking) and text; images, raw HTML tags and
 * link targets are dropped because they are not reference content.
 */
export function markdownToText(markdown: string): string {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[A-Za-z][^>]*>/g, '')
    .replace(/^```[^\n]*$/gm, '');
}
