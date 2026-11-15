"use client";

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import * as Dialog from '@radix-ui/react-dialog';
import { Search, Compass, Users, LayoutDashboard, Settings, LogOut, X } from 'lucide-react';
import './CommandPalette.css';

export default function CommandPalette({ canAccessRoster = false }: { canAccessRoster?: boolean }) {
  const [open, setOpen] = useState(false);
  const previousFocus = useRef<HTMLElement | null>(null);
  const router = useRouter();

  // Toggle the menu when ⌘K is pressed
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
        <Dialog.Content className="cmdk-dialog" aria-describedby={undefined} onCloseAutoFocus={(event) => {
          if (previousFocus.current?.isConnected) { event.preventDefault(); previousFocus.current.focus(); }
        }}>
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

            <Command.Group heading="Navigation">
              <Command.Item onSelect={() => runCommand(() => router.push('/'))}>
                <LayoutDashboard className="cmdk-item-icon" size={16} />
                Dashboard
              </Command.Item>
              {canAccessRoster && <Command.Item onSelect={() => runCommand(() => router.push('/roster'))}>
                <Users className="cmdk-item-icon" size={16} />
                Class Roster
              </Command.Item>}
              <Command.Item onSelect={() => runCommand(() => router.push('/groups'))}>
                <Compass className="cmdk-item-icon" size={16} />
                Groups
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Settings">
              <Command.Item onSelect={() => runCommand(() => router.push('/profile'))}>
                <Settings className="cmdk-item-icon" size={16} />
                Profile Settings
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Actions">
              <Command.Item 
                onSelect={() => runCommand(() => {
                  const form = document.createElement('form');
                  form.method = 'POST';
                  form.action = '/api/v1/auth/logout';
                  document.body.appendChild(form);
                  form.submit();
                })}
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
