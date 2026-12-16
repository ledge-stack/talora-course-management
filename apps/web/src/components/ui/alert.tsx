import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const alertVariants = cva(
  [
    'relative w-full rounded-[var(--radius-md)] border px-4 py-3 text-sm leading-relaxed',
    'flex items-start gap-3',
  ].join(' '),
  {
    variants: {
      variant: {
        default: 'border-border-subtle bg-bg-surface text-text-primary',
        info: 'border-info/60 bg-info-bg text-info',
        success: 'border-success/60 bg-success-bg text-success',
        warning: 'border-warning/60 bg-warning-bg text-warning',
        destructive: 'border-danger bg-danger-bg text-danger',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {}

/** Nocturne inline feedback callout with uniform 1px border and semantic status variants. */
const Alert = React.forwardRef<HTMLDivElement, AlertProps>(
  ({ className, variant, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  ),
);
Alert.displayName = 'Alert';

const AlertTitle = React.forwardRef<HTMLHeadingElement, React.HTMLAttributes<HTMLHeadingElement>>(
  ({ className, ...props }, ref) => (
    <h4
      ref={ref}
      className={cn('font-sans text-sm font-semibold leading-snug tracking-[-0.01em] m-0', className)}
      {...props}
    />
  ),
);
AlertTitle.displayName = 'AlertTitle';

const AlertDescription = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('text-sm leading-relaxed opacity-95 min-w-0 flex-1', className)}
      {...props}
    />
  ),
);
AlertDescription.displayName = 'AlertDescription';

export { Alert, AlertTitle, AlertDescription, alertVariants };
