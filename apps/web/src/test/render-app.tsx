import { render } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import type { Locale } from '@ngg/shared';
import { routes } from '../app/routes';
import { I18nProvider } from '../i18n/I18nProvider';
import { HealthProvider } from '../lib/HealthProvider';

export function renderApp(path = '/', locale: Locale = 'he') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <I18nProvider initialLocale={locale}>
      <HealthProvider>
        <RouterProvider router={router} />
      </HealthProvider>
    </I18nProvider>,
  );
}
