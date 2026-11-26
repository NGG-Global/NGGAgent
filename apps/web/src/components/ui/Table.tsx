import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

/** Ruled register. Wraps in a focusable scroll region so narrow screens never scroll the page sideways. */
export function Table({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn('relative overflow-x-auto', className)}
    >
      <table className="w-full border-collapse text-start text-sm">
        <caption className="sr-only">{label}</caption>
        {children}
      </table>
    </div>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return (
    <thead>
      <tr className="border-b border-rule">{children}</tr>
    </thead>
  );
}

export function Th({ className, children, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope="col"
      className={cn(
        'whitespace-nowrap px-4 py-2.5 text-start text-meta font-medium text-ink-subtle',
        className,
      )}
      {...props}
    >
      {children}
    </th>
  );
}

/** A row that can carry a full-row link: put `rowLink` classes on the primary anchor inside it. */
export function Tr({ className, children, ...props }: HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn(
        'relative border-b border-rule transition-colors duration-150 last:border-0 hover:bg-plum-50/70 has-[a:focus-visible]:bg-plum-50/70',
        className,
      )}
      {...props}
    >
      {children}
    </tr>
  );
}

export function Td({ className, children, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={cn('px-4 py-3 align-middle', className)} {...props}>
      {children}
    </td>
  );
}

/** Stretches a link over its whole table row; other interactive cells sit above it with `relative z-10`. */
export const rowLink =
  'font-medium text-ink outline-none after:absolute after:inset-0 after:content-[""] hover:text-accent focus-visible:after:outline-2 focus-visible:after:outline-offset-[-2px] focus-visible:after:outline-focus';
