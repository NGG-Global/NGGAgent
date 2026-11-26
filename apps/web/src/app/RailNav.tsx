import { Palette } from 'lucide-react';
import { Link, NavLink } from 'react-router';
import { useI18n } from '../i18n/context';
import { cn } from '../lib/cn';
import { NAV_GROUPS } from './nav-config';
import { Wordmark } from './Wordmark';

const itemClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'group flex h-9 items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors duration-150',
    'focus-visible:outline-rail-accent',
    isActive ? 'bg-rail-active text-white' : 'text-rail-muted hover:bg-rail-hover hover:text-white',
  );

/** Navigation on the plum field. The active item's icon takes the magenta highlighter. */
export function RailNav({
  onNavigate,
  showWordmark = true,
}: {
  onNavigate?: () => void;
  showWordmark?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="flex h-full flex-col">
      {showWordmark && (
        <Link
          to="/"
          onClick={onNavigate}
          className="flex h-14 items-center px-5 focus-visible:outline-rail-accent"
        >
          <Wordmark tone="rail" />
        </Link>
      )}
      <nav
        aria-label={t('app.mainNavigation')}
        className="flex-1 space-y-5 overflow-y-auto px-3 py-3"
      >
        {NAV_GROUPS.map((group, index) => (
          <div key={group.key ?? index}>
            {group.key && (
              <p className="px-3 pb-1.5 text-meta font-medium text-rail-muted/80">
                {t(`nav.groups.${group.key}`)}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.key}>
                  <NavLink
                    to={item.path}
                    end={item.path === '/'}
                    onClick={onNavigate}
                    className={itemClass}
                  >
                    {({ isActive }) => (
                      <>
                        <item.icon
                          aria-hidden="true"
                          className={cn(
                            'size-[18px] shrink-0 transition-colors',
                            isActive
                              ? 'text-rail-accent'
                              : 'text-rail-muted group-hover:text-white',
                          )}
                        />
                        {t(`nav.items.${item.key}`)}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/10 px-3 py-3">
        <NavLink to="/design-system" onClick={onNavigate} className={itemClass}>
          {({ isActive }) => (
            <>
              <Palette
                aria-hidden="true"
                className={cn('size-[18px]', isActive ? 'text-rail-accent' : 'text-rail-muted')}
              />
              {t('nav.items.designSystem')}
            </>
          )}
        </NavLink>
        <p className="px-3 pt-2 text-[11px] tabular-nums text-rail-muted/80">
          {t('app.version', { version: __APP_VERSION__ })}
        </p>
      </div>
    </div>
  );
}
