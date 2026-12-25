import type { Metadata, Viewport } from 'next';
import './globals.css';

export const viewport: Viewport = {
  themeColor: '#090A0C',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'DEUKER — Voertuiginspectie & Schade-intelligentie',
  description:
    'AI-gestuurd voertuiginspectie- en schade-intelligentieplatform voor Europese autoverhuurbedrijven.',
  openGraph: {
    title: 'DEUKER — Voertuiginspectie & Schade-intelligentie',
    description:
      'AI-gestuurd voertuiginspectie- en schade-intelligentieplatform voor Europese autoverhuurbedrijven.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DEUKER — Voertuiginspectie & Schade-intelligentie',
    description:
      'AI-gestuurd voertuiginspectie- en schade-intelligentieplatform voor Europese autoverhuurbedrijven.',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'DEUKER',
  },
  icons: {
    icon: '/icon.svg',
    apple: '/apple-touch-icon.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700&display=swap"
        />
      </head>
      <body suppressHydrationWarning className="bg-[#090A0C] text-white min-h-screen antialiased">
        {children}
      </body>
    </html>
  );
}
