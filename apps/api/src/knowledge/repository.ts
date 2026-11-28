import { METHOD_FOR_MIME } from '@ngg/shared';
import type {
  ExtractionFailure,
  ExtractionWarning,
  KnowledgeBaseCreate,
  KnowledgeBaseDetail,
  KnowledgeBaseListResponse,
  KnowledgeBaseSummary,
  KnowledgeDocumentDetail,
  KnowledgeDocumentSummary,
  KnowledgeExtraction,
  KnowledgeFile,
  KnowledgeLimits,
  KnowledgeMimeType,
  KnowledgeUploadTicket,
  KnowledgeVersionSummary,
  KnowledgeVersionText,
} from '@ngg/shared';
import type { Database, SqlClient, UserRequest } from '../db/database';
import { AppError } from '../http/errors';
import type { Chunk } from './text';
import { prepareKnowledgeText } from './text';

/**
 * Knowledge base persistence in schema ngg_simulation, always as the signed-in creator:
 * every query runs inside begin_user_request, so row level security decides access
 * (organisation administrators and creators manage documents; viewers see base names only).
 * The database also enforces quotas, version numbering, immutability and retention.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LIST_LIMIT = 300;

const FILE_NAME_FOR_MIME: Record<KnowledgeMimeType, string> = {
  'application/pdf': 'original.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'original.docx',
  'text/plain': 'original.txt',
  'text/markdown': 'original.md',
};

export function requireUuid(value: string, what: string): string {
  if (!UUID.test(value)) throw new AppError('not_found', `${what} not found`);
  return value;
}

function requireAccess(request: UserRequest): void {
  if (request.status === 'rate_limited') throw new AppError('rate_limited', 'Too many requests');
  if (request.status !== 'ok') {
    throw new AppError('no_app_access', 'This account has no access to NGG Simulation Studio');
  }
}

const iso = (value: Date | string) => new Date(value).toISOString();
const isoOrNull = (value: Date | string | null) => (value === null ? null : iso(value));

interface BaseRecord extends Record<string, unknown> {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  status: 'active' | 'archived';
  document_count: number;
  ready_count: number;
  updated_at: Date | string;
}

const BASE_SELECT = `
  select kb.id, kb.organization_id, kb.name, kb.description, kb.status, kb.updated_at,
         (select count(*) from ngg_simulation.knowledge_sources s
           where s.knowledge_base_id = kb.id and s.status = 'active')::int as document_count,
         (select count(*) from ngg_simulation.knowledge_sources s
           where s.knowledge_base_id = kb.id and s.status = 'active'
             and s.current_version_id is not null)::int as ready_count
    from ngg_simulation.knowledge_bases kb`;

function toBase(record: BaseRecord): KnowledgeBaseSummary {
  return {
    id: record.id,
    organizationId: record.organization_id,
    name: record.name,
    description: record.description,
    status: record.status,
    documentCount: Number(record.document_count),
    readyCount: Number(record.ready_count),
    updatedAt: iso(record.updated_at),
  };
}

interface VersionRecord extends Record<string, unknown> {
  id: string;
  source_id: string;
  version_no: number;
  origin: KnowledgeVersionSummary['origin'];
  status: KnowledgeVersionSummary['status'];
  extraction_method: KnowledgeVersionSummary['method'];
  page_count: number | null;
  pages_with_text: number | null;
  warnings: string[];
  failure_code: string | null;
  language: KnowledgeVersionSummary['language'];
  char_count: number;
  chunk_count: number;
  created_at: Date | string;
  created_by_name: string | null;
  file_name: string | null;
  mime_type: KnowledgeMimeType | null;
  size_bytes: string | number | null;
  is_current: boolean;
}

const VERSION_SELECT = `
  select v.id, v.source_id, v.version_no, v.origin, v.status, v.extraction_method, v.page_count,
         v.pages_with_text, v.warnings, v.failure_code, v.language, v.char_count, v.created_at,
         p.display_name as created_by_name,
         f.display_name as file_name, f.mime_type, f.size_bytes,
         (select count(*) from ngg_simulation.knowledge_chunks c where c.version_id = v.id)::int as chunk_count,
         coalesce(s.current_version_id = v.id, false) as is_current
    from ngg_simulation.knowledge_versions v
    join ngg_simulation.knowledge_sources s on s.id = v.source_id
    left join ngg_simulation.knowledge_documents f on f.id = v.file_id
    left join ngg_simulation.profiles p on p.user_id = v.created_by`;

function toVersion(record: VersionRecord): KnowledgeVersionSummary {
  return {
    id: record.id,
    versionNo: Number(record.version_no),
    origin: record.origin,
    status: record.status,
    method: record.extraction_method,
    file:
      record.file_name && record.mime_type
        ? {
            name: record.file_name,
            mimeType: record.mime_type,
            sizeBytes: Number(record.size_bytes ?? 0),
          }
        : null,
    pageCount: record.page_count,
    pagesWithText: record.pages_with_text,
    warnings: record.warnings as ExtractionWarning[],
    failure: record.failure_code as ExtractionFailure | null,
    language: record.language,
    charCount: Number(record.char_count),
    chunkCount: Number(record.chunk_count),
    createdAt: iso(record.created_at),
    createdBy: record.created_by_name,
    isCurrent: record.is_current,
  };
}

interface SourceRecord extends Record<string, unknown> {
  id: string;
  knowledge_base_id: string;
  organization_id: string;
  title: string;
  kind: 'file' | 'text';
  status: 'active' | 'removed';
  removed_at: Date | string | null;
  purge_after: Date | string | null;
  updated_at: Date | string;
  version_count: number;
}

const SOURCE_SELECT = `
  select s.id, s.knowledge_base_id, s.organization_id, s.title, s.kind, s.status, s.removed_at,
         s.purge_after, s.updated_at,
         (select count(*) from ngg_simulation.knowledge_versions v where v.source_id = s.id)::int as version_count
    from ngg_simulation.knowledge_sources s`;

function toDocument(
  record: SourceRecord,
  versions: KnowledgeVersionSummary[],
): KnowledgeDocumentSummary {
  const sorted = [...versions].sort((a, b) => b.versionNo - a.versionNo);
  const latest = sorted[0];
  if (!latest) throw new AppError('internal_error', 'Document without versions');
  return {
    id: record.id,
    title: record.title,
    kind: record.kind,
    status: record.status,
    removedAt: isoOrNull(record.removed_at),
    purgeAfter: isoOrNull(record.purge_after),
    current: sorted.find((version) => version.isCurrent) ?? null,
    latest,
    versionCount: Number(record.version_count),
    updatedAt: iso(record.updated_at),
  };
}

/** Magic bytes: the uploaded bytes must be the type that was registered. */
export function contentMatchesType(bytes: Uint8Array, mimeType: KnowledgeMimeType): boolean {
  const method = METHOD_FOR_MIME[mimeType];
  if (method === 'pdf') return String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-';
  if (method === 'docx') {
    if (!(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04)) {
      return false;
    }
    // The ZIP's central directory (at the end) names the main part: a renamed PowerPoint or
    // other ZIP file is refused.
    const tail = new TextDecoder('latin1').decode(
      bytes.subarray(Math.max(0, bytes.length - 262_144)),
    );
    return tail.includes('word/document.xml');
  }
  return !bytes.subarray(0, 8192).includes(0);
}

