import { LoaderCircle } from 'lucide-react';
import { Slot } from 'radix-ui';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

const BASE =
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control font-medium ' +
  'transition-[background-color,border-color,color,transform] duration-150 ease-[var(--ease-standard)] ' +
  'active:translate-y-px disabled:pointer-events-none aria-disabled:pointer-events-none';

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-white hover:bg-accent-hover active:bg-accent-pressed disabled:bg-plum-100 disabled:text-ink-muted',
  secondary:
    'border border-rule-strong bg-sheet text-ink hover:border-plum-200 hover:bg-plum-50 disabled:text-ink-subtle',
  ghost: 'text-ink hover:bg-plum-50 disabled:text-ink-subtle',
  danger:
    'border border-danger-rule bg-sheet text-danger hover:bg-danger-bg disabled:border-rule disabled:text-ink-subtle',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-meta',
  md: 'h-10 px-4 text-sm',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner, sets aria-busy and blocks further clicks. */
  loading?: boolean;
  /** Renders the child element (e.g. a router Link) with button styling. */
  asChild?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  asChild = false,
  className,
  type,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const classes = cn(BASE, VARIANTS[variant], SIZES[size], className);
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button
      type={type ?? 'button'}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Accessible name. Icon-only buttons must always have one. */
  label: string;
  icon: ReactNode;
  variant?: 'ghost' | 'secondary';
  size?: ButtonSize;
}

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'md',
  className,
  type,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      aria-label={label}
      title={label}
      className={cn(
        BASE,
        VARIANTS[variant],
        size === 'sm' ? 'size-8' : 'size-10',
        '[&_svg]:size-[18px]',
        className,
      )}
      {...props}
    >
      {icon}
    </button>
  );
}
