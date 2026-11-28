import { KNOWLEDGE_FILE_TYPES, KNOWLEDGE_LIMITS, normalizeKnowledgeText } from '@ngg/shared';
import type { ExtractionWarning, KnowledgeMimeType } from '@ngg/shared';
import { extractDocx } from './ooxml';
import { browserPdfLib, extractPdf } from './pdf';
import type { PdfLib } from './pdf';
import { decodeText, markdownToText } from './text';
import type { ExtractionLimits, ExtractionResult } from './types';
import { ExtractionError, warningsOf } from './types';

export type { ExtractionLimits, ExtractionResult } from './types';

export const DEFAULT_EXTRACTION_LIMITS: ExtractionLimits = {
  maxTextChars: KNOWLEDGE_LIMITS.maxTextChars,
  maxPages: KNOWLEDGE_LIMITS.maxPages,
  maxPartBytes: 30 * 1024 * 1024,
  maxUnzippedBytes: 60 * 1024 * 1024,
  scannedPageChars: KNOWLEDGE_LIMITS.scannedPageChars,
};

export interface ExtractableFile {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface FileType {
  mimeType: KnowledgeMimeType;
  method: ExtractionResult['method'];
}

/** The file's type from its extension, or null if knowledge bases do not accept it. */
export function knowledgeFileType(name: string): FileType | null {
  const match = /\.[A-Za-z0-9]+$/.exec(name.trim());
  return match ? (KNOWLEDGE_FILE_TYPES[match[0].toLowerCase()] ?? null) : null;
}

/** The first bytes must match the extension (a renamed file is refused). */
function contentMatches(method: ExtractionResult['method'], bytes: Uint8Array): boolean {
  if (method === 'pdf') return String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-';
  if (method === 'docx') {
    const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf; // password-protected Office file
    return (
      ole || (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04)
    );
  }
  return true;
}

export interface ExtractOptions {
  limits?: ExtractionLimits;
  /** Defaults to pdf.js loaded on demand in the browser. */
  pdf?: () => Promise<PdfLib>;
}

function failed(
  method: ExtractionResult['method'],
  failure: ExtractionError['failure'],
): ExtractionResult {
  return {
    method,
    outcome: 'failed',
    text: '',
    pageCount: null,
    pagesWithText: null,
    warnings: [],
    failure,
  };
}

/**
 * Extracts readable text in the browser, so the server does no document parsing. The
 * result is checked again by the API (limits, normalisation, chunking); nothing here is
 * trusted by the server.
 */
export async function extractKnowledgeFile(
  file: ExtractableFile,
  options: ExtractOptions = {},
): Promise<ExtractionResult> {
  const limits = options.limits ?? DEFAULT_EXTRACTION_LIMITS;
  const type = knowledgeFileType(file.name);
  if (!type) return failed('text', 'unsupported_type');
  const { method } = type;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!contentMatches(method, bytes)) throw new ExtractionError('unsupported_type');

    let raw = '';
    let pageCount: number | null = null;
    let pagesWithText: number | null = null;
    const warnings: ExtractionWarning[] = [];

    if (method === 'pdf') {
      const result = await extractPdf(bytes, await (options.pdf ?? browserPdfLib)(), limits);
      raw = result.text;
      pageCount = result.pageCount;
      pagesWithText = result.pagesWithText;
      if (pageCount > 0 && pagesWithText === 0) {
        return {
          method,
          outcome: 'needs_ocr',
          text: '',
          pageCount,
          pagesWithText,
          warnings: ['images_ignored'],
          failure: null,
        };
      }
      if (pagesWithText < pageCount) warnings.push('partial_scan');
    } else if (method === 'docx') {
      const result = extractDocx(bytes, limits);
      raw = result.text;
      warnings.push(
        ...warningsOf(['tables_flattened', result.tables], ['images_ignored', result.images]),
      );
    } else {
      const decoded = decodeText(bytes);
      raw = method === 'markdown' ? markdownToText(decoded.text) : decoded.text;
      if (decoded.legacyEncoding) warnings.push('legacy_encoding');
    }

    const { text, hiddenRemoved } = normalizeKnowledgeText(raw);
    if (hiddenRemoved) warnings.push('hidden_characters_removed');
    if (text.length > limits.maxTextChars) throw new ExtractionError('text_too_long');
    return {
      method,
      outcome: text === '' ? 'empty' : 'ok',
      text,
      pageCount,
      pagesWithText,
      warnings: [...new Set(warnings)],
      failure: null,
    };
  } catch (error) {
    if (error instanceof ExtractionError) return failed(method, error.failure);
    return failed(method, 'extraction_error');
  }
}
