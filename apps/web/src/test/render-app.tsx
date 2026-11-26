import { render } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import type { Locale } from '@ngg/shared';
import { routes } from '../app/routes';
import { ToastProvider } from '../components/ui/ToastProvider';
import { I18nProvider } from '../i18n/I18nProvider';
import { HealthProvider } from '../lib/HealthProvider';

export function renderApp(path = '/', locale: Locale = 'he') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const result = render(
    <I18nProvider initialLocale={locale}>
      <HealthProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </HealthProvider>
    </I18nProvider>,
  );
  return { ...result, router };
}
