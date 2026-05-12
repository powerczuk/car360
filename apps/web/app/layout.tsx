import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Car 360°',
  description: 'Turn 4 corner photos into a spinning 360° video of any car.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
