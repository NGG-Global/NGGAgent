import { useCallback, useState } from 'react';

/** Tracks an element's width. Falls back to a fixed width where ResizeObserver is unavailable (tests). */
export function useElementWidth<T extends HTMLElement>(
  fallback = 320,
): [(node: T | null) => void, number] {
  const [width, setWidth] = useState(fallback);
  const ref = useCallback((node: T | null) => {
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
