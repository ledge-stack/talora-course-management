import * as React from 'react';
import { cn } from '@/lib/utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

/** Nocturne-themed text input sized >= 44px for touch and >= 16px on mobile to avoid iOS zoom. */
const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex min-h-[44px] w-full rounded-[var(--radius-md)] border border-border-subtle bg-input-bg px-3.5 py-2.5',
        'font-sans text-base sm:text-sm text-text-primary placeholder:text-text-muted',
        'outline-none transition-[border-color,box-shadow] duration-150',
        'focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary-transparent',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';

export { Input };
