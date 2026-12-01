import type { Workshop } from '@ngg/shared';
import type { Tone } from '../../components/ui/Badge';

export const STATUS_TONE: Record<Workshop['status'], Tone> = {
  planned: 'info',
  open: 'success',
  closed: 'neutral',
  cancelled: 'neutral',
};
