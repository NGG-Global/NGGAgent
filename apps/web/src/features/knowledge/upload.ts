import type { ExtractionFailure, KnowledgeDocumentSummary } from '@ngg/shared';
import { knowledgeApi, toApiRequestError } from '../../lib/api';
import type { ClientErrorCode } from '../../lib/api';
import { DEFAULT_EXTRACTION_LIMITS, extractKnowledgeFile, knowledgeFileType } from './extract';

export type UploadStep = 'queued' | 'extracting' | 'uploading' | 'saving' | 'done' | 'failed';

export type UploadResult =
  | { status: 'done'; document: KnowledgeDocumentSummary }
  | { status: 'failed'; failure: ExtractionFailure }
  | { status: 'error'; code: ClientErrorCode };

export type UploadTarget =
  | { kind: 'document'; knowledgeBaseId: string; title: string }
  | { kind: 'version'; documentId: string };

/**
 * One file into a knowledge base: (1) extract the text in this browser, (2) register the
 * file, (3) upload it to private storage through the API, (4) send the extracted text, which
 * the API checks, normalises and makes searchable. A file that cannot be read is not
 * uploaded at all; a scanned PDF is uploaded and recorded as needing OCR.
 */
export async function uploadKnowledgeFile(
  file: File,
  target: UploadTarget,
  options: { maxTextChars: number; onStep: (step: UploadStep) => void },
): Promise<UploadResult> {
  const type = knowledgeFileType(file.name);
  if (!type) return { status: 'failed', failure: 'unsupported_type' };
  options.onStep('extracting');
  const extraction = await extractKnowledgeFile(file, {
    limits: { ...DEFAULT_EXTRACTION_LIMITS, maxTextChars: options.maxTextChars },
  });
  if (extraction.outcome === 'failed') {
    return { status: 'failed', failure: extraction.failure ?? 'extraction_error' };
  }
  try {
    options.onStep('uploading');
    const meta = { fileName: file.name, mimeType: type.mimeType, sizeBytes: file.size };
    const ticket =
      target.kind === 'document'
        ? await knowledgeApi.registerFile(target.knowledgeBaseId, target.title, meta)
        : await knowledgeApi.registerFileVersion(target.documentId, meta);
    await knowledgeApi.uploadFile(ticket.versionId, file, type.mimeType);
    options.onStep('saving');
    const document = await knowledgeApi.submitExtraction(ticket.versionId, extraction);
    return { status: 'done', document };
  } catch (error) {
    return { status: 'error', code: toApiRequestError(error).code };
  }
}

/** A title from a file name: without the extension, separators as spaces. */
export function titleFromFileName(name: string): string {
  const base = name
    .replace(/\.[^.]+$/, '')
    .replace(/[_]+/g, ' ')
    .trim();
  return (base || name).slice(0, 200);
}
