'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useToast } from '@/components/ui/toast';
import { LocalRecordingEngine } from './engine';
import {
  ensurePermission,
  listClips,
  openClipFile,
  pickRecordingFolder,
  pruneOlderThan,
  readFolderSettings,
  saveClipCopy,
  writeFolderSettings,
} from './folder';
import { clearDirectory, loadDirectory, loadSettings, saveDirectory, saveSettings } from './idb';
import {
  clampRetention,
  LOCAL_RETENTION_DEFAULT,
  supportsLocalFolderRecording,
  type LocalClip,
  type LocalRecordingSettings,
  type PaintSource,
  type RecorderPhase,
  type RecordingTarget,
} from './types';

interface LocalRecordingState {
  supported: boolean;
  ready: boolean;
  settings: LocalRecordingSettings;
  folderReady: boolean;
  phase: RecorderPhase;
  target: RecordingTarget | null;
  startedAt: string | null;
  lastSegmentAt: string | null;
  chooseFolder: () => Promise<boolean>;
  setRetentionDays: (days: number) => Promise<void>;
  reconnectFolder: () => Promise<boolean>;
  forgetFolder: () => Promise<void>;
  startRecording: (target: RecordingTarget) => Promise<void>;
  stopRecording: () => Promise<void>;
  setPaintSource: (source: PaintSource | null) => void;
  refreshClips: () => Promise<LocalClip[]>;
  playClip: (clip: LocalClip) => Promise<string>;
  saveClip: (clip: LocalClip) => Promise<void>;
}

const LocalRecordingContext = createContext<LocalRecordingState | null>(null);

