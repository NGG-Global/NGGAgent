import { ShieldOff } from 'lucide-react';
import { useState } from 'react';
import { Wordmark } from '../../app/Wordmark';
import { Button } from '../../components/ui/Button';
import { useI18n } from '../../i18n/context';
import { usePageTitle } from '../../lib/use-page-title';

/** Shown to someone whose identity is verified but who has no NGG Simulation Studio access. */
export function NoAccessPage({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const { t } = useI18n();
  usePageTitle(t('auth.noAccessTitle'));
  const [busy, setBusy] = useState(false);
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md">
        <Wordmark className="mb-6" />
        <section className="rounded-sheet border border-rule bg-sheet p-6 sm:p-8">
          <ShieldOff aria-hidden="true" className="mb-4 size-7 text-plum-500" strokeWidth={1.5} />
          <h1 className="text-xl">{t('auth.noAccessTitle')}</h1>
          <p className="mt-2 text-sm leading-6 text-ink-muted">{t('auth.noAccessBody')}</p>
          <Button
            className="mt-6"
            variant="secondary"
            loading={busy}
            onClick={() => {
              setBusy(true);
              void onSignOut().finally(() => setBusy(false));
            }}
          >
            {t('auth.signOutOther')}
          </Button>
        </section>
      </div>
    </main>
  );
}
