import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '@/lib/context/AuthContext';
import { KeepAwake } from '@/components/layout/KeepAwake';
import { ToastProvider } from '@/lib/context/ToastContext';
import { OutfitsProvider } from '@/lib/context/OutfitsContext';

export const metadata: Metadata = {
  title: 'Charis: know before you buy',
  description: 'See clothes on you, with what you already own, before you spend anything.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,600;0,700;1,400&family=Hanken+Grotesk:wght@300;400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <KeepAwake />
        <AuthProvider>
          <OutfitsProvider>
            <ToastProvider>{children}</ToastProvider>
          </OutfitsProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
