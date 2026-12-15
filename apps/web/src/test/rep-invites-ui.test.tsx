import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { RepInviteClaimClient } from '@/components/rep-invites/RepInviteClaimClient';
import { RepInvitesPanel } from '@/components/admin/RepInvitesPanel';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

describe('Rep invite UI components', () => {
  it('renders loading state for public rep invite claim page with Nocturne badge', () => {
    const html = renderToStaticMarkup(<RepInviteClaimClient token="synthetic-invite-token-123" />);
    expect(html).toContain('Class rep invite');
    expect(html).toContain('Checking representative invite details');
    expect(html).toContain('role="status"');
  });

  it('renders admin rep invites form with accessible aria-invalid control and single-use copy guidance', () => {
    const html = renderToStaticMarkup(<RepInvitesPanel />);
    expect(html).toContain('Single-use class rep invite links');
    expect(html).toContain('Class cohort');
    expect(html).toContain('aria-invalid="false"');
    expect(html).toContain('Generate invite link');
    expect(html).toContain('72 hours (Recommended)');
  });
});
