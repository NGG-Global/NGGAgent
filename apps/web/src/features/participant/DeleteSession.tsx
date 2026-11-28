import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/Overlay';
import { useI18n } from '../../i18n/context';
import { useParticipantSession } from './session-context';

/**
 * The participant deletes their conversation and feedback. It is final for everyone, including
 * the facilitators, so it asks for confirmation first. Only live sessions offer it.
 */
export function DeleteSessionAction({ className }: { className?: string }) {
  const { t } = useI18n();
  const { deleteSession, removed } = useParticipantSession();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!deleteSession || removed) return null;
  const remove = deleteSession;
  async function confirm() {
    setBusy(true);
    const done = await remove();
    setBusy(false);
    if (done) setOpen(false);
  }
  return (
    <div className={className} data-print-hide>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Trash2 aria-hidden="true" className="size-4" />
        {t('participant.privacy.delete')}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('participant.privacy.deleteTitle')}
        description={t('participant.privacy.deleteBody')}
        confirmLabel={t('participant.privacy.deleteConfirm')}
        tone="danger"
        loading={busy}
        onConfirm={() => void confirm()}
      />
    </div>
  );
}
