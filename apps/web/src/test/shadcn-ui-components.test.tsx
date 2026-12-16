import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';

describe('Nocturne shadcn/ui component suite and usage guardrails', () => {
  it('merges conditional classes cleanly via cn()', () => {
    expect(cn('px-2 py-1', 'px-4', false && 'hidden', 'text-sm')).toBe('py-1 px-4 text-sm');
  });

  it('renders Button variants with 44px touch targets, AA CTA tokens, and asChild Link support', () => {
    const primaryHtml = renderToStaticMarkup(<Button>Save course</Button>);
    expect(primaryHtml).toContain('bg-primary-btn');
    expect(primaryHtml).toContain('text-primary-btn-fg');
    expect(primaryHtml).toContain('min-h-[44px]');
    expect(primaryHtml).toContain('rounded-[var(--radius-md)]');
    expect(primaryHtml).toContain('type="button"');

    const destructiveHtml = renderToStaticMarkup(<Button variant="destructive">Remove</Button>);
    expect(destructiveHtml).toContain('border-danger');
    expect(destructiveHtml).toContain('bg-danger-bg');

    const linkHtml = renderToStaticMarkup(
      <Button variant="secondary" asChild>
        <a href="/enroll">Browse offerings</a>
      </Button>,
    );
    expect(linkHtml).toContain('<a');
    expect(linkHtml).toContain('href="/enroll"');
    expect(linkHtml).toContain('border-border-strong');
  });

  it('renders Badge, Card, Input, Textarea, Label, NativeSelect, Alert, and Separator with Nocturne radii and mobile optimality', () => {
    const html = renderToStaticMarkup(
      <div>
        <Badge variant="info">CSC 2101</Badge>
        <Card>
          <CardHeader>
            <CardTitle>Course summary</CardTitle>
            <CardDescription>Semester 2 cohort</CardDescription>
            <CardAction>
              <Badge variant="success">Active</Badge>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Label htmlFor="unit-name">Unit name</Label>
            <Input id="unit-name" placeholder="Computer Networks" />
            <Textarea aria-label="Notes" placeholder="Add notes" />
            <NativeSelect aria-label="Semester">
              <option value="2">Semester 2</option>
            </NativeSelect>
            <Separator className="my-3" />
            <Alert role="alert" variant="destructive">
              <AlertTitle>Error</AlertTitle>
              <AlertDescription>Something needs attention.</AlertDescription>
            </Alert>
          </CardContent>
          <CardFooter>Footer action</CardFooter>
        </Card>
      </div>,
    );

    expect(html).toContain('font-mono');
    expect(html).toContain('rounded-[var(--radius-xs)]');
    expect(html).toContain('rounded-[var(--radius-lg)]');
    expect(html).toContain('shadow-none');
    expect(html).toContain('text-base sm:text-sm');
    expect(html).toContain('talora-native-select-shell');
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-hidden="true"');

    const selectHtml = renderToStaticMarkup(
      <NativeSelect aria-label="Join access" value="closed" onChange={() => undefined}>
        <option value="open">Open — students can join</option>
        <option value="closed">
          Student ({'2300700001'})
        </option>
      </NativeSelect>,
    );
    expect(selectHtml).toContain('talora-native-select-shell');
    expect(selectHtml).toContain('talora-native-select-display');
    expect(selectHtml).toContain('Student (2300700001)');
    expect(selectHtml).toMatch(/<select[^>]*class="[^"]*\btalora-native-select-control\b[^"]*\bopacity-0\b[^"]*"/);
  });

  it('does not declare unlayered .cmdk-dialog positioning rules in CommandPalette.css', () => {
    const cssPath = path.resolve(__dirname, '../components/CommandPalette.css');
    const css = fs.readFileSync(cssPath, 'utf8');
    expect(css).not.toMatch(/^\.cmdk-dialog\s*\{/m);
    expect(css).not.toMatch(/^\.cmdk-dialog-overlay\s*\{/m);
  });

  it('configures apps/web/components.json for Tailwind CSS v4 and Nocturne aliases', () => {
    const configPath = path.resolve(__dirname, '../../components.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

    expect(config.tailwind.css).toBe('src/app/globals.css');
    expect(config.iconLibrary).toBe('lucide');
    expect(config.aliases.ui).toBe('@/components/ui');
    expect(config.aliases.utils).toBe('@/lib/utils');
  });

  it('forbids raw @radix-ui/react-dialog and @radix-ui/react-dropdown-menu imports outside src/components/ui/', () => {
    const roots = [
      path.resolve(__dirname, '../app'),
      path.resolve(__dirname, '../components'),
    ];
    const collectTsx = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? collectTsx(full) : /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
      });

    for (const file of roots.flatMap(collectTsx)) {
      const rel = path.relative(path.resolve(__dirname, '..'), file).replace(/\\/g, '/');
      if (rel.startsWith('components/ui/')) continue;
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `${rel} should compose @/components/ui/dialog instead of raw @radix-ui/react-dialog`).not.toContain(
        '@radix-ui/react-dialog',
      );
      expect(
        content,
        `${rel} should compose @/components/ui/dropdown-menu instead of raw @radix-ui/react-dropdown-menu`,
      ).not.toContain('@radix-ui/react-dropdown-menu');
    }
  });
});
