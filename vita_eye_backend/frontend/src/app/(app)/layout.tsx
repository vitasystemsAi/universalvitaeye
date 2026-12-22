'use client';

import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { AuthProvider } from '@/lib/auth';
import { LocalRecordingProvider } from '@/lib/localRecordings/LocalRecordingProvider';

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <LocalRecordingProvider>
        <AppShell>{children}</AppShell>
      </LocalRecordingProvider>
    </AuthProvider>
  );
}
