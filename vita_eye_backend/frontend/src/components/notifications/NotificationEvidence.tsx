'use client';

import { useMemo, useState } from 'react';
import { EvidenceLightbox, EvidenceThumb, useEvidenceImages } from '@/components/events/EvidenceThumbnails';
import { useAuth } from '@/lib/auth';
import type { AppNotification, EventSummary } from '@/lib/types';

/** Maps an alert onto the evidence thumbnail / lightbox shape used by detection history. */
export function notificationEvidenceEvent(n: AppNotification): EventSummary | null {
  if (!n.eventId || !n.evidenceId) return null;
  return {
    id: n.eventId,
    eventType: n.eventType === 'KNOWN' || n.eventType === 'UNKNOWN' || n.eventType === 'UNCERTAIN' ? n.eventType : 'UNCERTAIN',
    confidenceScore: null,
    qualityScore: null,
    eventTimestamp: n.createdAt,
    reviewStatus: 'NEW',
    modelVersion: '',
    framesObserved: 0,
    camera: null,
    person: null,
    hasEvidence: true,
    evidenceId: n.evidenceId,
    faceEvidenceId: n.faceEvidenceId ?? null,
    sceneEvidenceId: n.sceneEvidenceId ?? null,
    evidenceExpired: !!n.evidenceExpired,
    createdAt: n.createdAt,
  };
}

export function useNotificationEvidence(notifications: AppNotification[]) {
  const { can } = useAuth();
  const canView = can('evidence:view');
  const events = useMemo(
    () => notifications.map(notificationEvidenceEvent).filter((e): e is EventSummary => !!e),
    [notifications],
  );
  const images = useEvidenceImages(events, canView);
  const [viewing, setViewing] = useState<EventSummary | null>(null);
  return { canView, images, viewing, setViewing };
}

export function NotificationEvidenceThumb({
  notification,
  image,
  onOpen,
}: {
  notification: AppNotification;
  image: string | 'error' | undefined;
  onOpen: (event: EventSummary) => void;
}) {
  const event = notificationEvidenceEvent(notification);
  if (!event) return null;
  return <EvidenceThumb event={event} image={image} onOpen={() => onOpen(event)} />;
}

export function NotificationEvidenceLightbox({
  event,
  image,
  onClose,
}: {
  event: EventSummary | null;
  image: string | 'error' | undefined;
  onClose: () => void;
}) {
  return <EvidenceLightbox event={event} image={image} onClose={onClose} />;
}
