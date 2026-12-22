import type { DesiredRecording, LocalRecordingSettings } from './types';
import { LOCAL_RETENTION_DEFAULT, normalizeRecordingMode } from './types';

const DB_NAME = 'vita-eye-local-recordings';
const DB_VERSION = 1;
const STORE = 'meta';

type MetaKey = 'settings' | 'directory' | 'desiredRecording';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open local recording storage'));
  });
}

async function getMeta<T>(key: MetaKey): Promise<T | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error ?? new Error('Could not read local recording settings'));
  });
}

async function setMeta(key: MetaKey, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not save local recording settings'));
  });
}

export async function loadSettings(): Promise<LocalRecordingSettings> {
  const saved = await getMeta<LocalRecordingSettings>('settings');
  if (saved?.retentionDays != null) {
    return {
      retentionDays: saved.retentionDays,
      recordingMode: normalizeRecordingMode(saved.recordingMode),
      folderName: saved.folderName ?? '',
      updatedAt: saved.updatedAt ?? new Date().toISOString(),
    };
  }
  return {
    retentionDays: LOCAL_RETENTION_DEFAULT,
    recordingMode: 'continuous',
    folderName: '',
    updatedAt: new Date().toISOString(),
  };
}

export async function saveSettings(settings: LocalRecordingSettings): Promise<void> {
  await setMeta('settings', settings);
}

export async function loadDirectory(): Promise<FileSystemDirectoryHandle | null> {
  return getMeta<FileSystemDirectoryHandle>('directory');
}

export async function saveDirectory(handle: FileSystemDirectoryHandle): Promise<void> {
  await setMeta('directory', handle);
}

export async function clearDirectory(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete('directory');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not clear the saved folder'));
  });
}

export async function loadDesiredRecording(): Promise<DesiredRecording | null> {
  const saved = await getMeta<DesiredRecording>('desiredRecording');
  if (!saved?.cameraId || !saved.cameraName) return null;
  return {
    ...saved,
    recordingMode: normalizeRecordingMode(saved.recordingMode),
  };
}

export async function saveDesiredRecording(desired: DesiredRecording): Promise<void> {
  await setMeta('desiredRecording', desired);
}

export async function clearDesiredRecording(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete('desiredRecording');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not clear the saved recording intent'));
  });
}
