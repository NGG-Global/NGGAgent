import { Construction } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { useI18n } from '../../i18n/context';
import type { Messages } from '../../i18n/types';
import { usePageTitle } from '../../lib/use-page-title';

export type PlaceholderModule = keyof Messages['placeholder']['modules'];

/** Honest placeholder for modules that are not built yet. No mock functionality is implied. */
export function ModulePlaceholderPage({
  module,
  phase,
}: {
  module: PlaceholderModule;
  phase: number;
}) {
  const { t, messages } = useI18n();
  const title = t(`nav.items.${module}`);
  usePageTitle(title);
  const content = messages.placeholder.modules[module];

  return (
    <>
      <PageHeader
        title={title}
        description={content.description}
        actions={<Badge>{t('placeholder.plannedFor', { phase })}</Badge>}
      />
      <Card className="space-y-4">
        <div className="flex items-start gap-3 text-slate-700">
          <Construction aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-slate-500" />
          <p>{t('placeholder.notYet')}</p>
        </div>
        <div>
          <h2 className="mb-2 font-semibold">{t('placeholder.capabilitiesTitle')}</h2>
          <ul className="list-disc space-y-1 ps-6 text-slate-700">
            {content.capabilities.map((capability) => (
              <li key={capability}>{capability}</li>
            ))}
          </ul>
        </div>
      </Card>
    </>
  );
}
