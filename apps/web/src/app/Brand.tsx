import { Link } from 'react-router';
import { useI18n } from '../i18n/context';

/** Provisional wordmark until official NGG brand assets are supplied. */
export function Brand() {
  const { t } = useI18n();
  return (
    <Link to="/" className="flex items-center gap-3 rounded-lg px-2 py-1">
      <span
        aria-hidden="true"
        className="grid size-9 place-items-center rounded-lg bg-brand-700 text-sm font-bold text-white"
      >
        NGG
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-bold text-slate-900" dir="ltr">
          {t('app.name')}
        </span>
      </span>
    </Link>
  );
}
