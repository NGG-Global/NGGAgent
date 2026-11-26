import { ChevronDown, LogOut } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import { useI18n } from '../i18n/context';
import { useCreatorSession } from '../lib/session-context';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('');
}

/** Header account control. Demo mode shows the team label only; Supabase mode shows the signed-in creator. */
export function UserMenu() {
  const { t } = useI18n();
  const { session, signOut } = useCreatorSession();
  const [busy, setBusy] = useState(false);

  if (!session) {
    return (
      <span className="hidden items-center gap-2 border-s border-rule ps-3 text-sm text-ink-muted md:flex">
        <span
          aria-hidden="true"
          className="grid size-7 place-items-center rounded-full bg-plum-100 text-[11px] font-semibold text-plum-700"
        >
          NGG
        </span>
        {t('app.userMenu')}
      </span>
    );
  }

  const name = session.user.displayName || session.user.email || t('auth.account');
  return (
    <div className="border-s border-rule ps-2 sm:ps-3">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          aria-label={t('auth.accountMenu', { name })}
          className="flex h-9 items-center gap-2 rounded-control px-1.5 text-sm text-ink-muted transition-colors duration-150 hover:bg-plum-50 hover:text-ink data-[state=open]:bg-plum-50"
        >
          <span
            aria-hidden="true"
            className="grid size-7 place-items-center rounded-full bg-plum-100 text-[11px] font-semibold text-plum-700"
          >
            {initials(name)}
          </span>
          <span className="hidden max-w-40 truncate md:inline">{name}</span>
          <ChevronDown aria-hidden="true" className="hidden size-4 md:block" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            className="z-50 w-72 rounded-sheet border border-rule bg-sheet p-1 shadow-overlay"
          >
            <div className="px-2.5 py-2">
              <p className="truncate text-sm font-semibold text-ink">{name}</p>
              {session.user.email && (
                <p className="truncate text-meta text-ink-muted">
                  <span dir="ltr">{session.user.email}</span>
                </p>
              )}
              {session.user.isPlatformAdmin && (
                <p className="mt-1 text-meta font-medium text-plum-700">
                  {t('auth.platformAdmin')}
                </p>
              )}
            </div>
            <DropdownMenu.Separator className="my-1 h-px bg-rule" />
            <DropdownMenu.Label className="px-2.5 pt-1.5 text-meta font-semibold text-ink-muted">
              {t('auth.organizations')}
            </DropdownMenu.Label>
            {session.memberships.length === 0 ? (
              <p className="px-2.5 py-1.5 text-meta text-ink-muted">{t('auth.noOrganizations')}</p>
            ) : (
              <ul className="px-2.5 py-1">
                {session.memberships.map((membership) => (
                  <li
                    key={membership.organizationId}
                    className="flex items-baseline justify-between gap-3 py-1 text-sm"
                  >
                    <span className="min-w-0 truncate text-ink">{membership.name}</span>
                    <span className="shrink-0 text-meta text-ink-muted">
                      {t(`auth.roles.${membership.role}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <DropdownMenu.Separator className="my-1 h-px bg-rule" />
            <DropdownMenu.Item
              disabled={busy}
              onSelect={() => {
                setBusy(true);
                void signOut().finally(() => setBusy(false));
              }}
              className="flex cursor-pointer select-none items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-plum-50 data-[disabled]:cursor-not-allowed data-[disabled]:text-ink-subtle"
            >
              <LogOut aria-hidden="true" className="size-4 rtl:-scale-x-100" />
              {t('auth.signOut')}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
