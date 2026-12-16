import React from 'react';
import type { Metadata, Viewport } from 'next';
import { Newsreader, Ubuntu_Sans, Ubuntu_Sans_Mono } from 'next/font/google';
import './globals.css';

import { ThemeProvider } from '@/components/ThemeProvider';
import { Analytics } from '@vercel/analytics/next';
import { Toaster } from '@/components/ui/sonner';

const ubuntuSans = Ubuntu_Sans({
  subsets: ['latin'],
  variable: '--font-ubuntu-sans',
  display: 'swap',
});

const newsreader = Newsreader({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  variable: '--font-newsreader',
  display: 'swap',
});

const ubuntuSansMono = Ubuntu_Sans_Mono({
  subsets: ['latin'],
  variable: '--font-ubuntu-sans-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Talora — Class & Group Coordination Platform',
  description: 'API-first university class coordination, group formation, and submission management platform.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Talora',
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0D0B14' },
    { media: '(prefers-color-scheme: light)', color: '#F7F5FA' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${ubuntuSans.variable} ${newsreader.variable} ${ubuntuSansMono.variable}`}
      suppressHydrationWarning
    >
      <body>
        <ThemeProvider attribute="data-theme" defaultTheme="system" enableSystem>
          {children}
          <Toaster position="bottom-right" theme="system" />
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  );
}