export function LocalRecordingProvider({ children }: { children: ReactNode }) {
  const notify = useToast();
  const engineRef = useRef(new LocalRecordingEngine());
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<LocalRecordingSettings>({
    retentionDays: LOCAL_RETENTION_DEFAULT,
    folderName: '',
    updatedAt: new Date().toISOString(),
  });
  const [root, setRoot] = useState<FileSystemDirectoryHandle | null>(null);
  const [phase, setPhase] = useState<RecorderPhase>('idle');
  const [target, setTarget] = useState<RecordingTarget | null>(null);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [lastSegmentAt, setLastSegmentAt] = useState<string | null>(null);
  const supported = supportsLocalFolderRecording();

  useEffect(() => {
    const engine = engineRef.current;
    engine.setHandlers({
      onError: (message) => notify('error', 'Local recording', message),
      onSegment: ({ pruned }) => {
        setLastSegmentAt(new Date().toISOString());
        if (pruned > 0) {
          notify('info', 'Retention applied', `Removed ${pruned} day folder(s) older than ${settings.retentionDays} days.`);
        }
      },
    });
  }, [notify, settings.retentionDays]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [phase]);

  useEffect(() => () => {
    void engineRef.current.stop();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!supported) {
        setReady(true);
        return;
      }
      const savedSettings = await loadSettings();
      const handle = await loadDirectory();
      if (cancelled) return;
      setSettings(savedSettings);
      if (handle && (await ensurePermission(handle, 'readwrite'))) {
        const folderSettings = await readFolderSettings(handle);
        const retentionDays = clampRetention(folderSettings?.retentionDays ?? savedSettings.retentionDays);
        const next = {
          retentionDays,
          folderName: handle.name,
          updatedAt: new Date().toISOString(),
        };
        setRoot(handle);
        setSettings(next);
        engineRef.current.configure(handle, retentionDays);
        await saveSettings(next);
      }
      setReady(true);
    })().catch(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [supported]);

  const chooseFolder = useCallback(async () => {
    try {
      const handle = await pickRecordingFolder();
      if (!(await ensurePermission(handle, 'readwrite'))) {
        notify('error', 'Folder permission denied', 'Allow write access so recordings can be saved on this PC.');
        return false;
      }
      const retentionDays = clampRetention(settings.retentionDays || LOCAL_RETENTION_DEFAULT);
      const next = { retentionDays, folderName: handle.name, updatedAt: new Date().toISOString() };
      await writeFolderSettings(handle, next);
      await saveDirectory(handle);
      await saveSettings(next);
      await pruneOlderThan(handle, retentionDays);
      setRoot(handle);
      setSettings(next);
      engineRef.current.configure(handle, retentionDays);
      notify('success', 'Folder ready', `Recordings will be saved in “${handle.name}” and kept for ${retentionDays} days.`);
      return true;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return false;
      notify('error', 'Could not open folder', (err as Error).message);
      return false;
    }
  }, [notify, settings.retentionDays]);

  const reconnectFolder = useCallback(async () => {
    const handle = root ?? (await loadDirectory());
    if (!handle) return chooseFolder();
    if (!(await ensurePermission(handle, 'readwrite'))) {
      notify('warning', 'Permission needed', 'Click Choose folder again and allow access to continue recording.');
      return false;
    }
    setRoot(handle);
    engineRef.current.configure(handle, settings.retentionDays);
    return true;
  }, [chooseFolder, notify, root, settings.retentionDays]);

  const setRetentionDays = useCallback(async (days: number) => {
    const retentionDays = clampRetention(days);
    const next = { ...settings, retentionDays, updatedAt: new Date().toISOString() };
    setSettings(next);
    await saveSettings(next);
    if (root && (await ensurePermission(root, 'readwrite'))) {
      await writeFolderSettings(root, next);
      const pruned = await pruneOlderThan(root, retentionDays);
      engineRef.current.configure(root, retentionDays);
      if (pruned > 0) notify('info', 'Retention updated', `Removed ${pruned} older day folder(s).`);
      else notify('success', 'Retention updated', `Offline recordings will be kept for ${retentionDays} days.`);
    } else {
      notify('success', 'Retention saved', `Will keep ${retentionDays} days once a folder is chosen.`);
    }
  }, [notify, root, settings]);

  const forgetFolder = useCallback(async () => {
    if (engineRef.current.isRecording()) await engineRef.current.stop();
    await clearDirectory();
    setRoot(null);
    setTarget(null);
    setPhase('idle');
    setStartedAt(null);
    setSettings((prev) => ({ ...prev, folderName: '', updatedAt: new Date().toISOString() }));
    notify('info', 'Folder disconnected', 'Choose a folder again before recording to this PC.');
  }, [notify]);

  const setPaintSource = useCallback((source: PaintSource | null) => {
    engineRef.current.setSource(source);
  }, []);

  const startRecording = useCallback(async (nextTarget: RecordingTarget) => {
    if (!supported) {
      notify('error', 'Not supported', 'Use Chrome or Edge on this PC to record into a local folder.');
      return;
    }
    let handle = root;
    if (!handle || !(await ensurePermission(handle, 'readwrite'))) {
      const picked = await chooseFolder();
      if (!picked) return;
      handle = (await loadDirectory()) ?? null;
      if (!handle) return;
      setRoot(handle);
      engineRef.current.configure(handle, settings.retentionDays);
    } else {
      engineRef.current.configure(handle, settings.retentionDays);
    }
    setPhase('arming');
    try {
      await engineRef.current.start(nextTarget);
      setTarget(nextTarget);
      setStartedAt(engineRef.current.startedAtIso());
      setPhase('recording');
      notify('success', 'Recording to this PC', `${nextTarget.cameraName} · kept for ${settings.retentionDays} days`);
    } catch (err) {
      setPhase('idle');
      notify('error', 'Could not start recording', (err as Error).message);
    }
  }, [chooseFolder, notify, root, settings.retentionDays, supported]);

  const stopRecording = useCallback(async () => {
    setPhase('stopping');
    try {
      await engineRef.current.stop();
      notify('success', 'Recording stopped', 'The last segment was saved to the local folder.');
    } catch (err) {
      notify('error', 'Stop failed', (err as Error).message);
    } finally {
      setPhase('idle');
      setTarget(null);
      setStartedAt(null);
    }
  }, [notify]);

  const refreshClips = useCallback(async () => {
    const handle = root ?? (await loadDirectory());
    if (!handle) return [];
    if (!(await ensurePermission(handle, 'read'))) throw new Error('Allow folder access to list recordings');
    setRoot(handle);
    return listClips(handle);
  }, [root]);

  const playClip = useCallback(async (clip: LocalClip) => {
    const handle = root ?? (await loadDirectory());
    if (!handle) throw new Error('Choose the recordings folder first');
    if (!(await ensurePermission(handle, 'read'))) throw new Error('Allow folder access to play recordings');
    const file = await openClipFile(handle, clip);
    return URL.createObjectURL(file);
  }, [root]);

  const saveClip = useCallback(async (clip: LocalClip) => {
    const handle = root ?? (await loadDirectory());
    if (!handle) throw new Error('Choose the recordings folder first');
    if (!(await ensurePermission(handle, 'read'))) throw new Error('Allow folder access to save a copy');
    const file = await openClipFile(handle, clip);
    await saveClipCopy(file, `${clip.cameraName}-${clip.day}-${clip.fileName}`.replace(/\s+/g, '_'));
    notify('success', 'Saved', 'A copy was written on this PC.');
  }, [notify, root]);

  const value = useMemo<LocalRecordingState>(() => ({
    supported,
    ready,
    settings,
    folderReady: Boolean(root),
    phase,
    target,
    startedAt,
    lastSegmentAt,
    chooseFolder,
    setRetentionDays,
    reconnectFolder,
    forgetFolder,
    startRecording,
    stopRecording,
    setPaintSource,
    refreshClips,
    playClip,
    saveClip,
  }), [
    supported, ready, settings, root, phase, target, startedAt, lastSegmentAt,
    chooseFolder, setRetentionDays, reconnectFolder, forgetFolder, startRecording, stopRecording,
    setPaintSource, refreshClips, playClip, saveClip,
  ]);

  return <LocalRecordingContext.Provider value={value}>{children}</LocalRecordingContext.Provider>;
}

export function useLocalRecording() {
  const ctx = useContext(LocalRecordingContext);
  if (!ctx) throw new Error('useLocalRecording must be used inside LocalRecordingProvider');
  return ctx;
}
