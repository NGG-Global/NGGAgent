import { useEffect } from 'react';

const SUFFIX = 'NGG Simulation Studio';

/** Sets a descriptive document title so screen readers announce navigation between pages. */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = title === SUFFIX ? SUFFIX : `${title} · ${SUFFIX}`;
  }, [title]);
}
