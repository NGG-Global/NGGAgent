import { METHOD_FOR_MIME } from '@ngg/shared';
import type { ExtractionMethod, KnowledgeVersionSummary } from '@ngg/shared';

/** The kind of content a version holds: the file type, or typed text. */
export function versionType(version: KnowledgeVersionSummary): ExtractionMethod {
  return version.file ? METHOD_FOR_MIME[version.file.mimeType] : 'manual';
}
