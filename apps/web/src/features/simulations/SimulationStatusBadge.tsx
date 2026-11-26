import type { SimulationStatus } from '@ngg/shared';
import { Badge } from '../../components/ui/Badge';
import type { Tone } from '../../components/ui/Badge';
import { useI18n } from '../../i18n/context';

const TONE: Record<SimulationStatus, Tone> = {
  draft: 'info',
  published: 'success',
  archived: 'neutral',
};

export function SimulationStatusBadge({ status }: { status: SimulationStatus }) {
  const { t } = useI18n();
  return <Badge tone={TONE[status]}>{t(`status.simulation.${status}`)}</Badge>;
}
