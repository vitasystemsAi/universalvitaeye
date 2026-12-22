'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useToast } from '@/components/ui/toast';
import { useMonitor } from '@/lib/monitor';
import { LocalRecordingEngine } from './engine';
import {
  ensurePermission,
  hasPermission,
  listClips,
  openClipFile,
  pickRecordingFolder,
  pruneOlderThan,
  readFolderSettings,
  saveClipCopy,
  writeFolderSettings,
} from './folder';
import {
  clearDesiredRecording,
  clearDirectory,
  loadDesiredRecording,
  loadDirectory,
  loadSettings,
  saveDesiredRecording,
  saveDirectory,
  saveSettings,
} from './idb';
import {
  clampRetention,
  LOCAL_RETENTION_DEFAULT,
  normalizeRecordingMode,
  supportsLocalFolderRecording,
  type DesiredRecording,
  type LocalClip,
  type LocalRecordingSettings,
  type PaintSource,
  type RecorderPhase,
  type RecordingMode,
  type RecordingTarget,
} from './types';

interface LocalRecordingState {
  supported: boolean;
  ready: boolean;
  settings: LocalRecordingSettings;
  folderReady: boolean;
  phase: RecorderPhase;
  /** True while motion mode is actively writing a clip (false while armed and waiting). */
  capturing: boolean;
  target: RecordingTarget | null;
  startedAt: string | null;
  lastSegmentAt: string | null;
  /** Recording was active before a crash/power cut and is waiting on folder permission or the live picture. */
  resumePending: DesiredRecording | null;
  chooseFolder: () => Promise<boolean>;
  setRetentionDays: (days: number) => Promise<void>;
  setRecordingMode: (mode: RecordingMode) => Promise<void>;
  reconnectFolder: () => Promise<boolean>;
  forgetFolder: () => Promise<void>;
  startRecording: (target: RecordingTarget) => Promise<void>;
  stopRecording: () => Promise<void>;
  /** One-click recovery after power loss when the browser needs folder permission again. */
  resumeRecording: () => Promise<boolean>;
  setPaintSource: (source: PaintSource | null) => void;
  refreshClips: () => Promise<LocalClip[]>;
  playClip: (clip: LocalClip) => Promise<string>;
  saveClip: (clip: LocalClip) => Promise<void>;
}

const LocalRecordingContext = createContext<LocalRecordingState | null>(null);

