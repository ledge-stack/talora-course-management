import * as React from 'react';
import { cn } from '@/lib/utils';

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

/** Nocturne-themed multiline text field with 16px mobile floor and responsive vertical resize. */
const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        'flex min-h-[96px] w-full rounded-[var(--radius-md)] border border-border-subtle bg-input-bg px-3.5 py-2.5',
        'font-sans text-base sm:text-sm text-text-primary placeholder:text-text-muted resize-y',
        'outline-none transition-[border-color,box-shadow] duration-150',
        'focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary-transparent',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = 'Textarea';

export { Textarea };
