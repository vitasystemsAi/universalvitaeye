'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { SelfEnrollWizard } from '@/components/persons/SelfEnrollWizard';
import { api, errorMessage } from '@/lib/api';

interface HostelInfo {
  code: string;
  hostelName: string;
  organizationName: string;
  consentFormVersion: string;
}

export default function PublicEnrollPage() {
  const params = useParams<{ code: string }>();
  const code = String(params.code || '');
  const [hostel, setHostel] = useState<HostelInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const { data } = await api.get<HostelInfo>(`/public/enroll/${code}`);
        if (!cancelled) setHostel(data);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-ink-700 bg-ink-900/80 px-6 py-10 text-center text-sm text-ink-300">
        Opening enrollment…
      </div>
    );
  }

  if (error || !hostel) {
    return (
      <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-6 py-8 text-center">
        <p className="font-semibold text-red-200">Cannot open this QR</p>
        <p className="mt-2 text-sm text-red-100/80">{error || 'Unknown hostel code.'}</p>
        <p className="mt-4 text-xs text-ink-400">Ask the hostel desk to confirm the Vita Eye link is active.</p>
      </div>
    );
  }

  return <SelfEnrollWizard hostel={hostel} />;
}
