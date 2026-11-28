import { z } from 'zod';

/**
 * Knowledge bases: reusable, organisation-scoped reference documents for the character and
 * for the evaluator. Text is extracted in the browser (no paid processing service) and
 * validated, normalised and chunked by the API; the database stores every version.
 */

export const KNOWLEDGE_MIME_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  text: 'text/plain',
  markdown: 'text/markdown',
} as const;

export const KnowledgeMimeTypeSchema = z.enum([
  KNOWLEDGE_MIME_TYPES.pdf,
  KNOWLEDGE_MIME_TYPES.docx,
  KNOWLEDGE_MIME_TYPES.text,
  KNOWLEDGE_MIME_TYPES.markdown,
]);
export type KnowledgeMimeType = z.infer<typeof KnowledgeMimeTypeSchema>;

export const ExtractionMethodSchema = z.enum(['pdf', 'docx', 'text', 'markdown', 'manual']);
export type ExtractionMethod = z.infer<typeof ExtractionMethodSchema>;

/** File extension (lower case, with dot) to type and extraction method. */
export const KNOWLEDGE_FILE_TYPES: Readonly<
  Record<string, { mimeType: KnowledgeMimeType; method: Exclude<ExtractionMethod, 'manual'> }>
> = {
  '.pdf': { mimeType: KNOWLEDGE_MIME_TYPES.pdf, method: 'pdf' },
  '.docx': { mimeType: KNOWLEDGE_MIME_TYPES.docx, method: 'docx' },
  '.txt': { mimeType: KNOWLEDGE_MIME_TYPES.text, method: 'text' },
  '.md': { mimeType: KNOWLEDGE_MIME_TYPES.markdown, method: 'markdown' },
  '.markdown': { mimeType: KNOWLEDGE_MIME_TYPES.markdown, method: 'markdown' },
};

export const METHOD_FOR_MIME: Readonly<
  Record<KnowledgeMimeType, Exclude<ExtractionMethod, 'manual'>>
> = {
  [KNOWLEDGE_MIME_TYPES.pdf]: 'pdf',
  [KNOWLEDGE_MIME_TYPES.docx]: 'docx',
  [KNOWLEDGE_MIME_TYPES.text]: 'text',
  [KNOWLEDGE_MIME_TYPES.markdown]: 'markdown',
};

/**
 * Defaults shown to users. The database (ngg_simulation.app_limits) is authoritative for file
 * size, text and quotas; the API reports the values in force with each knowledge base.
 */
export const KNOWLEDGE_LIMITS = {
  nameMax: 120,
  descriptionMax: 600,
  titleMax: 200,
  fileNameMax: 200,
  maxFileBytes: 10 * 1024 * 1024,
  maxTextChars: 150_000,
  maxPages: 1000,
  searchQueryMax: 500,
  /** A PDF page with fewer readable characters than this counts as an image (scanned). */
  scannedPageChars: 30,
} as const;

export const KnowledgeVersionStatusSchema = z.enum([
  'awaiting_file',
  'awaiting_text',
  'ready',
  'needs_ocr',
  'empty',
  'failed',
]);
export type KnowledgeVersionStatus = z.infer<typeof KnowledgeVersionStatusSchema>;

/** Notes about an extraction, shown to the creator. */
export const ExtractionWarningSchema = z.enum([
  /** Some PDF pages have no text layer (scanned); their content is missing. */
  'partial_scan',
  /** The text file was not UTF-8 and was read as Windows Hebrew (1255). */
  'legacy_encoding',
  /** Tables were flattened to lines of cells. */
  'tables_flattened',
  /** Images and charts carry no text and were skipped. */
  'images_ignored',
  /** Invisible or direction-override characters were removed. */
  'hidden_characters_removed',
  /** The text contains phrases addressed to an AI; they are treated as reference data only. */
  'instruction_like_text',
]);
export type ExtractionWarning = z.infer<typeof ExtractionWarningSchema>;

export const ExtractionFailureSchema = z.enum([
  'unsupported_type',
  'file_too_large',
  'text_too_long',
  'corrupt_file',
  'encrypted_file',
  'unsafe_content',
  'too_many_pages',
  'extraction_error',
]);
export type ExtractionFailure = z.infer<typeof ExtractionFailureSchema>;