interface Limits {
  maxFileBytes: number;
  maxTextChars: number;
  retentionDays: number;
  maxCharsPerOrganization: number;
}

/** Outcome of saving text into a version (the version's final status). */
type SaveOutcome = 'ready' | 'needs_ocr' | 'empty' | 'failed';

export class KnowledgeRepository {
  constructor(private readonly db: Database) {}

  private as<T>(userId: string, fn: (sql: SqlClient) => Promise<T>): Promise<T> {
    return this.db.asUser(userId, async (sql, request) => {
      requireAccess(request);
      return fn(sql);
    });
  }

  private async limits(sql: SqlClient): Promise<Limits> {
    const [row] = await sql.query<{
      max_document_bytes: string | number;
      max_knowledge_chars_per_version: number;
      knowledge_removal_retention_days: number;
      max_knowledge_chars_per_org: string | number;
    }>(
      `select max_document_bytes, max_knowledge_chars_per_version, knowledge_removal_retention_days,
              max_knowledge_chars_per_org
         from ngg_simulation.app_limits`,
    );
    if (!row) throw new AppError('internal_error', 'Limits are not configured');
    return {
      maxFileBytes: Number(row.max_document_bytes),
      maxTextChars: row.max_knowledge_chars_per_version,
      retentionDays: row.knowledge_removal_retention_days,
      maxCharsPerOrganization: Number(row.max_knowledge_chars_per_org),
    };
  }

  private async base(sql: SqlClient, id: string): Promise<KnowledgeBaseSummary> {
    const [record] = await sql.query<BaseRecord>(`${BASE_SELECT} where kb.id = $1`, [id]);
    if (!record) throw new AppError('not_found', 'Knowledge base not found');
    return toBase(record);
  }

