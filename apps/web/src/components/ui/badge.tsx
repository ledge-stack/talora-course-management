import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  [
    'inline-flex items-center gap-1 rounded-[var(--radius-xs)] px-2 py-0.5',
    'font-mono text-[0.6875rem] font-medium uppercase tracking-[0.04em] leading-tight whitespace-nowrap',
  ].join(' '),
  {
    variants: {
      variant: {
        default: 'bg-bg-surface-hover text-text-secondary',
        secondary: 'bg-bg-surface-hover text-text-secondary',
        primary: 'bg-primary-transparent text-primary',
        success: 'bg-success-bg text-success',
        warning: 'bg-warning-bg text-warning',
        danger: 'bg-danger-bg text-danger',
        destructive: 'bg-danger-bg text-danger',
        info: 'bg-info-bg text-info',
        outline: 'border border-border-strong bg-transparent text-text-secondary',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

/** Monospace Nocturne status or metadata chip following the 6px `--radius-xs` shape rule. */
function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
