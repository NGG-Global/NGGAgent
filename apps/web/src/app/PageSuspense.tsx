import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { Skeleton } from '../components/ui/States';
import { useI18n } from '../i18n/context';

/** Placeholder shaped like a page header and a sheet, shown while a screen's code loads. */
function PageSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t('common.loading')} className="space-y-4">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export function PageSuspense({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageSkeleton />}>{children}</Suspense>;
}
