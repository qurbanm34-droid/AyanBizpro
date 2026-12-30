const DB_NAME = 'ipkbizpro_offline_vault_v1';
const DB_VERSION = 1;
const STORE_BACKUPS = 'offlineBackups';
const STORE_QUEUE = 'syncQueue';

export interface OfflineBackupRecord {
  id: string;
  label: string;
  createdAt: string;
  recordCount: number;
  sizeBytes: number;
  json: string;
}

export interface QueuedSyncItem {
  id: string;
  businessId: string;
  business: unknown;
  bundle: unknown;
  deviceName: string;
  queuedAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BACKUPS)) {
        db.createObjectStore(STORE_BACKUPS, {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, {keyPath: 'id'});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveOfflineBackup(record: OfflineBackupRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BACKUPS, 'readwrite');
    tx.objectStore(STORE_BACKUPS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listOfflineBackups(): Promise<OfflineBackupRecord[]> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BACKUPS, 'readonly');
      const req = tx.objectStore(STORE_BACKUPS).getAll();
      req.onsuccess = () => {
        const items = (req.result as OfflineBackupRecord[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteOfflineBackup(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BACKUPS, 'readwrite');
    tx.objectStore(STORE_BACKUPS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function enqueueOfflineSync(item: QueuedSyncItem): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      // Always keep the latest queued snapshot per business to stay fast & conflict-free
      tx.objectStore(STORE_QUEUE).put({...item, id: `latest_${item.businessId}`});
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    // Register PWA Background Sync if supported (Chrome/Edge/Android)
    if ('serviceWorker' in navigator && 'SyncManager' in window) {
      const reg = await navigator.serviceWorker.ready;
      const syncReg = reg as ServiceWorkerRegistration & {sync?: {register: (tag: string) => Promise<void>}};
      if (syncReg.sync) {
        await syncReg.sync.register('ipkbizpro-sync').catch(() => undefined);
      }
    }
  } catch {
    // non-fatal
  }
}

export async function getQueuedSyncItems(): Promise<QueuedSyncItem[]> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve(req.result as QueuedSyncItem[]);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function clearQueuedSyncItem(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}
