import { AppError } from '../http/errors';

/**
 * Private file storage for knowledge documents (bucket ngg-simulation-knowledge).
 *
 * Every call is made with the signed-in creator's own access token, so Supabase Storage
 * applies the ngg_simulation_* policies on storage.objects (migration 5): an upload is
 * accepted only for a registered file awaiting upload in the creator's organisation, and
 * reads and deletes only for that organisation's administrators and creators. The secret
 * (service role) key is never used. The browser never talks to Storage directly.
 *
 * Endpoints as used by Supabase's own client (@supabase/storage-js 2.119.2): POST
 * /object/{bucket}/{path} with x-upsert, GET /object/{bucket}/{path}, and
 * DELETE /object/{bucket} with {"prefixes": [...]}.
 */

export const KNOWLEDGE_BUCKET = 'ngg-simulation-knowledge';

export interface KnowledgeStorage {
  upload(path: string, body: ArrayBuffer, contentType: string, accessToken: string): Promise<void>;
  download(path: string, accessToken: string): Promise<Response>;
  remove(paths: readonly string[], accessToken: string): Promise<void>;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Storage errors as application errors; Storage's own messages are never passed on. */
function failure(response: Response, operation: string): AppError {
  console.warn(JSON.stringify({ event: 'storage_error', operation, status: response.status }));
  if (response.status === 413) return new AppError('payload_too_large', 'The file is too large');
  if (response.status === 415) {
    return new AppError('unsupported_media_type', 'Storage does not accept this file type');
  }
  if (response.status === 401 || response.status === 403) {
    return new AppError('forbidden', 'Storage refused the request');
  }
  if (response.status === 404) return new AppError('not_found', 'File not found');
  if (response.status === 400 || response.status === 409 || response.status === 422) {
    // Storage reports row level security refusals and rejected types as client errors.
    return new AppError('forbidden', 'Storage refused the request');
  }
  return new AppError('storage_unavailable', 'File storage is not available');
}

export class SupabaseKnowledgeStorage implements KnowledgeStorage {
  private readonly base: string;
  private readonly fetcher: FetchLike;

  constructor(
    supabaseUrl: string,
    private readonly publishableKey: string,
    fetcher?: FetchLike,
  ) {
    this.base = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1`;
    this.fetcher = fetcher ?? ((input, init) => fetch(input, init));
  }

  private headers(accessToken: string, extra: Record<string, string> = {}): Record<string, string> {
    return { apikey: this.publishableKey, Authorization: `Bearer ${accessToken}`, ...extra };
  }

  private objectUrl(path: string): string {
    // Paths are derived by the database (uuids and a fixed ASCII file name), never by users.
    if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}$/.test(path)) {
      throw new AppError('internal_error', 'Unexpected storage path');
    }
    return `${this.base}/object/${KNOWLEDGE_BUCKET}/${path}`;
  }

  private async call(url: string, init: RequestInit, operation: string): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(url, init);
    } catch {
      throw new AppError('storage_unavailable', 'File storage could not be reached');
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw failure(response, operation);
    }
    return response;
  }

  async upload(path: string, body: ArrayBuffer, contentType: string, accessToken: string) {
    const response = await this.call(
      this.objectUrl(path),
      {
        method: 'POST',
        headers: this.headers(accessToken, {
          'content-type': contentType,
          'x-upsert': 'false',
          'cache-control': 'max-age=0',
        }),
        body,
      },
      'upload',
    );
    await response.body?.cancel();
  }

  download(path: string, accessToken: string): Promise<Response> {
    return this.call(
      this.objectUrl(path),
      { method: 'GET', headers: this.headers(accessToken) },
      'download',
    );
  }

  async remove(paths: readonly string[], accessToken: string) {
    if (paths.length === 0) return;
    paths.forEach((path) => this.objectUrl(path));
    const response = await this.call(
      `${this.base}/object/${KNOWLEDGE_BUCKET}`,
      {
        method: 'DELETE',
        headers: this.headers(accessToken, { 'content-type': 'application/json' }),
        body: JSON.stringify({ prefixes: paths }),
      },
      'remove',
    );
    await response.body?.cancel();
  }
}
