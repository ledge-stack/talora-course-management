import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ClassRepresentativesPanel } from '@/components/class-rep/ClassRepresentativesPanel';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe('ClassRepresentativesPanel UI', () => {
  it('renders same-class co-rep delegation panel with accessible loading status', () => {
    const html = renderToStaticMarkup(
      <ClassRepresentativesPanel classId="class-a" className="BSCS Year 2 (2025 intake)" />,
    );
    expect(html).toContain('Same-class co-rep delegation');
    expect(html).toContain('BSCS Year 2 (2025 intake)');
    expect(html).toContain('Loading class representatives');
    expect(html).toContain('role="status"');
  });
});
