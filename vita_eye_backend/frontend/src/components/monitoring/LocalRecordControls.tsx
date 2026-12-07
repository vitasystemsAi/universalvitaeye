'use client';

import { Circle, FolderOpen, HardDrive, Square } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Button, Field, Select } from '@/components/ui/primitives';
import { useAuth } from '@/lib/auth';
import { useLocalRecording } from '@/lib/localRecordings/LocalRecordingProvider';
import { LOCAL_RETENTION_MAX, LOCAL_RETENTION_MIN } from '@/lib/localRecordings/types';
import { useMonitor } from '@/lib/monitor';
import { isLocalCamera, type Camera } from '@/lib/types';

export function LocalRecordControls({ cameras }: { cameras: Camera[] }) {
  const { can } = useAuth();
  const monitor = useMonitor();
  const rec = useLocalRecording();
  const [days, setDays] = useState(String(rec.settings.retentionDays));
  const admin = can('cameras:monitor');

  useEffect(() => {
    setDays(String(rec.settings.retentionDays));
  }, [rec.settings.retentionDays]);

  const candidates = useMemo(
    () => cameras.filter((c) => c.isActive && c.monitoringEnabled).sort((a, b) => a.cameraName.localeCompare(b.cameraName)),
    [cameras],
  );

  const preferred = useMemo(() => {
    if (rec.target) return candidates.find((c) => c.id === rec.target?.cameraId) ?? null;
    if (monitor.session) return candidates.find((c) => c.id === monitor.session?.cameraId) ?? null;
    return candidates[0] ?? null;
  }, [candidates, monitor.session, rec.target]);

  const [cameraId, setCameraId] = useState(preferred?.id ?? '');
  useEffect(() => {
    if (preferred && (!cameraId || !candidates.some((c) => c.id === cameraId))) setCameraId(preferred.id);
  }, [cameraId, candidates, preferred]);

  const camera = candidates.find((c) => c.id === cameraId) ?? preferred;
  const recording = rec.phase === 'recording' || rec.phase === 'stopping';

  useEffect(() => {
    if (!recording || !camera || rec.target?.cameraId !== camera.id) {
      if (!recording) rec.setPaintSource(null);
      return;
    }
    const local = isLocalCamera(camera.cameraType) && monitor.session?.cameraId === camera.id;
    rec.setPaintSource({
      stream: local ? monitor.stream : null,
      getCanvas: null,
      faces: local ? monitor.faces : [],
      mirror: camera.cameraType === 'BROWSER',
    });
  }, [camera, monitor.faces, monitor.session?.cameraId, monitor.stream, rec, recording]);

  if (!admin) return null;

  if (!rec.supported) {
    return (
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
        Local folder recording needs Chrome or Edge on this PC. Detection History on the server is unchanged.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-ink-700/80 bg-ink-900/60 p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-ink-100">
            <HardDrive className="h-4 w-4 text-brand-300" />
            Record live view on this PC
          </p>
          <p className="mt-1 text-xs text-ink-400">
            Saves video with live labels into a folder you choose. Older days are deleted automatically when the retention window rolls forward.
          </p>
        </div>
        {recording && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600/90 px-2.5 py-1 text-xs font-semibold text-white">
            <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> REC
            {rec.startedAt ? ` · since ${new Date(rec.startedAt).toLocaleTimeString()}` : ''}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[180px] flex-1">
          <Field label="Camera">
            <Select value={camera?.id ?? ''} onChange={(e) => setCameraId(e.target.value)} disabled={recording || !candidates.length}>
              {!candidates.length && <option value="">Start monitoring a camera first</option>}
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.cameraName} — {c.location}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-36">
          <Field label="Keep offline (days)">
            <Select
              value={days}
              disabled={recording}
              onChange={(e) => {
                setDays(e.target.value);
                void rec.setRetentionDays(Number(e.target.value));
              }}
            >
              {Array.from({ length: LOCAL_RETENTION_MAX - LOCAL_RETENTION_MIN + 1 }, (_, i) => LOCAL_RETENTION_MIN + i).map((n) => (
                <option key={n} value={n}>
                  {n} day{n === 1 ? '' : 's'}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Button variant="secondary" icon={<FolderOpen className="h-4 w-4" />} onClick={() => void rec.chooseFolder()} disabled={recording}>
          {rec.folderReady ? rec.settings.folderName || 'Change folder' : 'Choose folder'}
        </Button>
        {recording ? (
          <Button variant="danger" icon={<Square className="h-4 w-4" />} loading={rec.phase === 'stopping'} onClick={() => void rec.stopRecording()}>
            Stop recording
          </Button>
        ) : (
          <Button
            icon={<Circle className="h-4 w-4 fill-current" />}
            loading={rec.phase === 'arming'}
            disabled={!camera}
            onClick={() => camera && void rec.startRecording({ cameraId: camera.id, cameraName: camera.cameraName })}
          >
            Start recording
          </Button>
        )}
      </div>

      <p className="mt-3 text-xs text-ink-400">
        {rec.folderReady
          ? `Folder “${rec.settings.folderName}” · keep ${rec.settings.retentionDays} days. Example: with 5 days, when day 6 is written the oldest day is deleted.`
          : 'Choose a folder once. Chrome/Edge will remember it on this PC and ask for permission again after a reload.'}
        {' '}
        Open <Link href="/recordings" className="text-brand-300 hover:text-brand-200">Local recordings</Link> to play or save a copy.
      </p>
    </div>
  );
}