  private async requireEditor(
    sql: SqlClient,
    organizationId: string,
    admin = false,
  ): Promise<void> {
    const [row] = await sql.query<{ ok: boolean }>(
      `select ngg_simulation.has_org_role($1, $2::text[]) as ok`,
      [organizationId, admin ? ['org_admin'] : ['org_admin', 'creator']],
    );
    if (!row?.ok) throw new AppError('forbidden', 'Not allowed in this organisation');
  }

  private async source(sql: SqlClient, id: string): Promise<SourceRecord> {
    const [record] = await sql.query<SourceRecord>(`${SOURCE_SELECT} where s.id = $1`, [id]);
    if (!record) throw new AppError('not_found', 'Document not found');
    return record;
  }

  /** Versions of the given documents, grouped by document id (newest first). */
  private async versions(
    sql: SqlClient,
    sourceIds: readonly string[],
  ): Promise<Map<string, KnowledgeVersionSummary[]>> {
    const grouped = new Map<string, KnowledgeVersionSummary[]>();
    if (sourceIds.length === 0) return grouped;
    const records = await sql.query<VersionRecord>(
      `${VERSION_SELECT} where v.source_id = any ($1::uuid[]) order by v.version_no desc`,
      [sourceIds],
    );
    for (const record of records) {
      const list = grouped.get(record.source_id) ?? [];
      list.push(toVersion(record));
      grouped.set(record.source_id, list);
    }
    return grouped;
  }

  private async documentSummary(sql: SqlClient, id: string): Promise<KnowledgeDocumentSummary> {
    const record = await this.source(sql, id);
    return toDocument(record, (await this.versions(sql, [id])).get(id) ?? []);
  }

  // ------------------------------------------------------------------------------------
  // Knowledge bases
  // ------------------------------------------------------------------------------------

  async list(userId: string): Promise<KnowledgeBaseListResponse> {
    return this.as(userId, async (sql) => {
      const records = await sql.query<BaseRecord>(
        `${BASE_SELECT} order by kb.status, kb.updated_at desc limit ${LIST_LIMIT}`,
      );
      const editable = await sql.query<{ id: string }>(
        `select id from ngg_simulation.actor_org_ids(array['org_admin', 'creator']) as id`,
      );
      return {
        knowledgeBases: records.map(toBase),
        editableOrganizationIds: editable.map((row) => row.id),
      };
    });
  }

  async create(userId: string, input: KnowledgeBaseCreate): Promise<KnowledgeBaseSummary> {
    return this.as(userId, async (sql) => {
      await this.requireEditor(sql, input.organizationId);
      const [row] = await sql.query<{ id: string }>(
        `insert into ngg_simulation.knowledge_bases (organization_id, name, description)
         values ($1, $2, $3) returning id`,
        [input.organizationId, input.name, input.description ?? ''],
      );
      if (!row) throw new AppError('internal_error', 'Knowledge base was not created');
      return this.base(sql, row.id);
    });
  }

  async update(
    userId: string,
    id: string,
    changes: { name?: string | undefined; description?: string | undefined },
  ): Promise<KnowledgeBaseSummary> {
    return this.as(userId, async (sql) => {
      const current = await this.base(sql, id);
      await this.requireEditor(sql, current.organizationId);
      await sql.query(
        `update ngg_simulation.knowledge_bases
            set name = coalesce($2, name), description = coalesce($3, description)
          where id = $1`,
        [id, changes.name ?? null, changes.description ?? null],
      );
      return this.base(sql, id);
    });
  }

  async setArchived(userId: string, id: string, archived: boolean): Promise<KnowledgeBaseSummary> {
    return this.as(userId, async (sql) => {
      const current = await this.base(sql, id);
      await this.requireEditor(sql, current.organizationId);
      await sql.query(`update ngg_simulation.knowledge_bases set status = $2 where id = $1`, [
        id,
        archived ? 'archived' : 'active',
      ]);
      return this.base(sql, id);
    });
  }

