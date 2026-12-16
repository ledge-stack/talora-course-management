'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { Bell, LogOut, Moon, Settings2, ShieldCheck, Sun, User } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/** Submits the persistent logout form outside the unmounting Radix menu portal. */
export function submitAccountLogout(form: Pick<HTMLFormElement, 'submit'> | null): boolean {
  if (!form) return false;
  form.submit();
  return true;
}

export default function AccountMenu({
  userName,
  userInitials,
  userRole,
  isRep,
  isAdmin,
  unreadCount = 0,
}: {
  userName: string;
  userInitials: string;
  userRole: string;
  isRep: boolean;
  isAdmin: boolean;
  unreadCount?: number;
}) {
  const { setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutFormRef = useRef<HTMLFormElement>(null);

  useEffect(() => setMounted(true), []);

  const isLight = mounted && resolvedTheme === 'light';

  return (
    <>
      <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="workspace-account-trigger group inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-primary"
          aria-label="Profile and settings"
        >
          <span
            aria-hidden="true"
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full border border-border-strong bg-bg-surface-hover font-mono text-xs font-semibold text-text-primary transition-colors group-hover:border-[var(--accent-secondary)] group-data-[state=open]:border-[var(--accent-secondary)] group-data-[state=open]:bg-[var(--color-info-bg)]"
          >
            {userInitials}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <div className="px-2.5 py-2">
          <div className="truncate text-sm font-semibold text-text-primary">{userName}</div>
          <div className="mt-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-text-muted">
            {userRole}
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profile">
            <User size={15} strokeWidth={1.75} aria-hidden="true" className="text-text-muted" />
            <span>Profile &amp; settings</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/notifications" className="flex w-full items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <Bell size={15} strokeWidth={1.75} aria-hidden="true" className="text-text-muted" />
              <span>Notifications</span>
            </span>
            {unreadCount > 0 && (
              <span className="rounded-[var(--radius-xs)] bg-[var(--color-info-bg)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-info">
                {unreadCount}
              </span>
            )}
          </Link>
        </DropdownMenuItem>
        {isRep && (
          <DropdownMenuItem asChild>
            <Link href="/class-rep">
              <ShieldCheck size={15} strokeWidth={1.75} aria-hidden="true" className="text-text-muted" />
              <span>Class rep tools</span>
            </Link>
          </DropdownMenuItem>
        )}
        {isAdmin && (
          <DropdownMenuItem asChild>
            <Link href="/admin">
              <Settings2 size={15} strokeWidth={1.75} aria-hidden="true" className="text-text-muted" />
              <span>Admin tools</span>
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={!mounted}
          onSelect={() => setTheme(isLight ? 'dark' : 'light')}
        >
          {isLight ? (
            <Moon size={15} strokeWidth={1.75} aria-hidden="true" className="text-text-muted" />
          ) : (
            <Sun size={15} strokeWidth={1.75} aria-hidden="true" className="text-text-muted" />
          )}
          <span>{!mounted ? 'Switch theme' : isLight ? 'Switch to dark theme' : 'Switch to light theme'}</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={loggingOut}
          onSelect={() => {
            if (loggingOut) return;
            setLoggingOut(true);
            submitAccountLogout(logoutFormRef.current);
          }}
          className="text-danger focus:text-danger data-[highlighted]:bg-danger-bg data-[highlighted]:text-danger"
        >
          <LogOut size={15} strokeWidth={1.75} aria-hidden="true" />
          <span>{loggingOut ? 'Logging out…' : 'Log out'}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
      </DropdownMenu>
      <form ref={logoutFormRef} action="/api/v1/auth/logout" method="POST" hidden aria-hidden="true" />
    </>
  );
}
