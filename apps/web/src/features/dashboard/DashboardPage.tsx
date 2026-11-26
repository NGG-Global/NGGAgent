import { ArrowLeft, Play } from 'lucide-react';
import { Link } from 'react-router';
import type { Availability } from '../../app/navigation';
import { Badge } from '../../components/ui/Badge';
import type { BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { useI18n } from '../../i18n/context';
import type { Messages } from '../../i18n/types';
import { usePageTitle } from '../../lib/use-page-title';

type ModuleKey = keyof Messages['dashboard']['modules'];

/** The twelve product modules and their honest status in this build. */
const MODULES: readonly { key: ModuleKey; availability: Availability; phase?: number }[] = [
  { key: 'creator', availability: 'demo' },
  { key: 'organization', availability: 'planned', phase: 2 },
  { key: 'agentBuilder', availability: 'planned', phase: 4 },
  { key: 'knowledge', availability: 'planned', phase: 5 },
  { key: 'gateway', availability: 'demo' },
  { key: 'roleplay', availability: 'demo' },
  { key: 'evaluation', availability: 'demo' },
  { key: 'publishing', availability: 'planned', phase: 6 },
  { key: 'workshops', availability: 'planned', phase: 7 },
  { key: 'analytics', availability: 'planned', phase: 8 },
  { key: 'voice', availability: 'planned', phase: 9 },
  { key: 'administration', availability: 'partial' },
];

const TONE: Record<Availability, BadgeTone> = {
  available: 'success',
  partial: 'brand',
  demo: 'warning',
  planned: 'neutral',
};

export function DashboardPage() {
  const { t } = useI18n();
  usePageTitle(t('dashboard.title'));

  return (
    <>
      <PageHeader title={t('dashboard.welcome')} description={t('dashboard.intro')} />

      <Card className="mb-8 flex flex-col gap-4 border-brand-200 bg-gradient-to-l from-brand-50 to-white sm:flex-row sm:items-center">
        <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-brand-700 text-white">
          <Play aria-hidden="true" className="size-6" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="text-lg font-semibold">{t('dashboard.demoTitle')}</h2>
          <p className="text-slate-600">{t('dashboard.demoBody')}</p>
        </div>
        <Button asChild>
          <Link to="/simulations">
            {t('dashboard.demoAction')}
            <ArrowLeft aria-hidden="true" className="size-4 ltr:rotate-180" />
          </Link>
        </Button>
      </Card>

      <section aria-labelledby="modules-heading">
        <h2 id="modules-heading" className="text-xl font-semibold">
          {t('dashboard.modulesTitle')}
        </h2>
        <p className="mb-4 mt-1 text-slate-600">{t('dashboard.modulesIntro')}</p>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {MODULES.map((module) => (
            <li key={module.key}>
              <Card className="h-full">
                <div className="mb-2 flex items-start justify-between gap-3">
                  <h3 className="font-semibold">{t(`dashboard.modules.${module.key}.title`)}</h3>
                  <Badge tone={TONE[module.availability]} className="shrink-0">
                    {module.availability === 'planned'
                      ? t('availability.planned', { phase: module.phase ?? 0 })
                      : t(`availability.${module.availability}`)}
                  </Badge>
                </div>
                <p className="text-sm text-slate-600">
                  {t(`dashboard.modules.${module.key}.description`)}
                </p>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