  async detail(userId: string, id: string): Promise<KnowledgeBaseDetail> {
    return this.as(userId, async (sql) => {
      const knowledgeBase = await this.base(sql, id);
      await this.requireEditor(sql, knowledgeBase.organizationId);
      const sources = await sql.query<SourceRecord>(
        `${SOURCE_SELECT} where s.knowledge_base_id = $1 order by s.status, s.updated_at desc limit ${LIST_LIMIT}`,
        [id],
      );
      const versions = await this.versions(
        sql,
        sources.map((source) => source.id),
      );
      const limits = await this.limits(sql);
      const [used] = await sql.query<{ chars: string | number }>(
        `select coalesce(sum(char_count), 0) as chars from ngg_simulation.knowledge_versions
          where organization_id = $1`,
        [knowledgeBase.organizationId],
      );
      const [admin] = await sql.query<{ ok: boolean }>(
        `select ngg_simulation.has_org_role($1, array['org_admin']) as ok`,
        [knowledgeBase.organizationId],
      );
      const knowledgeLimits: KnowledgeLimits = {
        maxFileBytes: limits.maxFileBytes,
        maxTextChars: limits.maxTextChars,
        retentionDays: limits.retentionDays,
        usedChars: Number(used?.chars ?? 0),
        maxCharsPerOrganization: limits.maxCharsPerOrganization,
      };
      return {
        knowledgeBase,
        documents: sources.map((source) => toDocument(source, versions.get(source.id) ?? [])),
        limits: knowledgeLimits,
        canDeletePermanently: admin?.ok === true,
      };
    });
  }

  /** Storage paths of every file of a knowledge base (for permanent deletion). */
  async filePaths(userId: string, knowledgeBaseId: string): Promise<string[]> {
    return this.as(userId, async (sql) => {
      const rows = await sql.query<{ storage_path: string }>(
        `select storage_path from ngg_simulation.knowledge_documents
          where knowledge_base_id = $1 and status <> 'pending_upload'`,
        [knowledgeBaseId],
      );
      return rows.map((row) => row.storage_path);
    });
  }

  /** Permanent deletion of an archived knowledge base (organisation administrators). */
  async deleteBase(userId: string, id: string, removeFiles: (paths: string[]) => Promise<void>) {
    return this.as(userId, async (sql) => {
      const current = await this.base(sql, id);
      await this.requireEditor(sql, current.organizationId, true);
      if (current.status !== 'archived') {
        throw new AppError('conflict', 'Archive the knowledge base before deleting it');
      }
      const files = await sql.query<{ storage_path: string }>(
        `select storage_path from ngg_simulation.knowledge_documents where knowledge_base_id = $1`,
        [id],
      );
      // Files first: if Storage refuses, nothing is deleted from the database.
      await removeFiles(files.map((file) => file.storage_path));
      await sql.query(`delete from ngg_simulation.knowledge_sources where knowledge_base_id = $1`, [
        id,
      ]);
      await sql.query(
        `delete from ngg_simulation.knowledge_documents where knowledge_base_id = $1`,
        [id],
      );
      await sql.query(`delete from ngg_simulation.knowledge_bases where id = $1`, [id]);
    });
  }

  // ------------------------------------------------------------------------------------
  // Documents and versions
  // ------------------------------------------------------------------------------------

  private async registerFile(
    sql: SqlClient,
    organizationId: string,
    knowledgeBaseId: string,
    file: KnowledgeFile,
  ): Promise<string> {
    const limits = await this.limits(sql);
    if (file.sizeBytes > limits.maxFileBytes) {
      throw new AppError('payload_too_large', 'The file is larger than allowed');
    }
    const [row] = await sql.query<{ id: string }>(
      `insert into ngg_simulation.knowledge_documents
         (organization_id, knowledge_base_id, display_name, file_name, mime_type, size_bytes, data_classification)
       values ($1, $2, $3, $4, $5, $6, 'fictional') returning id`,
      [
        organizationId,
        knowledgeBaseId,
        file.fileName.slice(0, 200),
        FILE_NAME_FOR_MIME[file.mimeType],
        file.mimeType,
        file.sizeBytes,
      ],
    );
    if (!row) throw new AppError('internal_error', 'File was not registered');
    return row.id;
  }

  async createFileDocument(
    userId: string,
    knowledgeBaseId: string,
    input: { title: string; file: KnowledgeFile },
  ): Promise<KnowledgeUploadTicket> {
    return this.as(userId, async (sql) => {
      const base = await this.base(sql, knowledgeBaseId);
      await this.requireEditor(sql, base.organizationId);
      const fileId = await this.registerFile(sql, base.organizationId, knowledgeBaseId, input.file);
      const [source] = await sql.query<{ id: string }>(
        `insert into ngg_simulation.knowledge_sources (organization_id, knowledge_base_id, title, kind, data_classification)
         values ($1, $2, $3, 'file', 'fictional') returning id`,
        [base.organizationId, knowledgeBaseId, input.title],
      );
      if (!source) throw new AppError('internal_error', 'Document was not created');
      const [version] = await sql.query<{ id: string }>(
        `insert into ngg_simulation.knowledge_versions (organization_id, source_id, origin, file_id, status)
         values ($1, $2, 'upload', $3, 'awaiting_file') returning id`,
        [base.organizationId, source.id, fileId],
      );
      if (!version) throw new AppError('internal_error', 'Version was not created');
      return { documentId: source.id, versionId: version.id, maxBytes: input.file.sizeBytes };
    });
  }