export const KnowledgeLanguageSchema = z.enum(['he', 'en', 'mixed', 'unknown']);
export const KnowledgeBaseStatusSchema = z.enum(['active', 'archived']);
export const KnowledgeDocumentStatusSchema = z.enum(['active', 'removed']);

/** Until NGG's privacy review approves other data, documents must be fictional. */
export const KnowledgeDataClassSchema = z.literal('fictional');

const Title = z.string().trim().min(1).max(KNOWLEDGE_LIMITS.titleMax);
const Text = z.string().max(KNOWLEDGE_LIMITS.maxTextChars);

// --------------------------------------------------------------------------------------
// Requests
// --------------------------------------------------------------------------------------

export const KnowledgeBaseCreateSchema = z.strictObject({
  organizationId: z.uuid(),
  name: z.string().trim().min(1).max(KNOWLEDGE_LIMITS.nameMax),
  description: z.string().trim().max(KNOWLEDGE_LIMITS.descriptionMax).default(''),
});
export type KnowledgeBaseCreate = z.input<typeof KnowledgeBaseCreateSchema>;

export const KnowledgeBaseUpdateSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(KNOWLEDGE_LIMITS.nameMax).optional(),
    description: z.string().trim().max(KNOWLEDGE_LIMITS.descriptionMax).optional(),
  })
  .refine((value) => value.name !== undefined || value.description !== undefined, {
    message: 'Nothing to update',
  });

export const KnowledgeFileSchema = z.strictObject({
  fileName: z.string().trim().min(1).max(KNOWLEDGE_LIMITS.fileNameMax),
  mimeType: KnowledgeMimeTypeSchema,
  sizeBytes: z.number().int().min(1),
});
export type KnowledgeFile = z.infer<typeof KnowledgeFileSchema>;

export const KnowledgeFileDocumentCreateSchema = z.strictObject({
  title: Title,
  file: KnowledgeFileSchema,
  dataClassification: KnowledgeDataClassSchema,
});
export type KnowledgeFileDocumentCreate = z.infer<typeof KnowledgeFileDocumentCreateSchema>;

export const KnowledgeTextDocumentCreateSchema = z.strictObject({
  title: Title,
  text: Text.min(1),
  dataClassification: KnowledgeDataClassSchema,
});
export type KnowledgeTextDocumentCreate = z.infer<typeof KnowledgeTextDocumentCreateSchema>;

export const KnowledgeDocumentUpdateSchema = z.strictObject({ title: Title });

/** The browser's extraction result for an uploaded file. The API validates all of it. */
export const KnowledgeExtractionSchema = z
  .strictObject({
    method: ExtractionMethodSchema.exclude(['manual']),
    outcome: z.enum(['ok', 'needs_ocr', 'empty', 'failed']),
    text: Text,
    pageCount: z.number().int().min(0).max(100_000).nullable(),
    pagesWithText: z.number().int().min(0).max(100_000).nullable(),
    warnings: z.array(ExtractionWarningSchema).max(10),
    failure: ExtractionFailureSchema.nullable(),
  })
  .refine((value) => (value.outcome === 'failed') === (value.failure !== null), {
    message: 'A failure code is required exactly when the outcome is failed',
    path: ['failure'],
  });
export type KnowledgeExtraction = z.infer<typeof KnowledgeExtractionSchema>;

/** A manual correction of the extracted text, saved as a new version. */
export const KnowledgeCorrectionSchema = z.strictObject({
  basedOnVersionId: z.uuid(),
  text: Text.min(1),
});

export const KnowledgeSearchRequestSchema = z.strictObject({
  query: z.string().trim().min(1).max(KNOWLEDGE_LIMITS.searchQueryMax),
});

// --------------------------------------------------------------------------------------
// Responses
// --------------------------------------------------------------------------------------

