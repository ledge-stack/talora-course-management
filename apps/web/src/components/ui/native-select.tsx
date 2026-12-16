'use client';

import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export type NativeSelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

/** Recursively extracts visible label text from `<option>` children including interpolated fragments. */
function extractOptionText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractOptionText).join('');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractOptionText(node.props.children);
  }
  return '';
}

/** Collects option value/label pairs from `<option>`, `<optgroup>`, and fragment children. */
function collectOptions(children: React.ReactNode): Array<{ value: string; label: string }> {
  const result: Array<{ value: string; label: string }> = [];
  React.Children.forEach(children, child => {
    if (!React.isValidElement<{ value?: string | number | readonly string[]; children?: React.ReactNode }>(child)) {
      return;
    }
    if (child.type === 'option') {
      const label = extractOptionText(child.props.children);
      const rawValue = child.props.value;
      const value = rawValue !== undefined ? String(rawValue) : label;
      result.push({ value, label });
      return;
    }
    if (child.props.children) {
      result.push(...collectOptions(child.props.children));
    }
  });
  return result;
}

/**
 * Accessible native `<select>` styled in Nocturne tokens with one clean Lucide chevron.
 * Uses an accessible invisible native `<select>` overlay over a Nocturne display surface
 * (matching `CourseSwitcher` / `workspace-select-shell`) so native mobile pickers and
 * keyboard navigation work without Chromium/Blink duplicate dropdown arrows.
 */
const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, children, value, defaultValue, onChange, ...props }, ref) => {
    const options = collectOptions(children);
    const [uncontrolledValue, setUncontrolledValue] = React.useState<string>(() =>
      defaultValue !== undefined ? String(defaultValue) : (options[0]?.value ?? ''),
    );
    const activeValue = value !== undefined ? String(value) : uncontrolledValue;
    const selectedLabel = options.find(option => option.value === activeValue)?.label ?? options[0]?.label ?? '';

    return (
      <div
        className={cn(
          'talora-native-select-shell relative flex min-h-[44px] w-full min-w-0 items-center rounded-[var(--radius-md)] border border-border-subtle bg-input-bg',
          'font-sans text-base sm:text-sm text-text-primary transition-[border-color,box-shadow] duration-150',
          'has-[select:disabled]:cursor-not-allowed has-[select:disabled]:opacity-50',
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="talora-native-select-display pointer-events-none flex w-full min-w-0 items-center justify-between gap-2 px-3.5 py-2.5"
        >
          <span className="min-w-0 flex-1 truncate">{selectedLabel}</span>
          <ChevronDown
            size={16}
            strokeWidth={1.75}
            className="shrink-0 text-text-muted"
          />
        </span>
        <select
          ref={ref}
          value={value}
          defaultValue={defaultValue}
          onChange={event => {
            if (value === undefined) {
              setUncontrolledValue(event.target.value);
            }
            onChange?.(event);
          }}
          className="talora-native-select-control absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed font-sans text-base sm:text-sm text-text-primary bg-bg-surface"
          {...props}
        >
          {children}
        </select>
      </div>
    );
  },
);
NativeSelect.displayName = 'NativeSelect';

export { NativeSelect };
