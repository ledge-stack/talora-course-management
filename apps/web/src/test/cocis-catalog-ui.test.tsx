import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CocisCatalogProvisionCard } from '@/components/admin/CocisCatalogProvisionCard';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe('CocisCatalogProvisionCard UI', () => {
  it('renders official CoCIS heading, source link, Semester 2 dates, and loading status', () => {
    const html = renderToStaticMarkup(<CocisCatalogProvisionCard />);
    expect(html).toContain('Makerere CoCIS · Official Catalog');
    expect(html).toContain('SCIT &amp; EASLIS Semester 2 (2026/2027) catalog');
    expect(html).toContain('https://cocis.mak.ac.ug/academics/academic-programs/undergraduate-programs/');
    expect(html).toContain('Semester 2: 16 Jan 2027 – 16 May 2027');
    expect(html).toContain('role="status"');
  });
});