  async createFileVersion(
    userId: string,
    documentId: string,
    file: KnowledgeFile,
  ): Promise<KnowledgeUploadTicket> {
    return this.as(userId, async (sql) => {
      const source = await this.source(sql, documentId);
      await this.requireEditor(sql, source.organization_id);
      if (source.status !== 'active') throw new AppError('conflict', 'Restore the document first');
      const fileId = await this.registerFile(
        sql,
        source.organization_id,
        source.knowledge_base_id,
        file,
      );
      const [version] = await sql.query<{ id: string }>(
        `insert into ngg_simulation.knowledge_versions (organization_id, source_id, origin, file_id, status)
         values ($1, $2, 'upload', $3, 'awaiting_file') returning id`,
        [source.organization_id, documentId, fileId],
      );
      if (!version) throw new AppError('internal_error', 'Version was not created');
      return { documentId, versionId: version.id, maxBytes: file.sizeBytes };
    });
  }

  /** The registered file of a version awaiting its upload. */
  async pendingUpload(
    userId: string,
    versionId: string,
  ): Promise<{ path: string; mimeType: KnowledgeMimeType; sizeBytes: number; fileId: string }> {
    return this.as(userId, async (sql) => {
      const [row] = await sql.query<{
        storage_path: string;
        mime_type: KnowledgeMimeType;
        size_bytes: string | number;
        file_id: string;
        status: string;
        file_status: string;
        organization_id: string;
      }>(
        `select f.storage_path, f.mime_type, f.size_bytes, f.id as file_id, v.status, f.status as file_status,
                v.organization_id
           from ngg_simulation.knowledge_versions v
           join ngg_simulation.knowledge_documents f on f.id = v.file_id
          where v.id = $1`,
        [versionId],
      );
      if (!row) throw new AppError('not_found', 'Version not found');
      await this.requireEditor(sql, row.organization_id);
      if (row.status !== 'awaiting_file' || row.file_status !== 'pending_upload') {
        throw new AppError('conflict', 'The file was already uploaded');
      }
      return {
        path: row.storage_path,
        mimeType: row.mime_type,
        sizeBytes: Number(row.size_bytes),
        fileId: row.file_id,
      };
    });
  }

  async rejectUpload(userId: string, versionId: string, fileId: string): Promise<void> {
    await this.as(userId, async (sql) => {
      await sql.query(
        `update ngg_simulation.knowledge_documents set status = 'rejected' where id = $1`,
        [fileId],
      );
      await sql.query(
        `update ngg_simulation.knowledge_versions set status = 'failed', failure_code = 'unsupported_type'
          where id = $1`,
        [versionId],
      );
    });
  }

  async uploadCompleted(userId: string, versionId: string, fileId: string): Promise<void> {
    await this.as(userId, async (sql) => {
      await sql.query(
        `update ngg_simulation.knowledge_documents set status = 'ready' where id = $1`,
        [fileId],
      );
      await sql.query(
        `update ngg_simulation.knowledge_versions set status = 'awaiting_text' where id = $1`,
        [versionId],
      );
    });
  }

