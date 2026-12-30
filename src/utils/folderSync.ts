export type FolderSyncMode = 'native_exe' | 'native_apk' | 'browser_folder' | 'indexeddb_only';

export interface NativeFolderBridge {
  platform: 'electron' | 'capacitor';
  folderLabel: string;
  writeDataFile: (filename: string, content: string) => Promise<{ok: boolean; path?: string; error?: string}>;
  readDataFile: (filename: string) => Promise<{ok: boolean; content?: string | null; error?: string}>;
}

declare global {
  interface Window {
    ipkNativeBridge?: NativeFolderBridge;
    showDirectoryPicker?: (options?: {
      id?: string;
      mode?: 'read' | 'readwrite';
      startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
    }) => Promise<FileSystemDirectoryHandle>;
  }
}

export const LIVE_DATA_FILENAME = 'IPKbizpro_LiveData.json';
const HANDLE_DB_NAME = 'ipkbizpro_folder_handle_v1';
const HANDLE_STORE = 'handles';
const HANDLE_KEY = 'primary_folder';

export function getFolderSyncMode(): FolderSyncMode {
  if (typeof window === 'undefined') return 'indexeddb_only';
  if (window.ipkNativeBridge?.platform === 'electron') return 'native_exe';
  if (window.ipkNativeBridge?.platform === 'capacitor') return 'native_apk';
  if (typeof window.showDirectoryPicker === 'function') return 'browser_folder';
  return 'indexeddb_only';
}

export function getNativeFolderLabel(): string | null {
  if (typeof window === 'undefined') return null;
  return window.ipkNativeBridge?.folderLabel || null;
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(HANDLE_STORE)) {
        req.result.createObjectStore(HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveStoredDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).put(handle, HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // non-fatal
  }
}

export async function getStoredDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openHandleDb();
    return new Promise((resolve) => {
      const tx = db.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearStoredDirectoryHandle(): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

async function ensureWritePermission(handle: FileSystemDirectoryHandle, interactive: boolean): Promise<boolean> {
  const permHandle = handle as FileSystemDirectoryHandle & {
    queryPermission?: (opts: {mode: 'readwrite'}) => Promise<PermissionState>;
    requestPermission?: (opts: {mode: 'readwrite'}) => Promise<PermissionState>;
  };
  if (typeof permHandle.queryPermission === 'function') {
    const state = await permHandle.queryPermission({mode: 'readwrite'});
    if (state === 'granted') return true;
  }
  if (interactive && typeof permHandle.requestPermission === 'function') {
    const state = await permHandle.requestPermission({mode: 'readwrite'});
    return state === 'granted';
  }
  return false;
}

export async function pickBrowserFolder(): Promise<{handle: FileSystemDirectoryHandle; name: string}> {
  if (typeof window === 'undefined' || typeof window.showDirectoryPicker !== 'function') {
    throw new Error('Folder picker is supported in Chrome/Edge on PC, and automatically inside the .exe / .apk apps.');
  }
  const handle = await window.showDirectoryPicker({
    id: 'ipkbizpro-data',
    mode: 'readwrite',
    startIn: 'documents',
  });
  await saveStoredDirectoryHandle(handle);
  return {handle, name: handle.name};
}

export async function writeLiveDataToFolder(
  jsonText: string,
  handle: FileSystemDirectoryHandle | null,
  interactive = false,
): Promise<{ok: boolean; label: string; error?: string}> {
  const mode = getFolderSyncMode();

  if ((mode === 'native_exe' || mode === 'native_apk') && window.ipkNativeBridge) {
    const res = await window.ipkNativeBridge.writeDataFile(LIVE_DATA_FILENAME, jsonText);
    return {
      ok: res.ok,
      label: res.path || window.ipkNativeBridge.folderLabel,
      error: res.error,
    };
  }

  if (handle) {
    try {
      const allowed = await ensureWritePermission(handle, interactive);
      if (!allowed) {
        return {ok: false, label: handle.name, error: 'Folder write permission needed — click Save Folder Now to grant access.'};
      }
      const fileHandle = await handle.getFileHandle(LIVE_DATA_FILENAME, {create: true});
      const writable = await fileHandle.createWritable();
      await writable.write(jsonText);
      await writable.close();
      return {ok: true, label: `${handle.name}/${LIVE_DATA_FILENAME}`};
    } catch (err) {
      return {
        ok: false,
        label: handle.name,
        error: err instanceof Error ? err.message : 'Could not write to local folder.',
      };
    }
  }

  return {ok: false, label: '', error: 'No local folder linked yet.'};
}

export async function readLiveDataFromFolder(
  handle: FileSystemDirectoryHandle | null,
  interactive = false,
): Promise<{ok: boolean; content: string | null; label: string; error?: string}> {
  const mode = getFolderSyncMode();

  if ((mode === 'native_exe' || mode === 'native_apk') && window.ipkNativeBridge) {
    const res = await window.ipkNativeBridge.readDataFile(LIVE_DATA_FILENAME);
    return {
      ok: res.ok,
      content: res.content || null,
      label: window.ipkNativeBridge.folderLabel,
      error: res.error,
    };
  }

  if (handle) {
    try {
      const allowed = await ensureWritePermission(handle, interactive);
      if (!allowed) {
        return {ok: false, content: null, label: handle.name, error: 'Folder permission needed to read data.'};
      }
      const fileHandle = await handle.getFileHandle(LIVE_DATA_FILENAME, {create: false});
      const file = await fileHandle.getFile();
      const content = await file.text();
      return {ok: true, content, label: `${handle.name}/${LIVE_DATA_FILENAME}`};
    } catch (err) {
      return {
        ok: false,
        content: null,
        label: handle.name,
        error: err instanceof Error ? err.message : 'No IPKbizpro_LiveData.json found in that folder yet.',
      };
    }
  }

  return {ok: false, content: null, label: '', error: 'No local folder linked yet.'};
}
