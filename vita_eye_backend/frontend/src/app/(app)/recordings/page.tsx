'use client';

import { Download, FolderOpen, HardDrive, Play, RefreshCw, Trash2, Video } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RequirePermission } from '@/components/RequirePermission';
import { Button, Card, EmptyState, ErrorBanner, Field, LoadingBlock, Modal, PageHeader, Select } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { useLocalRecording } from '@/lib/localRecordings/LocalRecordingProvider';
import { formatBytes } from '@/lib/localRecordings/folder';
import { LOCAL_RETENTION_MAX, LOCAL_RETENTION_MIN, type LocalClip } from '@/lib/localRecordings/types';

function RecordingsView() {
  const rec = useLocalRecording();
  const notify = useToast();
  const [clips, setClips] = useState<LocalClip[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState('');
  const [camera, setCamera] = useState('');
  const [playing, setPlaying] = useState<{ clip: LocalClip; url: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [retention, setRetention] = useState(String(rec.settings.retentionDays));

  useEffect(() => {
    setRetention(String(rec.settings.retentionDays));
  }, [rec.settings.retentionDays]);

  const reload = useCallback(async () => {
    if (!rec.folderReady && !rec.settings.folderName) {
      setClips([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const rows = await rec.refreshClips();
      setClips(rows);
    } catch (err) {
      setError((err as Error).message);
      setClips([]);
    } finally {
      setLoading(false);
    }
  }, [rec]);

  useEffect(() => {
    if (!rec.ready) return;
    void reload();
  }, [rec.ready, rec.folderReady, reload]);

  useEffect(() => () => {
    if (playing?.url) URL.revokeObjectURL(playing.url);
  }, [playing?.url]);

  const dayOptions = useMemo(() => [...new Set(clips.map((c) => c.day))], [clips]);
  const cameraOptions = useMemo(() => [...new Set(clips.map((c) => c.cameraName))], [clips]);
  const filtered = clips.filter((c) => (!day || c.day === day) && (!camera || c.cameraName === camera));

  async function play(clip: LocalClip) {
    setBusy(clip.pathLabel);
    try {
      if (playing?.url) URL.revokeObjectURL(playing.url);
      const url = await rec.playClip(clip);
      setPlaying({ clip, url });
    } catch (err) {
      notify('error', 'Play failed', (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function save(clip: LocalClip) {
    setBusy(clip.pathLabel);
    try {
      await rec.saveClip(clip);
    } catch (err) {
      notify('error', 'Save failed', (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!rec.supported) {
    return (
      <>
        <PageHeader title="Local recordings" icon={<HardDrive className="h-5 w-5" />} description="Offline video saved on this PC." />
        <Card>
          <div className="p-6">
            <EmptyState
              icon={<Video className="h-6 w-6" />}
              title="Browser not supported"
              description="Choose Chrome or Edge on this computer to record live visuals into a local folder, play them back, and save copies."
            />
          </div>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Local recordings"
        icon={<HardDrive className="h-5 w-5" />}
        description="Play and save offline video from the folder on this PC. Retention deletes the oldest day when a new day is written."
        actions={
          <>
            <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} loading={loading} onClick={() => void reload()}>
              Refresh
            </Button>
            <Link href="/monitoring">
              <Button variant="secondary">Live monitoring</Button>
            </Link>
          </>
        }
      />

      <Card className="mb-4" title="Folder & retention" description="Recordings never leave this computer unless you save a copy somewhere else.">
        <div className="flex flex-wrap items-end gap-3 p-4">
          <div className="min-w-[220px] flex-1">
            <Field label="Folder on this PC">
              <p className="rounded-lg border border-ink-700 bg-ink-950 px-3 py-2 text-sm text-ink-200">
                {rec.folderReady ? rec.settings.folderName : 'No folder selected yet'}
              </p>
            </Field>
          </div>
          <div className="w-40">
            <Field label="Keep offline (days)">
              <Select
                value={retention}
                onChange={(e) => {
                  setRetention(e.target.value);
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
          <Button icon={<FolderOpen className="h-4 w-4" />} onClick={() => void rec.chooseFolder().then((ok) => ok && void reload())}>
            {rec.folderReady ? 'Change folder' : 'Choose folder'}
          </Button>
          {rec.folderReady && (
            <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => void rec.forgetFolder().then(() => setClips([]))}>
              Disconnect
            </Button>
          )}
        </div>
        <p className="border-t border-ink-700/70 px-4 py-3 text-xs text-ink-400">
          Example: keep 5 days. When the 6th day starts saving, day 1’s folder is deleted automatically. Files are stored as 5-minute segments under cameras/…/YYYY-MM-DD/.
        </p>
      </Card>

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-ink-700/70 p-4">
          <div className="w-44">
            <Field label="Day">
              <Select value={day} onChange={(e) => setDay(e.target.value)}>
                <option value="">All days</option>
                {dayOptions.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="min-w-[180px] flex-1">
            <Field label="Camera">
              <Select value={camera} onChange={(e) => setCamera(e.target.value)}>
                <option value="">All cameras</option>
                {cameraOptions.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </Select>
            </Field>
          </div>
        </div>
        {error && <div className="p-4"><ErrorBanner error={{ message: error }} onRetry={reload} /></div>}
        {loading && !clips.length ? (
          <LoadingBlock />
        ) : !rec.folderReady ? (
          <EmptyState icon={<FolderOpen className="h-6 w-6" />} title="Choose a folder" description="Pick where this PC should keep offline live recordings, then start recording from Live Monitoring." />
        ) : filtered.length === 0 ? (
          <EmptyState icon={<Video className="h-6 w-6" />} title="No recordings yet" description="Start recording from Live Monitoring. Segments appear here so you can play them or save a copy." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-ink-700/70">
                <tr>
                  <th className="table-head">Day</th>
                  <th className="table-head">Started</th>
                  <th className="table-head">Camera</th>
                  <th className="table-head">File</th>
                  <th className="table-head">Size</th>
                  <th className="table-head">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-800">
                {filtered.map((clip) => (
                  <tr key={clip.pathLabel} className="hover:bg-ink-800/40">
                    <td className="table-cell whitespace-nowrap">{clip.day}</td>
                    <td className="table-cell font-mono text-xs">{clip.fileName.replace(/\.webm$/i, '').replace(/-/g, ':')}</td>
                    <td className="table-cell">{clip.cameraName}</td>
                    <td className="table-cell text-xs text-ink-400">{clip.pathLabel}</td>
                    <td className="table-cell tabular-nums">{formatBytes(clip.bytes)}</td>
                    <td className="table-cell">
                      <div className="flex flex-wrap gap-1.5">
                        <Button size="sm" variant="secondary" icon={<Play className="h-3.5 w-3.5" />} loading={busy === clip.pathLabel} onClick={() => void play(clip)}>
                          Play
                        </Button>
                        <Button size="sm" variant="secondary" icon={<Download className="h-3.5 w-3.5" />} loading={busy === clip.pathLabel} onClick={() => void save(clip)}>
                          Save copy
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(playing)}
        onClose={() => {
          if (playing?.url) URL.revokeObjectURL(playing.url);
          setPlaying(null);
        }}
        title={playing ? `${playing.clip.cameraName} · ${playing.clip.day} ${playing.clip.fileName}` : 'Playback'}
        size="xl"
      >
        {playing && (
          <div className="space-y-3">
            <video src={playing.url} controls autoPlay className="max-h-[70vh] w-full rounded-lg bg-black" />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => playing && void save(playing.clip)}>
                Save copy
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

export default function RecordingsPage() {
  return (
    <RequirePermission permission="cameras:monitor">
      <RecordingsView />
    </RequirePermission>
  );
}