  /** Writes text, passages and status into a version, and makes it current when ready. */
  private async saveText(
    sql: SqlClient,
    version: { id: string; sourceId: string; organizationId: string; knowledgeBaseId: string },
    fields: {
      method: KnowledgeExtraction['method'] | 'manual';
      outcome: KnowledgeExtraction['outcome'];
      text: string;
      pageCount: number | null;
      pagesWithText: number | null;
      warnings: readonly ExtractionWarning[];
      failure: ExtractionFailure | null;
    },
  ): Promise<SaveOutcome> {
    const prepared = prepareKnowledgeText(fields.text);
    let outcome: SaveOutcome =
      fields.outcome === 'failed'
        ? 'failed'
        : fields.outcome === 'needs_ocr'
          ? 'needs_ocr'
          : prepared.text === ''
            ? 'empty'
            : 'ready';
    // The browser's claim is checked: a PDF with pages but almost no text needs OCR.
    if (
      outcome === 'ready' &&
      fields.method === 'pdf' &&
      (fields.pageCount ?? 0) > 0 &&
      prepared.text.replace(/\s/g, '').length < 20
    ) {
      outcome = 'needs_ocr';
    }
    const warnings = [...new Set([...fields.warnings, ...prepared.warnings])].slice(0, 20);
    const keepText = outcome === 'ready';
    await sql.query(
      `update ngg_simulation.knowledge_versions
          set extraction_method = $2, page_count = $3, pages_with_text = $4, warnings = $5::text[],
              failure_code = $6, language = $7, content = $8
        where id = $1`,
      [
        version.id,
        fields.method,
        fields.pageCount,
        fields.pagesWithText,
        warnings,
        outcome === 'failed' ? (fields.failure ?? 'extraction_error') : null,
        keepText ? prepared.language : null,
        keepText ? prepared.text : null,
      ],
    );
    if (keepText) await this.insertChunks(sql, version, prepared.chunks);
    await sql.query(`update ngg_simulation.knowledge_versions set status = $2 where id = $1`, [
      version.id,
      outcome,
    ]);
    if (outcome === 'ready') {
      await sql.query(
        `update ngg_simulation.knowledge_sources set current_version_id = $1 where id = $2`,
        [version.id, version.sourceId],
      );
      // Passages of earlier versions are no longer searched; their text stays in the version.
      await sql.query(
        `delete from ngg_simulation.knowledge_chunks where source_id = $1 and version_id <> $2`,
        [version.sourceId, version.id],
      );
    }
    return outcome;
  }

  private async insertChunks(
    sql: SqlClient,
    version: { id: string; sourceId: string; organizationId: string; knowledgeBaseId: string },
    chunks: readonly Chunk[],
  ): Promise<void> {
    if (chunks.length === 0) return;
    await sql.query(
      `insert into ngg_simulation.knowledge_chunks
         (organization_id, knowledge_base_id, source_id, version_id, ordinal, heading, content, char_start, char_end)
       select $1, $2, $3, $4, c.ordinal, c.heading, c.content, c.char_start, c.char_end
         from rows from (pg_catalog.unnest($5::int[]), pg_catalog.unnest($6::text[]),
                         pg_catalog.unnest($7::text[]), pg_catalog.unnest($8::int[]),
                         pg_catalog.unnest($9::int[]))
              as c (ordinal, heading, content, char_start, char_end)`,
      [
        version.organizationId,
        version.knowledgeBaseId,
        version.sourceId,
        version.id,
        chunks.map((chunk) => chunk.ordinal),
        chunks.map((chunk) => chunk.heading),
        chunks.map((chunk) => chunk.content),
        chunks.map((chunk) => chunk.start),
        chunks.map((chunk) => chunk.end),
      ],
    );
  }

  async submitExtraction(
    userId: string,
    versionId: string,
    extraction: KnowledgeExtraction,
  ): Promise<KnowledgeDocumentSummary> {
    return this.as(userId, async (sql) => {
      const [row] = await sql.query<{
        id: string;
        source_id: string;
        organization_id: string;
        knowledge_base_id: string;
        status: string;
        mime_type: KnowledgeMimeType | null;
        file_status: string | null;
      }>(
        `select v.id, v.source_id, v.organization_id, s.knowledge_base_id, v.status, f.mime_type,
                f.status as file_status
           from ngg_simulation.knowledge_versions v
           join ngg_simulation.knowledge_sources s on s.id = v.source_id
           left join ngg_simulation.knowledge_documents f on f.id = v.file_id
          where v.id = $1`,
        [versionId],
      );
      if (!row) throw new AppError('not_found', 'Version not found');
      await this.requireEditor(sql, row.organization_id);
      if (!['awaiting_text', 'failed'].includes(row.status) || row.file_status !== 'ready') {
        throw new AppError('conflict', 'This version is not waiting for its text');
      }
      if (!row.mime_type || METHOD_FOR_MIME[row.mime_type] !== extraction.method) {
        throw new AppError('validation_failed', 'The extraction does not match the file type');
      }
      if (extraction.outcome === 'needs_ocr' && extraction.method !== 'pdf') {
        throw new AppError('validation_failed', 'Only PDF files can need OCR');
      }
      const limits = await this.limits(sql);
      if (extraction.text.length > limits.maxTextChars) {
        throw new AppError('payload_too_large', 'The text is longer than allowed');
      }
      await this.saveText(
        sql,
        {
          id: row.id,
          sourceId: row.source_id,
          organizationId: row.organization_id,
          knowledgeBaseId: row.knowledge_base_id,
        },
        {
          method: extraction.method,
          outcome: extraction.outcome,
          text: extraction.outcome === 'ok' ? extraction.text : '',
          pageCount: extraction.method === 'pdf' ? extraction.pageCount : null,
          pagesWithText: extraction.method === 'pdf' ? extraction.pagesWithText : null,
          warnings: extraction.warnings,
          failure: extraction.failure,
        },
      );
      return this.documentSummary(sql, row.source_id);
    });
  }

