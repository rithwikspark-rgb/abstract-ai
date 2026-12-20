import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/newsreader';
import '@fontsource-variable/newsreader/wght-italic.css';
import './globals.css';
import './panels.css';
import './responsive.css';
import './landing.css';

export const metadata: Metadata = {
  title: 'Abstract AI — College advisor',
  description:
    'A college advisor for adult learners. Compare universities, explore courses and plan your education budget.',
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  );
}
