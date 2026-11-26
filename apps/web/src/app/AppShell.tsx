import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { Outlet } from 'react-router';
import { Dialog, VisuallyHidden } from 'radix-ui';
import { Button } from '../components/ui/Button';
import { useI18n } from '../i18n/context';
import { ApiOfflineNotice } from './ApiOfflineNotice';
import { Brand } from './Brand';
import { ConnectionStatus } from './ConnectionStatus';
import { DemoBanner } from './DemoBanner';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Navigation } from './Navigation';

export function AppShell() {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-white px-4 py-2 font-medium text-brand-800 shadow focus:not-sr-only focus:fixed focus:start-4 focus:top-4"
      >
        {t('app.skipToContent')}
      </a>

      <div className="flex min-h-dvh">
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-e border-slate-200 bg-white lg:flex">
          <div className="border-b border-slate-200 px-3 py-4">
            <Brand />
          </div>
          <Navigation />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
            <div className="flex h-16 items-center gap-2 px-4 sm:px-6">
              <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
                <Dialog.Trigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="lg:hidden"
                    aria-label={t('app.openMenu')}
                  >
                    <Menu aria-hidden="true" className="size-5" />
                  </Button>
                </Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden" />
                  <Dialog.Content className="fixed inset-y-0 start-0 z-50 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl focus:outline-none lg:hidden">
                    <Dialog.Title asChild>
                      <VisuallyHidden.Root>{t('app.menuTitle')}</VisuallyHidden.Root>
                    </Dialog.Title>
                    <Dialog.Description asChild>
                      <VisuallyHidden.Root>{t('app.tagline')}</VisuallyHidden.Root>
                    </Dialog.Description>
                    <div className="flex items-center justify-between border-b border-slate-200 px-3 py-4">
                      <Brand />
                      <Dialog.Close asChild>
                        <Button variant="ghost" size="sm" aria-label={t('app.closeMenu')}>
                          <X aria-hidden="true" className="size-5" />
                        </Button>
                      </Dialog.Close>
                    </div>
                    <Navigation onNavigate={() => setMenuOpen(false)} />
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>

              <div className="lg:hidden">
                <Brand />
              </div>
              <div className="flex-1" />
              <div className="hidden sm:block">
                <ConnectionStatus />
              </div>
              <LanguageSwitcher />
            </div>
          </header>

          <DemoBanner />
          <ApiOfflineNotice />

          <main
            id="main"
            tabIndex={-1}
            className="flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:py-8"
          >
            <div className="mx-auto max-w-6xl">
              <Outlet />
            </div>
          </main>

          <footer className="border-t border-slate-200 px-4 py-4 text-xs text-slate-500 sm:px-6">
            <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2">
              <span>{t('app.footer', { version: __APP_VERSION__ })}</span>
              <span>{t('app.footerData')}</span>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
