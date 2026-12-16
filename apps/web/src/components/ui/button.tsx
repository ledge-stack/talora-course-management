import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap font-sans font-semibold tracking-[-0.01em]',
    'rounded-[var(--radius-md)] transition-[background-color,border-color,color,transform] duration-150',
    'active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed',
    'focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-primary',
    'select-none shrink-0',
  ].join(' '),
  {
    variants: {
      variant: {
        default: 'bg-primary-btn text-primary-btn-fg hover:bg-primary-btn-hover',
        secondary: 'border border-border-strong bg-transparent text-text-primary hover:bg-bg-surface-hover',
        outline: 'border border-border-strong bg-bg-surface text-text-primary hover:bg-bg-surface-hover',
        ghost: 'bg-transparent text-text-primary hover:bg-bg-surface-hover',
        destructive:
          'border border-danger bg-danger-bg text-danger hover:bg-danger/20',
        link: 'min-h-[44px] bg-transparent text-primary underline-offset-4 hover:underline p-0 font-semibold',
      },
      size: {
        default: 'min-h-[44px] px-4 py-2 text-sm',
        sm: 'min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs',
        lg: 'min-h-[48px] px-6 py-2.5 text-sm',
        icon: 'min-h-[44px] min-w-[44px] p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

/** Accessible Nocturne-themed action button supporting Polymorphic `asChild` composition. */
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type = 'button', ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        {...(!asChild ? { type } : {})}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
