import { clampRetention, dayKey, safeName, SETTINGS_FILE, type LocalClip, type LocalRecordingSettings } from './types';

export async function ensurePermission(handle: FileSystemDirectoryHandle, mode: 'read' | 'readwrite' = 'readwrite'): Promise<boolean> {
  const opts = { mode };
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  return (await handle.requestPermission(opts)) === 'granted';
}

/** Non-interactive check — after a power cut, requestPermission often needs a user gesture. */
export async function hasPermission(handle: FileSystemDirectoryHandle, mode: 'read' | 'readwrite' = 'readwrite'): Promise<boolean> {
  return (await handle.queryPermission({ mode })) === 'granted';
}

export async function pickRecordingFolder(): Promise<FileSystemDirectoryHandle> {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot choose a local folder. Use Chrome or Edge on this PC.');
  return window.showDirectoryPicker({ id: 'vita-eye-recordings', mode: 'readwrite', startIn: 'videos' });
}

async function writeJson(dir: FileSystemDirectoryHandle, name: string, value: unknown) {
  const file = await dir.getFileHandle(name, { create: true });
  const writable = await file.createWritable();
  await writable.write(JSON.stringify(value, null, 2));
  await writable.close();
}

async function readJson<T>(dir: FileSystemDirectoryHandle, name: string): Promise<T | null> {
  try {
    const file = await dir.getFileHandle(name);
    const text = await (await file.getFile()).text();
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function writeFolderSettings(root: FileSystemDirectoryHandle, settings: LocalRecordingSettings) {
  await writeJson(root, SETTINGS_FILE, { version: 1, ...settings });
}

export async function readFolderSettings(root: FileSystemDirectoryHandle): Promise<Partial<LocalRecordingSettings> | null> {
  return readJson(root, SETTINGS_FILE);
}

function cameraDirName(cameraId: string, cameraName: string) {
  return `${safeName(cameraName)}_${cameraId.slice(0, 8)}`;
}

export async function cameraDayDir(root: FileSystemDirectoryHandle, cameraId: string, cameraName: string, day = dayKey()) {
  const cameras = await root.getDirectoryHandle('cameras', { create: true });
  const camera = await cameras.getDirectoryHandle(cameraDirName(cameraId, cameraName), { create: true });
  return camera.getDirectoryHandle(day, { create: true });
}

export async function writeSegment(
  root: FileSystemDirectoryHandle,
  cameraId: string,
  cameraName: string,
  fileName: string,
  blob: Blob,
  day = dayKey(),
) {
  const dir = await cameraDayDir(root, cameraId, cameraName, day);
  const file = await dir.getFileHandle(fileName, { create: true });
  const writable = await file.createWritable();
  await writable.write(blob);
  await writable.close();
  return { day, fileName, bytes: blob.size, pathLabel: `cameras/${cameraDirName(cameraId, cameraName)}/${day}/${fileName}` };
}

/** Keep only the newest `retentionDays` calendar days (including today). Older day folders are removed. */
export async function pruneOlderThan(root: FileSystemDirectoryHandle, retentionDays: number): Promise<number> {
  const keep = clampRetention(retentionDays);
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - (keep - 1));
  const cutoffKey = dayKey(cutoff);

  let removed = 0;
  let cameras: FileSystemDirectoryHandle;
  try {
    cameras = await root.getDirectoryHandle('cameras');
  } catch {
    return 0;
  }

  for await (const [, cameraHandle] of cameras.entries()) {
    if (cameraHandle.kind !== 'directory') continue;
    const cameraDir = cameraHandle as FileSystemDirectoryHandle;
    const stale: string[] = [];
    for await (const [name, entry] of cameraDir.entries()) {
      if (entry.kind !== 'directory') continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(name)) continue;
      if (name < cutoffKey) stale.push(name);
    }
    for (const day of stale) {
      await cameraDir.removeEntry(day, { recursive: true });
      removed += 1;
    }
  }
  return removed;
}

export async function listClips(root: FileSystemDirectoryHandle): Promise<LocalClip[]> {
  const clips: LocalClip[] = [];
  let cameras: FileSystemDirectoryHandle;
  try {
    cameras = await root.getDirectoryHandle('cameras');
  } catch {
    return clips;
  }

  for await (const [cameraFolder, cameraHandle] of cameras.entries()) {
    if (cameraHandle.kind !== 'directory') continue;
    const cameraDir = cameraHandle as FileSystemDirectoryHandle;
    const cameraId = cameraFolder.includes('_') ? cameraFolder.slice(cameraFolder.lastIndexOf('_') + 1) : cameraFolder;
    const cameraName = cameraFolder.includes('_') ? cameraFolder.slice(0, cameraFolder.lastIndexOf('_')).replace(/_/g, ' ') : cameraFolder;

    for await (const [day, dayHandle] of cameraDir.entries()) {
      if (dayHandle.kind !== 'directory' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      const dayDir = dayHandle as FileSystemDirectoryHandle;
      for await (const [fileName, fileHandle] of dayDir.entries()) {
        if (fileHandle.kind !== 'file' || !/\.(webm|mp4)$/i.test(fileName)) continue;
        const file = await (fileHandle as FileSystemFileHandle).getFile();
        const stamp = fileName.replace(/\.(webm|mp4)$/i, '').replace(/-/g, ':');
        clips.push({
          cameraId,
          cameraName,
          day,
          fileName,
          pathLabel: `cameras/${cameraFolder}/${day}/${fileName}`,
          startedAt: `${day}T${stamp.length === 8 ? stamp : '00:00:00'}`,
          bytes: file.size,
        });
      }
    }
  }

  return clips.sort((a, b) => (a.day === b.day ? b.fileName.localeCompare(a.fileName) : b.day.localeCompare(a.day)));
}

export async function openClipFile(root: FileSystemDirectoryHandle, clip: LocalClip): Promise<File> {
  const cameras = await root.getDirectoryHandle('cameras');
  let cameraDir: FileSystemDirectoryHandle | null = null;
  for await (const [name, handle] of cameras.entries()) {
    if (handle.kind === 'directory' && (name.endsWith(`_${clip.cameraId}`) || name.includes(clip.cameraId))) {
      cameraDir = handle as FileSystemDirectoryHandle;
      break;
    }
  }
  if (!cameraDir) {
    // Fall back to scanning by day/file when the folder was renamed.
    for await (const [, handle] of cameras.entries()) {
      if (handle.kind !== 'directory') continue;
      try {
        const day = await (handle as FileSystemDirectoryHandle).getDirectoryHandle(clip.day);
        const fileHandle = await day.getFileHandle(clip.fileName);
        return fileHandle.getFile();
      } catch {
        // try next camera folder
      }
    }
    throw new Error('That recording file was not found in the selected folder');
  }
  const day = await cameraDir.getDirectoryHandle(clip.day);
  const fileHandle = await day.getFileHandle(clip.fileName);
  return fileHandle.getFile();
}

export async function saveClipCopy(file: File, suggestedName: string) {
  if (window.showSaveFilePicker) {
    const handle = await window.showSaveFilePicker({
      suggestedName,
      types: [{ description: 'Video', accept: { 'video/webm': ['.webm'], 'video/mp4': ['.mp4'] } }],
    });
    const writable = await handle.createWritable();
    await writable.write(file);
    await writable.close();
    return;
  }
  const href = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = href;
  a.download = suggestedName;
  a.click();
  URL.revokeObjectURL(href);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
