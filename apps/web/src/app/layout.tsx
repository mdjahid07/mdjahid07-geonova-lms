import type { Metadata } from 'next';
import './globals.css';
import { Providers } from './providers';
import { SiteHeader } from '@/components/site-header';

export const metadata: Metadata = {
  title: 'GeoNova LMS — Geospatial skilling',
  description:
    'Data-native GIS courses with real Indian datasets, machine-verified practical grading, and verifiable certificates.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en-IN">
      <body>
        <Providers>
          <SiteHeader />
          <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
          <footer className="mx-auto flex flex-wrap justify-between gap-2 border-t px-4 py-6 text-sm max-w-6xl">
            <span>GeoNova Analytics LLP</span>
            <a
              className="text-gn-primary"
              href="mailto:geonovaanalytics@gmail.com"
            >
              geonovaanalytics@gmail.com
            </a>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
