'use client';

import { ImageOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Spinner } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/components/ui/cn';
import type { EventDetail } from '@/lib/types';

type Evidence = EventDetail['evidence'][number];

export const EVIDENCE_LABELS: Record<string, string> = { FACE: 'Face close-up', SNAPSHOT: 'Full photo', CLIP: 'Video clip' };

/**
 * Evidence is never embedded in API responses. Opening the page requests short-lived signed URLs
 * (one audited batch) bound to the current user, then loads the decrypted images.
 */
export function EvidenceViewer({ evidence }: { evidence: Evidence[] }) {
  const [urls, setUrls] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Keyed by id so live event updates do not request (and audit) the same evidence again.
  const viewableIds = evidence.filter((v) => !v.expired).map((v) => v.id).join(',');
  const paired = evidence.length > 1;

  useEffect(() => {
    if (!viewableIds) return;
    let cancelled = false;
    api
      .get<Record<string, { url: string; expiresAt: string }>>('/evidence/urls', { ids: viewableIds.split(',') })
      .then(({ data }) => {
        if (cancelled) return;
        setError(null);
        setUrls(Object.fromEntries(Object.entries(data).map(([id, v]) => [id, v.url])));
      })
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [viewableIds]);

  function failed() {
    setUrls(null);
    setError('The signed link expired or access was denied. Refresh the page to try again.');
  }

  return (
    <div className="space-y-4">
      <div className={cn('grid gap-4', paired && 'md:grid-cols-5')}>
        {evidence.map((v) => {
          const isFace = v.evidenceType === 'FACE';
          const src = urls?.[v.id];
          return (
            <figure key={v.id} className={cn('space-y-2', paired && (isFace ? 'md:col-span-2' : 'md:col-span-3'))}>
              <div className={cn('relative flex items-center justify-center overflow-hidden rounded-lg border border-ink-700 bg-ink-950', isFace ? 'aspect-square' : paired ? 'aspect-video md:aspect-[3/2]' : 'aspect-video')}>
                {v.expired ? (
                  <div className="flex flex-col items-center gap-2 p-4 text-center text-sm text-ink-400">
                    <ImageOff className="h-6 w-6" /> Expired under the retention policy
                  </div>
                ) : src ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img loading="lazy" decoding="async" src={src} alt={EVIDENCE_LABELS[v.evidenceType] ?? 'Detection evidence'} className="h-full w-full object-contain" onError={failed} />
                ) : (
                  <div className="flex flex-col items-center gap-2 p-4 text-ink-400">
                    {error || urls ? <ImageOff className="h-6 w-6" /> : <Spinner />}
                  </div>
                )}
              </div>
              <figcaption className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-ink-200">{EVIDENCE_LABELS[v.evidenceType] ?? v.evidenceType}</span>
                <span className="font-mono text-ink-500" title={`SHA-256 ${v.contentHash}`}>
                  SHA-256 {v.contentHash.slice(0, 12)}…
                </span>
              </figcaption>
            </figure>
          );
        })}
      </div>
      {error && <p className="text-center text-xs text-red-400">{error}</p>}
    </div>
  );
}
