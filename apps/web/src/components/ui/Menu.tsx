import { EllipsisVertical } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface MenuAction {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  /** Shown under the label, e.g. why an action is unavailable. */
  hint?: string;
}

export function ActionMenu({ label, actions }: { label: string; actions: readonly MenuAction[] }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={label}
        title={label}
        className="relative z-10 inline-flex size-8 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-plum-100 hover:text-ink data-[state=open]:bg-plum-100"
      >
        <EllipsisVertical aria-hidden="true" className="size-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-52 rounded-sheet border border-rule bg-sheet p-1 shadow-overlay"
        >
          {actions.map((action) => (
            <DropdownMenu.Item
              key={action.label}
              disabled={action.disabled}
              onSelect={action.onSelect}
              className={cn(
                'flex cursor-pointer select-none items-start gap-2.5 rounded-[6px] px-2.5 py-2 text-sm outline-none',
                'data-[highlighted]:bg-plum-50 data-[disabled]:cursor-not-allowed data-[disabled]:text-ink-subtle',
              )}
            >
              {action.icon && <span className="mt-0.5 [&_svg]:size-4">{action.icon}</span>}
              <span className="min-w-0">
                <span className="block">{action.label}</span>
                {action.hint && (
                  <span className="block text-meta text-ink-subtle">{action.hint}</span>
                )}
              </span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
