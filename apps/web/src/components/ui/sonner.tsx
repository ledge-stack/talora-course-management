'use client';

import { Toaster as Sonner } from 'sonner';

type ToasterProps = React.ComponentProps<typeof Sonner>;

/** Nocturne-styled Sonner notification toaster using surface, border, and Tangerine primary button tokens. */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            'group toast group-[.toaster]:rounded-[var(--radius-lg)] group-[.toaster]:bg-bg-surface group-[.toaster]:text-text-primary group-[.toaster]:border-border-subtle group-[.toaster]:shadow-[var(--workspace-shadow)]',
          description: 'group-[.toast]:text-text-secondary',
          actionButton:
            'group-[.toast]:rounded-[var(--radius-md)] group-[.toast]:bg-primary-btn group-[.toast]:text-primary-btn-fg',
          cancelButton:
            'group-[.toast]:rounded-[var(--radius-md)] group-[.toast]:bg-bg-surface-hover group-[.toast]:text-text-secondary',
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