  async createTextDocument(
    userId: string,
    knowledgeBaseId: string,
    input: { title: string; text: string },
  ): Promise<KnowledgeDocumentSummary> {
    return this.as(userId, async (sql) => {
      const base = await this.base(sql, knowledgeBaseId);
      await this.requireEditor(sql, base.organizationId);
      const [source] = await sql.query<{ id: string }>(
        `insert into ngg_simulation.knowledge_sources (organization_id, knowledge_base_id, title, kind, data_classification)
         values ($1, $2, $3, 'text', 'fictional') returning id`,
        [base.organizationId, knowledgeBaseId, input.title],
      );
      if (!source) throw new AppError('internal_error', 'Document was not created');
      const id = await this.newTextVersion(sql, {
        organizationId: base.organizationId,
        sourceId: source.id,
        origin: 'manual',
        fileId: null,
        basedOn: null,
      });
      const outcome = await this.saveText(
        sql,
        { id, sourceId: source.id, organizationId: base.organizationId, knowledgeBaseId },
        manualFields(input.text),
      );
      if (outcome !== 'ready') throw new AppError('validation_failed', 'The text is empty');
      return this.documentSummary(sql, source.id);
    });
  }

  private async newTextVersion(
    sql: SqlClient,
    input: {
      organizationId: string;
      sourceId: string;
      origin: 'manual' | 'correction';
      fileId: string | null;
      basedOn: string | null;
    },
  ): Promise<string> {
    const [version] = await sql.query<{ id: string }>(
      `insert into ngg_simulation.knowledge_versions
         (organization_id, source_id, origin, file_id, based_on_version_id, status)
       values ($1, $2, $3, $4, $5, 'awaiting_text') returning id`,
      [input.organizationId, input.sourceId, input.origin, input.fileId, input.basedOn],
    );
    if (!version) throw new AppError('internal_error', 'Version was not created');
    return version.id;
  }

  /** A corrected text becomes a new, current version; the corrected one stays as it was. */
  async correct(
    userId: string,
    documentId: string,
    input: { basedOnVersionId: string; text: string },
  ): Promise<KnowledgeDocumentSummary> {
    return this.as(userId, async (sql) => {
      const source = await this.source(sql, documentId);
      await this.requireEditor(sql, source.organization_id);
      if (source.status !== 'active') throw new AppError('conflict', 'Restore the document first');
      const [base] = await sql.query<{ file_id: string | null; status: string }>(
        `select file_id, status from ngg_simulation.knowledge_versions where id = $1 and source_id = $2`,
        [input.basedOnVersionId, documentId],
      );
      if (!base) throw new AppError('not_found', 'Version not found');
      if (!['ready', 'needs_ocr', 'empty'].includes(base.status)) {
        throw new AppError('conflict', 'This version cannot be corrected');
      }
      const id = await this.newTextVersion(sql, {
        organizationId: source.organization_id,
        sourceId: documentId,
        origin: 'correction',
        fileId: base.file_id,
        basedOn: input.basedOnVersionId,
      });
      const outcome = await this.saveText(
        sql,
        {
          id,
          sourceId: documentId,
          organizationId: source.organization_id,
          knowledgeBaseId: source.knowledge_base_id,
        },
        manualFields(input.text),
      );
      if (outcome !== 'ready') throw new AppError('validation_failed', 'The text is empty');
      return this.documentSummary(sql, documentId);
    });
  }

  async document(userId: string, documentId: string): Promise<KnowledgeDocumentDetail> {
    return this.as(userId, async (sql) => {
      const record = await this.source(sql, documentId);
      await this.requireEditor(sql, record.organization_id);
      const versions = (await this.versions(sql, [documentId])).get(documentId) ?? [];
      return { document: toDocument(record, versions), versions };
    });
  }

