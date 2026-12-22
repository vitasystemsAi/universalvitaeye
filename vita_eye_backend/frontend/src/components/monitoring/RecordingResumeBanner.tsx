'use client';

import { HardDrive, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/primitives';
import { useLocalRecording } from '@/lib/localRecordings/LocalRecordingProvider';

/** Shown after a power cut / crash until local folder recording is running again. */
export function RecordingResumeBanner() {
  const rec = useLocalRecording();
  const [busy, setBusy] = useState(false);
  const pending = rec.resumePending;
  if (!pending || rec.phase !== 'idle' || !rec.supported) return null;

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
      <div className="flex min-w-0 items-start gap-3">
        <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <div className="min-w-0">
          <p className="font-medium text-amber-50">Local recording will resume</p>
          <p className="mt-0.5 text-xs text-amber-100/85">
            {pending.cameraName}
            {pending.recordingMode === 'motion' ? ' (motion)' : ' (24/7)'} was recording before the last shutdown
            {pending.startedAt ? ` · since ${new Date(pending.startedAt).toLocaleString()}` : ''}. Allow folder access if the browser asks.
          </p>
        </div>
      </div>
      <Button
        size="sm"
        variant="secondary"
        icon={<RotateCcw className="h-3.5 w-3.5" />}
        loading={busy}
        onClick={() => {
          setBusy(true);
          void rec.resumeRecording().finally(() => setBusy(false));
        }}
      >
        Resume now
      </Button>
    </div>
  );
}
