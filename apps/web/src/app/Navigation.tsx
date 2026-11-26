import { NavLink } from 'react-router';
import { useI18n } from '../i18n/context';
import { cn } from '../lib/cn';
import { NAV_GROUPS } from './navigation';

export function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t('app.mainNavigation')}
      className="flex-1 space-y-6 overflow-y-auto px-3 py-4"
    >
      {NAV_GROUPS.map((group) => (
        <div key={group.key}>
          <p className="px-3 pb-2 text-xs font-semibold tracking-wide text-slate-500">
            {t(`nav.groups.${group.key}`)}
          </p>
          <ul className="space-y-1">
            {group.items.map((item) => (
              <li key={item.key}>
                <NavLink
                  to={item.path}
                  end={item.path === '/'}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                      isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-700 hover:bg-slate-100',
                    )
                  }
                >
                  <item.icon aria-hidden="true" className="size-5 shrink-0" />
                  <span className="flex-1">{t(`nav.items.${item.key}`)}</span>
                  {item.availability === 'planned' && item.phase !== undefined && (
                    <span className="text-xs font-normal text-slate-600">
                      {t('availability.planned', { phase: item.phase })}
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
