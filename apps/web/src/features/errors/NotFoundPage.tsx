import { Link } from 'react-router';
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { useI18n } from '../../i18n/context';
import { usePageTitle } from '../../lib/use-page-title';

export function NotFoundPage() {
  const { t } = useI18n();
  usePageTitle(t('notFound.title'));
  return (
    <>
      <PageHeader title={t('notFound.title')} description={t('notFound.body')} />
      <Button asChild variant="secondary">
        <Link to="/">{t('notFound.home')}</Link>
      </Button>
    </>
  );
}
