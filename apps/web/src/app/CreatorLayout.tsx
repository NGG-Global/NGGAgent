import { Menu } from 'lucide-react';
import { useState } from 'react';
import { Link, Outlet } from 'react-router';
import { IconButton } from '../components/ui/Button';
import { Sheet } from '../components/ui/Overlay';
import { useI18n } from '../i18n/context';
import { ApiOfflineNotice } from './ApiOfflineNotice';
import { ConnectionStatus } from './ConnectionStatus';
import { DemoBar } from './DemoBar';
import { LanguageSwitcher } from './LanguageSwitcher';
import { PageSuspense } from './PageSuspense';
import { RailNav } from './RailNav';
import { SkipLink } from './SkipLink';
import { Wordmark } from './Wordmark';

/** Creator workspace: plum navigation field, white top bar, canvas content area. */
export function CreatorLayout() {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <SkipLink />
      <aside className="sticky top-0 hidden h-dvh bg-rail text-rail-ink lg:block" data-print-hide>
        <RailNav />
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="sticky top-0 z-30 border-b border-rule bg-sheet" data-print-hide>
          <div className="flex h-14 items-center gap-2 px-4 sm:px-6 lg:px-8">
            <IconButton
              className="lg:hidden"
              label={t('app.openMenu')}
              icon={<Menu />}
              onClick={() => setMenuOpen(true)}
              aria-expanded={menuOpen}
            />
            <Link to="/" className="rounded-control px-1 lg:hidden">
              <Wordmark size="sm" />
            </Link>
            <div className="flex-1" />
            <div className="hidden sm:block">
              <ConnectionStatus />
            </div>
            <LanguageSwitcher />
            <span className="hidden items-center gap-2 border-s border-rule ps-3 text-sm text-ink-muted md:flex">
              <span
                aria-hidden="true"
                className="grid size-7 place-items-center rounded-full bg-plum-100 text-[11px] font-semibold text-plum-700"
              >
                NGG
              </span>
              {t('app.userMenu')}
            </span>
          </div>
        </header>
        <DemoBar />
        <ApiOfflineNotice />
        <main
          id="main"
          tabIndex={-1}
          className="flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8 lg:py-8"
        >
          <div className="mx-auto max-w-6xl">
            <PageSuspense>
              <Outlet />
            </PageSuspense>
          </div>
        </main>
      </div>

      <Sheet
        open={menuOpen}
        onOpenChange={setMenuOpen}
        title={t('app.menuTitle')}
        tone="rail"
        closeLabel={t('app.closeMenu')}
      >
        <RailNav onNavigate={() => setMenuOpen(false)} showWordmark={false} />
      </Sheet>
    </div>
  );
}
