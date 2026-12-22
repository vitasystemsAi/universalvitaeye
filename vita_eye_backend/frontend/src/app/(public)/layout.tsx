import type { ReactNode } from 'react';
import { Logo } from '@/components/Logo';

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <main className="relative min-h-screen overflow-hidden px-4 py-8 sm:py-12">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(37,99,235,0.16),transparent_55%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.02)_1px,transparent_1px)] bg-[size:40px_40px]" />
      <div className="relative mx-auto w-full max-w-lg">
        <div className="mb-6 flex justify-center">
          <Logo tagline className="h-auto w-[min(100%,18rem)]" />
        </div>
        {children}
        <p className="mt-8 text-center text-xs text-ink-500">
          Vita Eye face enrollment · premises security only · biometrics are not sold
        </p>
      </div>
    </main>
  );
}
