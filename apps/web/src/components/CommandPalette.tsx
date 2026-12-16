'use client';

import React, { useState, useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { NavIcon } from '@/components/NavIcon';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { FOOTER_NAV_ITEMS, getWorkspaceNavigation } from '@/lib/navigation';
import './CommandPalette.css';

export default function CommandPalette({
  canAccessRoster = false,
  isAdmin = false,
  isRep,
  open: controlledOpen,
  onOpenChange,
}: {
  canAccessRoster?: boolean;
  isAdmin?: boolean;
  isRep?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };
  const previousFocus = useRef<HTMLElement | null>(null);
  const router = useRouter();
  const resolvedRep = isRep ?? canAccessRoster;
  const sections = getWorkspaceNavigation(usePathname() || '/', { isAdmin, isRep: resolvedRep });

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (!open) previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (controlledOpen === undefined) {
          setUncontrolledOpen(!open);
        }
        onOpenChange?.(!open);
      }
    };

    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [open, controlledOpen, onOpenChange]);

  const runCommand = (command: () => void) => {
    setOpen(false);
    command();
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Search Talora"
      label="Global Command Menu"
      onCloseAutoFocus={event => {
        if (previousFocus.current?.isConnected) {
          event.preventDefault();
          previousFocus.current.focus();
        }
      }}
    >
      <CommandInput aria-label="Search pages and commands" placeholder="Search pages…" autoFocus />

      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>

        {sections.map(section => (
          <CommandGroup key={section.id} heading={section.label}>
            {section.items.map(item => (
              <CommandItem key={item.href} onSelect={() => runCommand(() => router.push(item.href))}>
                <NavIcon iconKey={item.iconKey} size={16} className="cmdk-item-icon" />
                {item.label}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}

        <CommandGroup heading="Account">
          {FOOTER_NAV_ITEMS.map(item => (
            <CommandItem key={item.href} onSelect={() => runCommand(() => router.push(item.href))}>
              <NavIcon iconKey={item.iconKey} size={16} className="cmdk-item-icon" />
              {item.label}
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandGroup heading="Actions">
          <CommandItem
            onSelect={() =>
              runCommand(() => {
                const form = document.createElement('form');
                form.method = 'POST';
                form.action = '/api/v1/auth/logout';
                document.body.appendChild(form);
                form.submit();
              })
            }
          >
            <LogOut className="cmdk-item-icon text-danger" size={16} />
            Log out
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
