'use client';

import { Circle, FolderOpen, HardDrive, RotateCcw, Square, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Button, Field, Select } from '@/components/ui/primitives';
import { useAuth } from '@/lib/auth';
import { useLocalRecording } from '@/lib/localRecordings/LocalRecordingProvider';
import { LOCAL_RETENTION_MAX, LOCAL_RETENTION_MIN, type RecordingMode } from '@/lib/localRecordings/types';
import { useMonitor } from '@/lib/monitor';
import type { Camera } from '@/lib/types';

export function LocalRecordControls({ cameras }: { cameras: Camera[] }) {
  const { can } = useAuth();
  const monitor = useMonitor();
  const rec = useLocalRecording();
  const [days, setDays] = useState(String(rec.settings.retentionDays));
  const [mode, setMode] = useState<RecordingMode>(rec.settings.recordingMode ?? 'continuous');
  const [resuming, setResuming] = useState(false);
  const admin = can('cameras:monitor');

  useEffect(() => {
    setDays(String(rec.settings.retentionDays));
  }, [rec.settings.retentionDays]);

  useEffect(() => {
    setMode(rec.settings.recordingMode ?? 'continuous');
  }, [rec.settings.recordingMode]);

  const candidates = useMemo(
    () => cameras.filter((c) => c.isActive && c.monitoringEnabled).sort((a, b) => a.cameraName.localeCompare(b.cameraName)),
    [cameras],
  );

  const preferred = useMemo(() => {
    if (rec.target) return candidates.find((c) => c.id === rec.target?.cameraId) ?? null;
    if (rec.resumePending) return candidates.find((c) => c.id === rec.resumePending?.cameraId) ?? null;
    if (monitor.session) return candidates.find((c) => c.id === monitor.session?.cameraId) ?? null;
    return candidates[0] ?? null;
  }, [candidates, monitor.session, rec.resumePending, rec.target]);

  const [cameraId, setCameraId] = useState(preferred?.id ?? '');
  useEffect(() => {
    if (preferred && (!cameraId || !candidates.some((c) => c.id === cameraId))) setCameraId(preferred.id);
  }, [cameraId, candidates, preferred]);

  const camera = candidates.find((c) => c.id === cameraId) ?? preferred;
  const recording = rec.phase === 'recording' || rec.phase === 'stopping';
  const needsResume = Boolean(rec.resumePending) && !recording && rec.phase === 'idle';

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
            Saves video with live labels into a folder you choose. Recording intent survives power cuts and resumes when this PC and browser come back.
          </p>
        </div>
        {recording && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600/90 px-2.5 py-1 text-xs font-semibold text-white">
            <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
            {mode === 'motion' ? (rec.capturing ? 'REC · motion' : 'ARMED · waiting') : 'REC · 24/7'}
            {rec.startedAt ? ` · since ${new Date(rec.startedAt).toLocaleTimeString()}` : ''}
          </span>
        )}
      </div>

      {needsResume && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-100">
          <p>
            Recording of <span className="font-medium text-amber-50">{rec.resumePending?.cameraName}</span> was interrupted
            {rec.resumePending?.startedAt ? ` (since ${new Date(rec.resumePending.startedAt).toLocaleString()})` : ''}. Allow folder access if prompted — it continues automatically.
          </p>
          <Button
            size="sm"
            variant="secondary"
            icon={<RotateCcw className="h-3.5 w-3.5" />}
            loading={resuming}
            onClick={() => {
              setResuming(true);
              void rec.resumeRecording().finally(() => setResuming(false));
            }}
          >
            Resume recording
          </Button>
        </div>
      )}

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
        <div className="min-w-[200px] flex-1">
          <Field label="Recording mode">
            <Select
              value={mode}
              disabled={recording}
              onChange={(e) => {
                const next = e.target.value as RecordingMode;
                setMode(next);
                void rec.setRecordingMode(next);
              }}
            >
              <option value="motion">Motion recording — save only when activity is detected</option>
              <option value="continuous">24/7 recording — keep writing every second to this PC</option>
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
        {rec.folderReady && !recording && (
          <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => void rec.forgetFolder()}>
            Disconnect
          </Button>
        )}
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
          ? `Folder “${rec.settings.folderName}” · ${mode === 'motion' ? 'motion clips' : '24/7'} · keep ${rec.settings.retentionDays} days. After a power cut, recording resumes when Chrome/Edge reopens this console.`
          : 'Choose a folder once. Chrome/Edge remembers it on this PC; after a cold boot it may ask for permission once, then recording continues.'}
        {' '}
        {mode === 'motion'
          ? 'Motion mode watches the live picture and only writes a clip when movement or a person is detected (plus a short tail after activity stops).'
          : '24/7 mode keeps encoding continuously into timed files on this PC (leave Chrome/Edge open; it resumes after a power cut).'}
        {' '}
        The camera must be monitoring in <Link href="/monitoring" className="text-brand-300 hover:text-brand-200">Live Monitoring</Link>. Clips appear in the list below so you can play or save a copy.
      </p>
    </div>
  );
}
