import { Tabs as RadixTabs } from 'radix-ui';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface TabItem<T extends string> {
  value: T;
  label: string;
  /** Number shown after the label, e.g. validation errors in that tab. */
  badge?: number;
  badgeTone?: 'neutral' | 'danger';
}

/** Root only: use with TabList and TabPanel when the list and panels live in different regions. */
export function TabsRoot<T extends string>({
  value,
  onValueChange,
  children,
  className,
}: {
  value: T;
  onValueChange: (value: T) => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <RadixTabs.Root
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      className={className}
    >
      {children}
    </RadixTabs.Root>
  );
}

export function Tabs<T extends string>({
  value,
  onValueChange,
  items,
  label,
  children,
  className,
}: {
  value: T;
  onValueChange: (value: T) => void;
  items: readonly TabItem<T>[];
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <TabsRoot value={value} onValueChange={onValueChange} className={className}>
      <TabList items={items} label={label} className="border-b border-rule" value={value} />
      {children}
    </TabsRoot>
  );
}

export function TabList<T extends string>({
  items,
  label,
  className,
  value,
}: {
  items: readonly TabItem<T>[];
  label: string;
  className?: string;
  /** The active tab, so a horizontally scrolling row can keep it in view. */
  value?: T;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-state="active"]');
    active?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [value]);

  return (
    <RadixTabs.List
      ref={listRef}
      aria-label={label}
      className={cn(
        '-mb-px flex gap-1 overflow-x-auto',
        // On narrow screens the row scrolls; faded edges show there is more in either direction.
        'max-sm:px-3 max-sm:[mask-image:linear-gradient(to_right,transparent,#000_1rem,#000_calc(100%-1rem),transparent)]',
        className,
      )}
    >
      {items.map((item) => (
        <RadixTabs.Trigger
          key={item.value}
          value={item.value}
          className={cn(
            'relative inline-flex h-11 shrink-0 items-center gap-2 px-3 text-sm font-medium text-ink-muted transition-colors duration-150',
            'hover:text-ink data-[state=active]:text-ink',
            'after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-transparent after:transition-colors data-[state=active]:after:bg-magenta-500',
            'focus-visible:outline-offset-[-2px]',
          )}
        >
          {item.label}
          {item.badge !== undefined && item.badge > 0 && (
            <span
              className={cn(
                'min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5 tabular-nums',
                item.badgeTone === 'danger' ? 'bg-danger text-white' : 'bg-plum-100 text-plum-700',
              )}
            >
              {item.badge}
            </span>
          )}
        </RadixTabs.Trigger>
      ))}
    </RadixTabs.List>
  );
}

export function TabPanel({
  value,
  children,
  className,
}: {
  value: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <RadixTabs.Content value={value} className={cn('pt-6 focus-visible:outline-none', className)}>
      {children}
    </RadixTabs.Content>
  );
}
