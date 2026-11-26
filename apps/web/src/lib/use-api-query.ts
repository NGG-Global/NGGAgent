import { useCallback, useEffect, useRef, useState } from 'react';
import { toApiRequestError } from './api';
import type { ApiRequestError } from './api';

export type QueryState<T> =
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: ApiRequestError };

export type QueryResult<T> = QueryState<T> & { reload: () => void };

/**
 * Minimal data loader: aborts superseded requests and derives the loading state from the key,
 * so no state is set synchronously inside an effect.
 */
export function useApiQuery<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
): QueryResult<T> {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; state: QueryState<T> } | null>(null);
  const loadRef = useRef(load);

  useEffect(() => {
    loadRef.current = load;
  });

  const requestKey = `${key}#${attempt}`;

  useEffect(() => {
    const controller = new AbortController();
    loadRef.current(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted)
          setResult({ key: requestKey, state: { status: 'success', data } });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({
            key: requestKey,
            state: { status: 'error', error: toApiRequestError(error) },
          });
        }
      },
    );
    return () => controller.abort();
  }, [requestKey]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const state: QueryState<T> = result?.key === requestKey ? result.state : { status: 'loading' };
  return { ...state, reload };
}
