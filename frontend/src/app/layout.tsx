import type { ReactNode } from 'react';
import { Geist } from 'next/font/google';
import { Providers } from './providers';
import './globals.css';

const displayFont = Geist({
  subsets: ['latin'],
  variable: '--font-display'
});

const bodyFont = Geist({
  subsets: ['latin'],
  variable: '--font-body'
});

export const metadata = {
  title: 'MMS',
  description: 'Medical Shop Management System'
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${displayFont.variable} ${bodyFont.variable}`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