  async versionText(userId: string, versionId: string): Promise<KnowledgeVersionText> {
    return this.as(userId, async (sql) => {
      const [row] = await sql.query<{
        id: string;
        content: string | null;
        organization_id: string;
      }>(
        `select id, content, organization_id from ngg_simulation.knowledge_versions where id = $1`,
        [versionId],
      );
      if (!row) throw new AppError('not_found', 'Version not found');
      await this.requireEditor(sql, row.organization_id);
      const text = row.content ?? '';
      return { versionId: row.id, text, charCount: text.length };
    });
  }

  async versionFile(
    userId: string,
    versionId: string,
  ): Promise<{ path: string; mimeType: KnowledgeMimeType; fileName: string }> {
    return this.as(userId, async (sql) => {
      const [row] = await sql.query<{
        storage_path: string;
        mime_type: KnowledgeMimeType;
        display_name: string;
        organization_id: string;
      }>(
        `select f.storage_path, f.mime_type, f.display_name, v.organization_id
           from ngg_simulation.knowledge_versions v
           join ngg_simulation.knowledge_documents f on f.id = v.file_id and f.status = 'ready'
          where v.id = $1`,
        [versionId],
      );
      if (!row) throw new AppError('not_found', 'File not found');
      await this.requireEditor(sql, row.organization_id);
      return { path: row.storage_path, mimeType: row.mime_type, fileName: row.display_name };
    });
  }

  async renameDocument(userId: string, documentId: string, title: string) {
    return this.as(userId, async (sql) => {
      const source = await this.source(sql, documentId);
      await this.requireEditor(sql, source.organization_id);
      await sql.query(`update ngg_simulation.knowledge_sources set title = $2 where id = $1`, [
        documentId,
        title,
      ]);
      return this.documentSummary(sql, documentId);
    });
  }

  /** Removal is reversible until the retention date; removed documents are not searched. */
  async setRemoved(userId: string, documentId: string, removed: boolean) {
    return this.as(userId, async (sql) => {
      const source = await this.source(sql, documentId);
      await this.requireEditor(sql, source.organization_id);
      await sql.query(`update ngg_simulation.knowledge_sources set status = $2 where id = $1`, [
        documentId,
        removed ? 'removed' : 'active',
      ]);
      return this.documentSummary(sql, documentId);
    });
  }

  /**
   * Permanent deletion of a removed document and all its versions and files (organisation
   * administrators). With `expiredOnly`, only documents past their retention date.
   */
  async deleteDocuments(
    userId: string,
    selector: { documentId: string } | { knowledgeBaseId: string; expiredOnly: true },
    removeFiles: (paths: string[]) => Promise<void>,
  ): Promise<number> {
    return this.as(userId, async (sql) => {
      let sources: { id: string; organization_id: string; status: string }[];
      if ('documentId' in selector) {
        sources = await sql.query(
          `select id, organization_id, status from ngg_simulation.knowledge_sources where id = $1`,
          [selector.documentId],
        );
        if (sources.length === 0) throw new AppError('not_found', 'Document not found');
      } else {
        const base = await this.base(sql, selector.knowledgeBaseId);
        await this.requireEditor(sql, base.organizationId, true);
        sources = await sql.query(
          `select id, organization_id, status from ngg_simulation.knowledge_sources
            where knowledge_base_id = $1 and status = 'removed' and purge_after <= pg_catalog.now()
            limit 50`,
          [selector.knowledgeBaseId],
        );
      }
      for (const source of sources) {
        await this.requireEditor(sql, source.organization_id, true);
        if (source.status !== 'removed') {
          throw new AppError('conflict', 'Remove the document before deleting it permanently');
        }
      }
      const ids = sources.map((source) => source.id);
      if (ids.length === 0) return 0;
      const files = await sql.query<{ id: string; storage_path: string }>(
        `select distinct f.id, f.storage_path
           from ngg_simulation.knowledge_versions v
           join ngg_simulation.knowledge_documents f on f.id = v.file_id
          where v.source_id = any ($1::uuid[])`,
        [ids],
      );
      // Files first: if Storage refuses, nothing is deleted from the database.
      await removeFiles(files.map((file) => file.storage_path));
      await sql.query(`delete from ngg_simulation.knowledge_sources where id = any ($1::uuid[])`, [
        ids,
      ]);
      if (files.length > 0) {
        await sql.query(
          `delete from ngg_simulation.knowledge_documents where id = any ($1::uuid[])`,
          [files.map((file) => file.id)],
        );
      }
      return ids.length;
    });
  }
}

function manualFields(text: string) {
  return {
    method: 'manual' as const,
    outcome: 'ok' as const,
    text,
    pageCount: null,
    pagesWithText: null,
    warnings: [] as ExtractionWarning[],
    failure: null,
  };
}
