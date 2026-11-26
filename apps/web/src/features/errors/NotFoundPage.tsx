import { FileQuestion } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { usePageTitle } from '../../lib/use-page-title';

export function NotFoundPage() {
  const { t } = useI18n();
  usePageTitle(t('notFound.title'));
  return (
    <div className="pt-10">
      <h1 className="sr-only">{t('notFound.title')}</h1>
      <EmptyState
        icon={FileQuestion}
        title={t('notFound.title')}
        description={t('notFound.body')}
        action={
          <Button asChild>
            <Link to="/">{t('notFound.home')}</Link>
          </Button>
        }
      />
    </div>
  );
}
