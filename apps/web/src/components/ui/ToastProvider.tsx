import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import { Toast } from 'radix-ui';
import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../i18n/context';
import { ToastContext } from './toast-context';
import type { ToastMessage } from './toast-context';

const ICONS = { success: CircleCheck, info: Info, error: CircleAlert } as const;
const ICON_COLOR = {
  success: 'text-success',
  info: 'text-plum-500',
  error: 'text-danger',
} as const;

export function ToastProvider({ children }: { children: ReactNode }) {
  const { dir, t } = useI18n();
  const [toasts, setToasts] = useState<(ToastMessage & { id: number })[]>([]);

  const show = useCallback((message: ToastMessage) => {
    setToasts((current) => [...current.slice(-2), { ...message, id: Date.now() + Math.random() }]);
  }, []);

  return (
    <ToastContext value={show}>
      <Toast.Provider swipeDirection={dir === 'rtl' ? 'left' : 'right'} label={t('toast.region')}>
        {children}
        {toasts.map((toast) => {
          const tone = toast.tone ?? 'success';
          const Icon = ICONS[tone];
          return (
            <Toast.Root
              key={toast.id}
              duration={4000}
              onOpenChange={(open) => {
                if (!open) setToasts((current) => current.filter((item) => item.id !== toast.id));
              }}
              className="flex w-full items-start gap-3 rounded-sheet border border-rule bg-sheet px-4 py-3 shadow-overlay"
            >
              <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${ICON_COLOR[tone]}`} />
              <div className="min-w-0 flex-1">
                <Toast.Title className="text-sm font-semibold">{toast.title}</Toast.Title>
                {toast.description && (
                  <Toast.Description className="mt-0.5 text-meta text-ink-muted">
                    {toast.description}
                  </Toast.Description>
                )}
              </div>
            </Toast.Root>
          );
        })}
        <Toast.Viewport className="fixed bottom-4 start-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 outline-none" />
      </Toast.Provider>
    </ToastContext>
  );
}
