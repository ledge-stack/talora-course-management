'use client';

import * as React from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { Search, X } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const Command = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive>
>(({ className, ...props }, ref) => (
  <CommandPrimitive
    ref={ref}
    className={cn('flex h-full w-full flex-col overflow-hidden text-text-primary', className)}
    {...props}
  />
));
Command.displayName = CommandPrimitive.displayName;

interface CommandDialogProps extends React.ComponentPropsWithoutRef<typeof Dialog> {
  title?: string;
  label?: string;
  onCloseAutoFocus?: (event: Event) => void;
}

/** Accessible keyboard-driven Command Palette built on shadcn Dialog + cmdk with 44px touch items. */
function CommandDialog({
  children,
  title = 'Search Talora',
  label = 'Global Command Menu',
  onCloseAutoFocus,
  ...props
}: CommandDialogProps) {
  return (
    <Dialog {...props}>
      <DialogContent
        hideCloseButton
        aria-describedby={undefined}
        onCloseAutoFocus={onCloseAutoFocus}
        className="cmdk-dialog p-0 sm:p-0 overflow-hidden sm:top-[15vh] sm:translate-y-0 sm:max-w-[640px]"
      >
        <DialogTitle className="cmdk-visually-hidden">{title}</DialogTitle>
        <Command label={label}>{children}</Command>
      </DialogContent>
    </Dialog>
  );
}

const CommandInput = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Input>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Input> & { showClose?: boolean }
>(({ className, showClose = true, ...props }, ref) => (
  <div className="cmdk-input-wrapper flex items-center gap-3 border-b border-border-subtle px-4 py-3 sm:px-5">
    <Search className="cmdk-icon shrink-0 text-text-muted" size={18} strokeWidth={1.75} aria-hidden="true" />
    <CommandPrimitive.Input
      ref={ref}
      className={cn(
        'min-h-[44px] w-full flex-1 bg-transparent font-sans text-base text-text-primary outline-none placeholder:text-text-muted',
        className,
      )}
      {...props}
    />
    {showClose && (
      <DialogClose
        type="button"
        className="cmdk-close inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] bg-bg-surface-hover text-text-secondary transition-colors hover:text-text-primary"
        aria-label="Close search"
      >
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </DialogClose>
    )}
  </div>
));
CommandInput.displayName = CommandPrimitive.Input.displayName;

const CommandList = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.List>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.List
    ref={ref}
    className={cn('max-h-[min(400px,60dvh)] overflow-y-auto overscroll-contain p-2', className)}
    {...props}
  />
));
CommandList.displayName = CommandPrimitive.List.displayName;

const CommandEmpty = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Empty>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Empty>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Empty
    ref={ref}
    className={cn('py-8 text-center text-sm text-text-muted', className)}
    {...props}
  />
));
CommandEmpty.displayName = CommandPrimitive.Empty.displayName;

const CommandGroup = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Group>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Group>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Group ref={ref} className={cn('overflow-hidden', className)} {...props} />
));
CommandGroup.displayName = CommandPrimitive.Group.displayName;

const CommandSeparator = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Separator
    ref={ref}
    className={cn('my-1 h-px bg-[var(--border-rule)]', className)}
    {...props}
  />
));
CommandSeparator.displayName = CommandPrimitive.Separator.displayName;

const CommandItem = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Item>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Item
    ref={ref}
    className={cn(
      'flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[var(--radius-md)] px-3 py-2 text-sm text-text-secondary',
      'transition-colors aria-[selected=true]:bg-bg-surface-hover aria-[selected=true]:text-text-primary',
      className,
    )}
    {...props}
  />
));
CommandItem.displayName = CommandPrimitive.Item.displayName;

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandSeparator,
  CommandItem,
};
