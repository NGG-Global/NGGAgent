import { Hono } from 'hono';
import type { Context } from 'hono';
import {
  KnowledgeBaseCreateSchema,
  KnowledgeBaseUpdateSchema,
  KnowledgeCorrectionSchema,
  KnowledgeDocumentUpdateSchema,
  KnowledgeExtractionSchema,
  KnowledgeFileDocumentCreateSchema,
  KnowledgeFileSchema,
  KnowledgeSearchRequestSchema,
  KnowledgeTextDocumentCreateSchema,
} from '@ngg/shared';
import type { KnowledgeSearchResponse } from '@ngg/shared';
import type { CreatorSessions } from '../auth/session';
import { AppError } from '../http/errors';
import { requireSameSite } from '../http/same-site';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';
import type { KnowledgeRepository } from '../knowledge/repository';
import { contentMatchesType, requireUuid } from '../knowledge/repository';
import type { KnowledgeRetriever } from '../knowledge/retrieval';
import { RETRIEVAL_BUDGETS } from '../knowledge/retrieval';
import type { KnowledgeStorage } from '../knowledge/storage';

export interface KnowledgeServices {
  sessions: CreatorSessions;
  knowledge: KnowledgeRepository;
  storage: KnowledgeStorage;
  retrieverFor(userId: string): KnowledgeRetriever;
}

export type KnowledgeResolver = (c: Context<AppEnv>) => KnowledgeServices | null;

/** RFC 6266 attachment header that keeps Hebrew file names. */
function attachment(fileName: string): string {
  const ascii = fileName.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 100) || 'document';
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/**
 * Knowledge bases on the database (`/api/knowledge`), for signed-in creators. Text is
 * extracted in the browser; the API validates, normalises and chunks it, stores originals
 * in the private bucket as the creator, and searches with PostgreSQL full-text search.
 * Every write must come from this site. Demo mode has no knowledge storage.
 */