export function LocalRecordingProvider({ children }: { children: ReactNode }) {
  const notify = useToast();
  const monitor = useMonitor();
  const engineRef = useRef(new LocalRecordingEngine());
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<LocalRecordingSettings>({
    retentionDays: LOCAL_RETENTION_DEFAULT,
    recordingMode: 'continuous',
    folderName: '',
    updatedAt: new Date().toISOString(),
  });
  const [root, setRoot] = useState<FileSystemDirectoryHandle | null>(null);
  const [phase, setPhase] = useState<RecorderPhase>('idle');
  const [capturing, setCapturing] = useState(false);
  const [target, setTarget] = useState<RecordingTarget | null>(null);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [lastSegmentAt, setLastSegmentAt] = useState<string | null>(null);
  const [resumePending, setResumePending] = useState<DesiredRecording | null>(null);
  const supported = supportsLocalFolderRecording();
  const resumingRef = useRef(false);
  const phaseRef = useRef(phase);
  const rootRef = useRef(root);
  const settingsRef = useRef(settings);
  phaseRef.current = phase;
  rootRef.current = root;
  settingsRef.current = settings;

  useEffect(() => {
    const engine = engineRef.current;
    engine.setHandlers({
      onError: (message) => notify('error', 'Local recording', message),
      onSegment: ({ pruned }) => {
        setLastSegmentAt(new Date().toISOString());
        setCapturing(engine.isCapturing());
        if (pruned > 0) {
          notify('info', 'Retention applied', `Removed ${pruned} day folder(s) older than ${settings.retentionDays} days.`);
        }
      },
      onMotionState: (active) => setCapturing(active),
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

  // Keep the recorder fed from the live monitoring stream wherever the operator is in the app.
  useEffect(() => {
    if (phase !== 'recording' || !target) {
      engineRef.current.setSource(null);
      return;
    }
    const local = monitor.session?.cameraId === target.cameraId;
    engineRef.current.setSource({
      stream: local ? monitor.stream : null,
      getCanvas: null,
      faces: local ? monitor.faces : [],
      mirror: local ? !monitor.session?.usb : false,
    });
  }, [monitor.faces, monitor.session?.cameraId, monitor.session?.usb, monitor.stream, phase, target]);

  const beginRecording = useCallback(async (
    nextTarget: RecordingTarget,
    opts?: { silent?: boolean; restoreStartedAt?: string; root?: FileSystemDirectoryHandle | null },
  ) => {
    const handle = opts?.root ?? rootRef.current;
    if (!handle || !(await ensurePermission(handle, 'readwrite'))) {
      return false;
    }
    rootRef.current = handle;
    setRoot(handle);
    const mode = normalizeRecordingMode(settingsRef.current.recordingMode);
    engineRef.current.configure(handle, settingsRef.current.retentionDays, mode);
    setPhase('arming');
    try {
      await engineRef.current.start(nextTarget, mode);
      const now = new Date().toISOString();
      const desired: DesiredRecording = {
        cameraId: nextTarget.cameraId,
        cameraName: nextTarget.cameraName,
        startedAt: opts?.restoreStartedAt ?? now,
        updatedAt: now,
        recordingMode: mode,
      };
      await saveDesiredRecording(desired);
      setTarget(nextTarget);
      setStartedAt(desired.startedAt);
      setResumePending(null);
      setCapturing(mode === 'continuous' || engineRef.current.isCapturing());
      setPhase('recording');
      if (!opts?.silent) {
        const modeLabel = mode === 'motion' ? 'motion clips' : '24/7';
        notify('success', 'Recording to this PC', `${nextTarget.cameraName} · ${modeLabel} · kept for ${settingsRef.current.retentionDays} days`);
      } else {
        notify('success', 'Recording resumed', `${nextTarget.cameraName} · continued after power restoration`);
      }
      return true;
    } catch (err) {
      setPhase('idle');
      if (!opts?.silent) notify('error', 'Could not start recording', (err as Error).message);
      else notify('warning', 'Recording resume delayed', (err as Error).message);
      return false;
    }
  }, [notify]);

  const tryResume = useCallback(async (reason: 'boot' | 'online' | 'gesture' | 'manual') => {
    if (!supported || resumingRef.current) return false;
    if (phaseRef.current === 'recording' || phaseRef.current === 'arming' || phaseRef.current === 'stopping') return false;

    const desired = resumePending ?? (await loadDesiredRecording());
    if (!desired) {
      setResumePending(null);
      return false;
    }
    setResumePending(desired);

    let handle = rootRef.current ?? (await loadDirectory());
    if (!handle) {
      if (reason === 'manual') notify('warning', 'Choose the recordings folder', 'Pick the same folder used before the power cut, then recording continues.');
      return false;
    }

    // After a cold boot Chrome often needs a user gesture before re-granting folder write access.
    if (reason === 'boot' || reason === 'online') {
      if (!(await hasPermission(handle, 'readwrite'))) {
        setRoot(handle);
        return false;
      }
    } else if (!(await ensurePermission(handle, 'readwrite'))) {
      if (reason === 'manual' || reason === 'gesture') {
        notify('warning', 'Folder permission needed', 'Allow write access so recording can continue on this PC.');
      }
      setRoot(handle);
      return false;
    }

    rootRef.current = handle;
    setRoot(handle);
    const mode = normalizeRecordingMode(desired.recordingMode ?? settingsRef.current.recordingMode);
    if (settingsRef.current.recordingMode !== mode) {
      const next = { ...settingsRef.current, recordingMode: mode, updatedAt: new Date().toISOString() };
      settingsRef.current = next;
      setSettings(next);
      void saveSettings(next);
    }
    engineRef.current.configure(handle, settingsRef.current.retentionDays, mode);
    resumingRef.current = true;
    try {
      return await beginRecording(
        { cameraId: desired.cameraId, cameraName: desired.cameraName },
        { silent: true, restoreStartedAt: desired.startedAt, root: handle },
      );
    } finally {
      resumingRef.current = false;
    }
  }, [beginRecording, notify, resumePending, supported]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!supported) {
        setReady(true);
        return;
      }
      const savedSettings = await loadSettings();
      const handle = await loadDirectory();
      const desired = await loadDesiredRecording();
      if (cancelled) return;
      setSettings(savedSettings);
      if (desired) setResumePending(desired);
      if (handle && (await hasPermission(handle, 'readwrite'))) {
        const folderSettings = await readFolderSettings(handle);
        const retentionDays = clampRetention(folderSettings?.retentionDays ?? savedSettings.retentionDays);
        const recordingMode = normalizeRecordingMode(folderSettings?.recordingMode ?? savedSettings.recordingMode);
        const next = {
          retentionDays,
          recordingMode,
          folderName: handle.name,
          updatedAt: new Date().toISOString(),
        };
        setRoot(handle);
        setSettings(next);
        engineRef.current.configure(handle, retentionDays, recordingMode);
        await saveSettings(next);
      } else if (handle) {
        setRoot(handle);
      }
      setReady(true);
    })().catch(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [supported]);

  // Auto-resume after power cut / browser restore once IndexedDB + folder permission are ready.
  useEffect(() => {
    if (!ready || !supported || !resumePending) return;
    void tryResume('boot');
  }, [ready, resumePending, supported, tryResume]);

  // Power returns / tab becomes visible again — keep trying until recording is back.
  useEffect(() => {
    if (!ready || !supported) return;
    const onOnline = () => void tryResume('online');
    const onVisible = () => {
      if (document.visibilityState === 'visible') void tryResume('online');
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void tryResume('online');
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [ready, supported, tryResume]);

  // First user gesture after a cold boot can re-grant File System Access permission.
  useEffect(() => {
    if (!ready || !supported || !resumePending || phase !== 'idle') return;
    const onGesture = () => {
      void tryResume('gesture');
    };
    window.addEventListener('pointerdown', onGesture, { once: true, capture: true });
    window.addEventListener('keydown', onGesture, { once: true, capture: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture, true);
      window.removeEventListener('keydown', onGesture, true);
    };
  }, [phase, ready, resumePending, supported, tryResume]);

  const chooseFolder = useCallback(async () => {
    try {
      const handle = await pickRecordingFolder();
      if (!(await ensurePermission(handle, 'readwrite'))) {
        notify('error', 'Folder permission denied', 'Allow write access so recordings can be saved on this PC.');
        return false;
      }
      const retentionDays = clampRetention(settings.retentionDays || LOCAL_RETENTION_DEFAULT);
      const recordingMode = normalizeRecordingMode(settings.recordingMode);
      const next = { retentionDays, recordingMode, folderName: handle.name, updatedAt: new Date().toISOString() };
      await writeFolderSettings(handle, next);
      await saveDirectory(handle);
      await saveSettings(next);
      await pruneOlderThan(handle, retentionDays);
      rootRef.current = handle;
      setRoot(handle);
      setSettings(next);
      engineRef.current.configure(handle, retentionDays, recordingMode);
      notify('success', 'Folder ready', `Recordings will be saved in “${handle.name}” and kept for ${retentionDays} days.`);
      if (resumePending) void tryResume('manual');
      return true;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return false;
      notify('error', 'Could not open folder', (err as Error).message);
      return false;
    }
  }, [notify, resumePending, settings.recordingMode, settings.retentionDays, tryResume]);

  const reconnectFolder = useCallback(async () => {
    const handle = root ?? (await loadDirectory());
    if (!handle) return chooseFolder();
    if (!(await ensurePermission(handle, 'readwrite'))) {
      notify('warning', 'Permission needed', 'Click Choose folder again and allow access to continue recording.');
      return false;
    }
    setRoot(handle);
    engineRef.current.configure(handle, settings.retentionDays, settings.recordingMode);
    if (resumePending) void tryResume('manual');
    return true;
  }, [chooseFolder, notify, resumePending, root, settings.recordingMode, settings.retentionDays, tryResume]);

  const setRetentionDays = useCallback(async (days: number) => {
    const retentionDays = clampRetention(days);
    const next = { ...settings, retentionDays, updatedAt: new Date().toISOString() };
    setSettings(next);
    await saveSettings(next);
    if (root && (await ensurePermission(root, 'readwrite'))) {
      await writeFolderSettings(root, next);
      const pruned = await pruneOlderThan(root, retentionDays);
      engineRef.current.configure(root, retentionDays, next.recordingMode);
      if (pruned > 0) notify('info', 'Retention updated', `Removed ${pruned} older day folder(s).`);
      else notify('success', 'Retention updated', `Offline recordings will be kept for ${retentionDays} days.`);
    } else {
      notify('success', 'Retention saved', `Will keep ${retentionDays} days once a folder is chosen.`);
    }
  }, [notify, root, settings]);

  const setRecordingMode = useCallback(async (mode: RecordingMode) => {
    const recordingMode = normalizeRecordingMode(mode);
    const next = { ...settings, recordingMode, updatedAt: new Date().toISOString() };
    setSettings(next);
    settingsRef.current = next;
    engineRef.current.setMode(recordingMode);
    await saveSettings(next);
    if (root && (await ensurePermission(root, 'readwrite'))) {
      await writeFolderSettings(root, next);
    }
    notify(
      'success',
      'Recording mode updated',
      recordingMode === 'motion'
        ? 'Only motion / person activity will be saved as clips on this PC.'
        : 'Continuous 24/7 recording will save everything to this PC.',
    );
  }, [notify, root, settings]);

  const forgetFolder = useCallback(async () => {
    if (engineRef.current.isRecording()) await engineRef.current.stop();
    await clearDirectory();
    await clearDesiredRecording();
    setRoot(null);
    setTarget(null);
    setPhase('idle');
    setCapturing(false);
    setStartedAt(null);
    setResumePending(null);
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
    let handle = rootRef.current ?? root;
    if (!handle || !(await ensurePermission(handle, 'readwrite'))) {
      const picked = await chooseFolder();
      if (!picked) return;
      handle = rootRef.current ?? (await loadDirectory()) ?? null;
      if (!handle) return;
    }
    await beginRecording(nextTarget, { root: handle });
  }, [beginRecording, chooseFolder, notify, root, supported]);

  const stopRecording = useCallback(async () => {
    setPhase('stopping');
    try {
      await engineRef.current.stop();
      await clearDesiredRecording();
      setResumePending(null);
      notify('success', 'Recording stopped', 'The last segment was saved to the local folder.');
    } catch (err) {
      notify('error', 'Stop failed', (err as Error).message);
    } finally {
      setPhase('idle');
      setCapturing(false);
      setTarget(null);
      setStartedAt(null);
    }
  }, [notify]);

  const resumeRecording = useCallback(async () => {
    if (!resumePending) return false;
    if (!(root ?? (await loadDirectory()))) {
      return chooseFolder();
    }
    return tryResume('manual');
  }, [chooseFolder, resumePending, root, tryResume]);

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
    capturing,
    target,
    startedAt,
    lastSegmentAt,
    resumePending,
    chooseFolder,
    setRetentionDays,
    setRecordingMode,
    reconnectFolder,
    forgetFolder,
    startRecording,
    stopRecording,
    resumeRecording,
    setPaintSource,
    refreshClips,
    playClip,
    saveClip,
  }), [
    supported, ready, settings, root, phase, capturing, target, startedAt, lastSegmentAt, resumePending,
    chooseFolder, setRetentionDays, setRecordingMode, reconnectFolder, forgetFolder, startRecording, stopRecording,
    resumeRecording, setPaintSource, refreshClips, playClip, saveClip,
  ]);

  return <LocalRecordingContext.Provider value={value}>{children}</LocalRecordingContext.Provider>;
}

export function useLocalRecording() {
  const ctx = useContext(LocalRecordingContext);
  if (!ctx) throw new Error('useLocalRecording must be used inside LocalRecordingProvider');
  return ctx;
}
