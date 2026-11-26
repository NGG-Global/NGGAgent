import { ArrowRight } from 'lucide-react';
import { Dialog as RadixDialog } from 'radix-ui';
import type { ReactNode } from 'react';
import { useI18n } from '../../i18n/context';
import { cn } from '../../lib/cn';
import { Button } from './Button';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  /** Action row. Dialogs close with an explicit Cancel action, not a corner X. */
  footer: ReactNode;
  size?: 'sm' | 'md';
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'md',
}: DialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-plum-900/45" />
        <RadixDialog.Content
          className={cn(
            'fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-dialog bg-sheet shadow-overlay focus:outline-none',
            // Centring is symmetric, so physical left/translate is correct in both directions.
            'sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100%-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-dialog',
            size === 'sm' ? 'sm:max-w-md' : 'sm:max-w-xl',
          )}
        >
          <div className="border-b border-rule px-5 pb-4 pt-5">
            <RadixDialog.Title className="text-base font-semibold">{title}</RadixDialog.Title>
            {description ? (
              <RadixDialog.Description className="mt-1 text-sm text-ink-muted">
                {description}
              </RadixDialog.Description>
            ) : (
              <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
            )}
          </div>
          {children && <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>}
          <div className="flex flex-wrap-reverse justify-end gap-2 border-t border-rule px-5 py-3 sm:flex-nowrap">
            {footer}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  tone = 'primary',
  loading = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  tone?: 'primary' | 'danger';
  loading?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={loading}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}

/** Side panel. On full-screen use it closes with a labelled back action, never a bare X. */
export function Sheet({
  open,
  onOpenChange,
  title,
  side = 'start',
  tone = 'light',
  closeLabel,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  side?: 'start' | 'end';
  tone?: 'light' | 'rail';
  closeLabel: string;
  children: ReactNode;
}) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-plum-900/45" />
        <RadixDialog.Content
          className={cn(
            'fixed inset-y-0 z-50 flex w-80 max-w-[88vw] flex-col shadow-overlay focus:outline-none',
            side === 'start' ? 'start-0' : 'end-0',
            tone === 'rail' ? 'bg-rail text-rail-ink' : 'bg-sheet text-ink',
          )}
        >
          <RadixDialog.Title className="sr-only">{title}</RadixDialog.Title>
          <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
          <div
            className={cn(
              'flex h-14 items-center border-b px-3',
              tone === 'rail' ? 'border-white/10' : 'border-rule',
            )}
          >
            <RadixDialog.Close
              className={cn(
                'inline-flex h-9 items-center gap-2 rounded-control px-2 text-sm font-medium transition-colors',
                tone === 'rail'
                  ? 'text-rail-muted hover:bg-rail-hover hover:text-white'
                  : 'text-ink hover:bg-plum-50',
              )}
            >
              <ArrowRight aria-hidden="true" className="size-4 ltr:rotate-180" />
              {closeLabel}
            </RadixDialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