export const KnowledgeBaseSummarySchema = z.strictObject({
  id: z.uuid(),
  organizationId: z.uuid(),
  name: z.string(),
  description: z.string(),
  status: KnowledgeBaseStatusSchema,
  documentCount: z.number().int().min(0),
  readyCount: z.number().int().min(0),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type KnowledgeBaseSummary = z.infer<typeof KnowledgeBaseSummarySchema>;

export const KnowledgeBaseListResponseSchema = z.strictObject({
  knowledgeBases: z.array(KnowledgeBaseSummarySchema),
  /** Organisations where the user may create and edit knowledge bases. */
  editableOrganizationIds: z.array(z.uuid()),
});
export type KnowledgeBaseListResponse = z.infer<typeof KnowledgeBaseListResponseSchema>;

export const KnowledgeVersionSummarySchema = z.strictObject({
  id: z.uuid(),
  versionNo: z.number().int().min(1),
  origin: z.enum(['upload', 'manual', 'correction']),
  status: KnowledgeVersionStatusSchema,
  method: ExtractionMethodSchema.nullable(),
  file: z
    .strictObject({
      name: z.string(),
      mimeType: KnowledgeMimeTypeSchema,
      sizeBytes: z.number().int().min(0),
    })
    .nullable(),
  pageCount: z.number().int().nullable(),
  pagesWithText: z.number().int().nullable(),
  warnings: z.array(ExtractionWarningSchema),
  failure: ExtractionFailureSchema.nullable(),
  language: KnowledgeLanguageSchema.nullable(),
  charCount: z.number().int().min(0),
  chunkCount: z.number().int().min(0),
  createdAt: z.iso.datetime({ offset: true }),
  createdBy: z.string().nullable(),
  isCurrent: z.boolean(),
});
export type KnowledgeVersionSummary = z.infer<typeof KnowledgeVersionSummarySchema>;

export const KnowledgeDocumentSummarySchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  kind: z.enum(['file', 'text']),
  status: KnowledgeDocumentStatusSchema,
  removedAt: z.iso.datetime({ offset: true }).nullable(),
  purgeAfter: z.iso.datetime({ offset: true }).nullable(),
  /** The version used for retrieval (the latest ready one). */
  current: KnowledgeVersionSummarySchema.nullable(),
  /** The most recent version, which may still be processing or may need OCR. */
  latest: KnowledgeVersionSummarySchema,
  versionCount: z.number().int().min(1),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type KnowledgeDocumentSummary = z.infer<typeof KnowledgeDocumentSummarySchema>;

export const KnowledgeLimitsSchema = z.strictObject({
  maxFileBytes: z.number().int().min(1),
  maxTextChars: z.number().int().min(1),
  retentionDays: z.number().int().min(0),
  usedChars: z.number().int().min(0),
  maxCharsPerOrganization: z.number().int().min(1),
});
export type KnowledgeLimits = z.infer<typeof KnowledgeLimitsSchema>;

export const KnowledgeBaseDetailSchema = z.strictObject({
  knowledgeBase: KnowledgeBaseSummarySchema,
  documents: z.array(KnowledgeDocumentSummarySchema),
  limits: KnowledgeLimitsSchema,
  /** Organisation administrators may delete permanently; creators may remove and restore. */
  canDeletePermanently: z.boolean(),
});
export type KnowledgeBaseDetail = z.infer<typeof KnowledgeBaseDetailSchema>;

export const KnowledgeDocumentDetailSchema = z.strictObject({
  document: KnowledgeDocumentSummarySchema,
  versions: z.array(KnowledgeVersionSummarySchema),
});
export type KnowledgeDocumentDetail = z.infer<typeof KnowledgeDocumentDetailSchema>;

/** Returned when a file document or version is registered: the file is uploaded next. */
export const KnowledgeUploadTicketSchema = z.strictObject({
  documentId: z.uuid(),
  versionId: z.uuid(),
  maxBytes: z.number().int().min(1),
});
export type KnowledgeUploadTicket = z.infer<typeof KnowledgeUploadTicketSchema>;

export const KnowledgeVersionTextSchema = z.strictObject({
  versionId: z.uuid(),
  text: z.string(),
  charCount: z.number().int().min(0),
});
export type KnowledgeVersionText = z.infer<typeof KnowledgeVersionTextSchema>;

export const KnowledgeExcerptSchema = z.strictObject({
  knowledgeBaseName: z.string(),
  documentTitle: z.string(),
  versionNo: z.number().int().min(1),
  heading: z.string().nullable(),
  text: z.string(),
});
export type KnowledgeExcerpt = z.infer<typeof KnowledgeExcerptSchema>;

export const KnowledgeSearchResponseSchema = z.strictObject({
  excerpts: z.array(KnowledgeExcerptSchema),
  /** Characters of excerpts returned, within the budget used for the character's context. */
  budgetChars: z.number().int().min(0),
});
export type KnowledgeSearchResponse = z.infer<typeof KnowledgeSearchResponseSchema>;
