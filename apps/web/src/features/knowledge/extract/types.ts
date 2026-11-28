import type { ExtractionWarning, KnowledgeExtraction } from '@ngg/shared';

/** What every extractor returns; the API validates and normalises it again. */
export type ExtractionResult = KnowledgeExtraction;

export interface ExtractionLimits {
  maxTextChars: number;
  maxPages: number;
  /** Largest uncompressed size accepted for one part of a Word file. */
  maxPartBytes: number;
  /** Largest total uncompressed size accepted for a Word file. */
  maxUnzippedBytes: number;
  /** A PDF page with fewer characters than this has no usable text layer. */
  scannedPageChars: number;
}

export class ExtractionError extends Error {
  constructor(readonly failure: NonNullable<KnowledgeExtraction['failure']>) {
    super(failure);
    this.name = 'ExtractionError';
  }
}

export function warningsOf(...flags: [ExtractionWarning, boolean][]): ExtractionWarning[] {
  return flags.filter(([, on]) => on).map(([warning]) => warning);
}
