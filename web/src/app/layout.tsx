import type { Metadata } from 'next';
import '@/styles/globals.css';
import { AppProviders } from '@/components/providers/AppProviders';

export const metadata: Metadata = {
  title: 'Aashrya Hub — Property Portfolio & Rent Collection Platform',
  description:
    'Manage residential rooms, commercial shops, and divisible warehouses with backend billing, security deposit accounting, and Owner-wise rent settlement.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased bg-[#F8FAFC] text-[#111827]">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
