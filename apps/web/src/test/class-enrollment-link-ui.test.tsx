import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ClassEnrollmentLinkCard } from '@/components/class-rep/ClassEnrollmentLinkCard';

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

describe('ClassEnrollmentLinkCard UI', () => {
  it('renders class-filtered /enroll share URL, enabled copy button, and external live status region', () => {
    const html = renderToStaticMarkup(
      <ClassEnrollmentLinkCard classId="class-bsse-2" className="BSSE Year 2" />,
    );
    expect(html).toContain('Student enrollment link');
    expect(html).toContain('Share BSSE Year 2 courses');
    expect(html).toContain('/enroll?class=class-bsse-2');
    expect(html).toContain('Copy link');
    expect(html).toContain('Preview link');
    expect(html).toContain('role="status"');
  });
});
