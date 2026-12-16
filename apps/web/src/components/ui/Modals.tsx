'use client';

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
}

/** Confirmation dialog prioritizing safe cancel focus on destructive actions and full-width mobile buttons. */
export function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  destructive = false,
}: ConfirmModalProps) {
  return (
    <Dialog open={isOpen} onOpenChange={open => !open && onClose()}>
      <DialogContent size="sm" aria-describedby={description ? undefined : undefined}>
        <DialogHeader>
          <DialogTitle className="text-lg">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogFooter className="pt-2">
          <Button
            type="button"
            variant="secondary"
            className="w-full sm:w-auto"
            onClick={onClose}
            autoFocus={destructive}
          >
            {cancelText}
          </Button>
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            className="w-full sm:w-auto"
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface PromptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (val: string) => void;
  title: string;
  description?: string;
  inputLabel?: string;
  placeholder?: string;
  submitText?: string;
  cancelText?: string;
}

/** Single-field modal prompt using shadcn Dialog, Label, Input (16px mobile floor), and Button. */
export function PromptModal({
  isOpen,
  onClose,
  onSubmit,
  title,
  description,
  inputLabel,
  placeholder = '',
  submitText = 'Submit',
  cancelText = 'Cancel',
}: PromptModalProps) {
  const [val, setVal] = React.useState('');
  const inputId = React.useId();

  React.useEffect(() => {
    if (isOpen) setVal('');
  }, [isOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = val.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={open => !open && onClose()}>
      <DialogContent size="sm" aria-describedby={description ? undefined : undefined}>
        <DialogHeader>
          <DialogTitle className="text-lg">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            {inputLabel && <Label htmlFor={inputId}>{inputLabel}</Label>}
            <Input
              id={inputId}
              type="text"
              value={val}
              onChange={e => setVal(e.target.value)}
              placeholder={placeholder}
              aria-label={inputLabel ? undefined : title}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" className="w-full sm:w-auto" onClick={onClose}>
              {cancelText}
            </Button>
            <Button type="submit" className="w-full sm:w-auto" disabled={!val.trim()}>
              {submitText}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
