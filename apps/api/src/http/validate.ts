import type { Context } from 'hono';
import type { z } from 'zod';
import { AppError } from './errors';

/** Reads a JSON body and validates it. Requiring application/json also blocks simple cross-site form posts. */
export async function readJson<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const contentType = c.req.header('content-type')?.toLowerCase() ?? '';
  if (!contentType.startsWith('application/json')) {
    throw new AppError('bad_request', 'Content-Type must be application/json');
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new AppError('bad_request', 'Request body is not valid JSON');
  }

  const result = schema.safeParse(body);
  if (!result.success) {
    throw new AppError(
      'validation_failed',
      'Request validation failed',
      result.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.') || '(root)',
        message: issue.message,
      })),
    );
  }
  return result.data;
}