export function knowledgeRoutes(resolve: KnowledgeResolver) {
  const services = (c: Context<AppEnv>): KnowledgeServices => {
    const found = resolve(c);
    if (!found) throw new AppError('not_implemented', 'Knowledge bases need sign-in');
    return found;
  };
  const reader = async (c: Context<AppEnv>) => (await services(c).sessions.authenticate(c)).id;
  const writer = async (c: Context<AppEnv>) => {
    requireSameSite(c);
    return reader(c);
  };
  /** For Storage calls made as the creator. */
  const writerWithToken = async (c: Context<AppEnv>) => {
    requireSameSite(c);
    const { user, accessToken } = await services(c).sessions.authenticateWithToken(c);
    return { userId: user.id, accessToken };
  };
  const repo = (c: Context<AppEnv>) => services(c).knowledge;
  const id = (c: Context<AppEnv>, what: string) => requireUuid(c.req.param('id') ?? '', what);

  return (
    new Hono<AppEnv>()
      // ---------------------------------------------------------------- knowledge bases
      .get('/bases', async (c) => c.json(await repo(c).list(await reader(c))))
      .post('/bases', async (c) => {
        const user = await writer(c);
        const body = await readJson(c, KnowledgeBaseCreateSchema);
        return c.json(await repo(c).create(user, body), 201);
      })
      .get('/bases/:id', async (c) =>
        c.json(await repo(c).detail(await reader(c), id(c, 'Knowledge base'))),
      )
      .patch('/bases/:id', async (c) => {
        const user = await writer(c);
        const body = await readJson(c, KnowledgeBaseUpdateSchema);
        return c.json(await repo(c).update(user, id(c, 'Knowledge base'), body));
      })
      .post('/bases/:id/archive', async (c) =>
        c.json(await repo(c).setArchived(await writer(c), id(c, 'Knowledge base'), true)),
      )
      .post('/bases/:id/restore', async (c) =>
        c.json(await repo(c).setArchived(await writer(c), id(c, 'Knowledge base'), false)),
      )
      .delete('/bases/:id', async (c) => {
        const { userId, accessToken } = await writerWithToken(c);
        await repo(c).deleteBase(userId, id(c, 'Knowledge base'), (paths) =>
          services(c).storage.remove(paths, accessToken),
        );
        return c.body(null, 204);
      })
      .post('/bases/:id/documents/text', async (c) => {
        const user = await writer(c);
        const body = await readJson(c, KnowledgeTextDocumentCreateSchema);
        return c.json(await repo(c).createTextDocument(user, id(c, 'Knowledge base'), body), 201);
      })
      .post('/bases/:id/documents/file', async (c) => {
        const user = await writer(c);
        const body = await readJson(c, KnowledgeFileDocumentCreateSchema);
        return c.json(await repo(c).createFileDocument(user, id(c, 'Knowledge base'), body), 201);
      })
      .post('/bases/:id/search', async (c) => {
        // A creator's test search uses the same retriever and budget as a character turn.
        const user = await writer(c);
        const body = await readJson(c, KnowledgeSearchRequestSchema);
        const excerpts = await services(c)
          .retrieverFor(user)
          .retrieve({
            knowledgeBaseIds: [id(c, 'Knowledge base')],
            query: body.query,
            audience: 'character',
            dataClasses: ['fictional'],
          });
        return c.json<KnowledgeSearchResponse>({
          excerpts: excerpts.map((excerpt) => ({
            knowledgeBaseName: excerpt.knowledgeBaseName,
            documentTitle: excerpt.documentTitle,
            versionNo: excerpt.versionNo,
            heading: excerpt.heading,
            text: excerpt.text,
          })),
          budgetChars: RETRIEVAL_BUDGETS.character.chars,
        });
      })
      .post('/bases/:id/purge', async (c) => {
        const { userId, accessToken } = await writerWithToken(c);
        const deleted = await repo(c).deleteDocuments(
          userId,
          { knowledgeBaseId: id(c, 'Knowledge base'), expiredOnly: true },
          (paths) => services(c).storage.remove(paths, accessToken),
        );
        return c.json({ deleted });
      })

      // ---------------------------------------------------------------------- documents
      .get('/documents/:id', async (c) =>
        c.json(await repo(c).document(await reader(c), id(c, 'Document'))),
      )
      .patch('/documents/:id', async (c) => {
        const user = await writer(c);
        const body = await readJson(c, KnowledgeDocumentUpdateSchema);
        return c.json(await repo(c).renameDocument(user, id(c, 'Document'), body.title));
      })
      .post('/documents/:id/remove', async (c) =>
        c.json(await repo(c).setRemoved(await writer(c), id(c, 'Document'), true)),
      )
      .post('/documents/:id/restore', async (c) =>
        c.json(await repo(c).setRemoved(await writer(c), id(c, 'Document'), false)),
      )
      .delete('/documents/:id', async (c) => {
        const { userId, accessToken } = await writerWithToken(c);
        await repo(c).deleteDocuments(userId, { documentId: id(c, 'Document') }, (paths) =>
          services(c).storage.remove(paths, accessToken),
        );
        return c.body(null, 204);
      })
      .post('/documents/:id/versions/file', async (c) => {
        const user = await writer(c);
        const body = await readJson(c, KnowledgeFileSchema);
        return c.json(await repo(c).createFileVersion(user, id(c, 'Document'), body), 201);
      })
      .post('/documents/:id/versions/text', async (c) => {
        const user = await writer(c);
        const body = await readJson(c, KnowledgeCorrectionSchema);
        return c.json(await repo(c).correct(user, id(c, 'Document'), body), 201);
      })

      // ----------------------------------------------------------------------- versions
      .put('/versions/:id/file', async (c) => {
        const { userId, accessToken } = await writerWithToken(c);
        const versionId = id(c, 'Version');
        const pending = await repo(c).pendingUpload(userId, versionId);
        const declared = Number(c.req.header('content-length') ?? Number.NaN);
        if (Number.isFinite(declared) && declared !== pending.sizeBytes) {
          throw new AppError('validation_failed', 'The file size differs from the registered size');
        }
        const body = await c.req.arrayBuffer();
        if (body.byteLength !== pending.sizeBytes) {
          throw new AppError('validation_failed', 'The file size differs from the registered size');
        }
        if (!contentMatchesType(new Uint8Array(body), pending.mimeType)) {
          await repo(c).rejectUpload(userId, versionId, pending.fileId);
          throw new AppError('unsupported_media_type', 'The file content does not match its type');
        }
        await services(c).storage.upload(pending.path, body, pending.mimeType, accessToken);
        await repo(c).uploadCompleted(userId, versionId, pending.fileId);
        return c.body(null, 204);
      })
      .put('/versions/:id/extraction', async (c) => {
        const user = await writer(c);
        const body = await readJson(c, KnowledgeExtractionSchema);
        return c.json(await repo(c).submitExtraction(user, id(c, 'Version'), body));
      })
      .get('/versions/:id/text', async (c) =>
        c.json(await repo(c).versionText(await reader(c), id(c, 'Version'))),
      )
      .get('/versions/:id/file', async (c) => {
        const { user, accessToken } = await services(c).sessions.authenticateWithToken(c);
        const file = await repo(c).versionFile(user.id, id(c, 'Version'));
        const stored = await services(c).storage.download(file.path, accessToken);
        // Headers come from the database record, never from Storage.
        return new Response(stored.body, {
          status: 200,
          headers: {
            'Content-Type': file.mimeType,
            'Content-Disposition': attachment(file.fileName),
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-store',
          },
        });
      })
  );
}
