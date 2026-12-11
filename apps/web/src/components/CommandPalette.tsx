"use client";

import React, { useState, useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import * as Dialog from '@radix-ui/react-dialog';
import { Search, LogOut, X } from 'lucide-react';
import { NavIcon } from '@/components/NavIcon';
import { FOOTER_NAV_ITEMS, getWorkspaceNavigation } from '@/lib/navigation';
import './CommandPalette.css';

export default function CommandPalette({
  canAccessRoster = false,
  isAdmin = false,
  isRep,
}: {
  canAccessRoster?: boolean;
  isAdmin?: boolean;
  isRep?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const previousFocus = useRef<HTMLElement | null>(null);
  const router = useRouter();
  const resolvedRep = isRep ?? canAccessRoster;
  const sections = getWorkspaceNavigation(usePathname() || '/', { isAdmin, isRep: resolvedRep });

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (!open) previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setOpen(!open);
      }
    };

    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [open]);

  const runCommand = (command: () => void) => {
    setOpen(false);
    command();
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="cmdk-dialog-overlay" />
        <Dialog.Content
          className="cmdk-dialog"
          aria-describedby={undefined}
          onCloseAutoFocus={event => {
            if (previousFocus.current?.isConnected) {
              event.preventDefault();
              previousFocus.current.focus();
            }
          }}
        >
          <Dialog.Title className="cmdk-visually-hidden">Search Talora</Dialog.Title>
          <Command label="Global Command Menu">
            <div className="cmdk-input-wrapper">
              <Search className="cmdk-icon" size={18} />
              <Command.Input aria-label="Search pages and commands" placeholder="Search pages…" autoFocus />
              <Dialog.Close className="cmdk-close" aria-label="Close search">
                <X size={16} />
              </Dialog.Close>
            </div>

            <Command.List>
              <Command.Empty>No results found.</Command.Empty>

              {sections.map(section => (
                <Command.Group key={section.id} heading={section.label}>
                  {section.items.map(item => (
                    <Command.Item key={item.href} onSelect={() => runCommand(() => router.push(item.href))}>
                      <NavIcon iconKey={item.iconKey} size={16} className="cmdk-item-icon" />
                      {item.label}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}

              <Command.Group heading="Account">
                {FOOTER_NAV_ITEMS.map(item => (
                  <Command.Item key={item.href} onSelect={() => runCommand(() => router.push(item.href))}>
                    <NavIcon iconKey={item.iconKey} size={16} className="cmdk-item-icon" />
                    {item.label}
                  </Command.Item>
                ))}
              </Command.Group>

              <Command.Group heading="Actions">
                <Command.Item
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
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
