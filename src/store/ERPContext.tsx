import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {onAuthStateChanged, type User} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  serverTimestamp,
  where,
  getDocs,
  deleteDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  formatGoogleAuthError,
  signInWithGoogle,
  signOutUser,
  testFirestoreConnection,
} from '../lib/firebase';
import {apiFetchJson} from '../utils/api';
import {getThemeMeta, isDarkTheme, resolveThemeId} from '../config/themes';
import type {
  AppSettingsState,
  AuditLog,
  BackupSlotMeta,
  BusinessDataBundle,
  BusinessProfile,
  CashAccount,
  CashTransaction,
  DiaryNote,
  EscrowEntry,
  Expense,
  Invoice,
  LedgerEntry,
  ModuleId,
  Party,
  Product,
  Purchase,
  RestockOrder,
  RoznamchaDay,
  StaffMember,
  StaffRole,
  StockMovement,
  TrashItem,
} from '../types/erp';
import {makeId, todayIso} from '../utils/export';
import {mergeBundles, parseAnyBackupJson, type ParsedBackupResult} from '../utils/backupImporter';
import {
  clearQueuedSyncItem,
  deleteOfflineBackup,
  enqueueOfflineSync,
  getQueuedSyncItems,
  listOfflineBackups,
  saveOfflineBackup,
  type OfflineBackupRecord,
} from '../utils/offlineDb';
import {
  clearStoredDirectoryHandle,
  getFolderSyncMode,
  getNativeFolderLabel,
  getStoredDirectoryHandle,
  pickBrowserFolder,
  readLiveDataFromFolder,
  writeLiveDataToFolder,
  type FolderSyncMode,
} from '../utils/folderSync';
import {createDefaultBusiness, createDefaultSettings, createEmptyBundle} from './defaults';
import {
  ROLE_PERMISSIONS,
  resolveEffectivePermissions,
  type RolePermissions,
} from '../config/permissions';
export {ROLE_PERMISSIONS, type RolePermissions};

export interface ServerUserInfo {
  id: string;
  username: string;
  displayName: string;
  role: 'developer' | 'admin' | 'staff';
  staffRole: StaffRole;
  businessId: string | null;
  permissions?: Partial<RolePermissions>;
}

export interface ServerBusinessInfo {
  id: string;
  name: string;
  ownerName: string;
  phone?: string;
  status: 'pending' | 'approved' | 'suspended';
  maxUsers: number;
  joinCode?: string;
}

export interface ServerDeviceInfo {
  deviceId: string;
  deviceName: string;
  username: string;
  lastSeenAt: string;
}

const STORAGE_SETTINGS = 'ipkbizpro_settings_v1';
const STORAGE_BUSINESSES = 'ipkbizpro_businesses_v1';
const STORAGE_DATA = 'ipkbizpro_data_v1';
const STORAGE_AUTO_BACKUP = 'ipkbizpro_rolling_auto_backup';
const STORAGE_MANUAL_BACKUPS = 'ipkbizpro_manual_backups';
const EIGHT_HOURS_MS = 8 * 60 * 60 * 1000;

export type SyncState = 'local' | 'syncing' | 'synced' | 'error';

export interface NavFocus {
  partyId?: string;
  partyKind?: 'customer' | 'supplier';
  date?: string;
  search?: string;
  billRef?: string;
  tab?: string;
}

interface ERPContextValue {
  // Navigation & Global
  activeModule: ModuleId;
  setActiveModule: (m: ModuleId) => void;
  navFocus: NavFocus | null;
  navigateTo: (m: ModuleId, focus?: NavFocus) => void;
  clearNavFocus: () => void;
  globalSearch: string;
  setGlobalSearch: (s: string) => void;
  toast: {message: string; tone: 'info' | 'success' | 'error'} | null;
  notify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  isLocked: boolean;
  setIsLocked: (locked: boolean) => void;

  // Auth & Cloud Sync
  user: User | null;
  authReady: boolean;
  syncState: SyncState;
  lastSyncError: string | null;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  pushAllLocalToCloud: () => Promise<void>;

  // Settings & Multi-business
  settings: AppSettingsState;
  updateSettings: (patch: Partial<AppSettingsState>) => void;
  businesses: BusinessProfile[];
  activeBusiness: BusinessProfile;
  activeStaff: StaffMember;
  permissions: RolePermissions;
  switchBusiness: (businessId: string) => void;
  addBusiness: (profile: Omit<BusinessProfile, 'id' | 'createdAt' | 'updatedAt'>) => void;
  updateBusiness: (businessId: string, patch: Partial<BusinessProfile>) => void;

  // Active business bundle
  data: BusinessDataBundle;
  allBundles: Record<string, BusinessDataBundle>;

  // Actions
  upsertProduct: (product: Product, reason?: string) => void;
  adjustProductStock: (productId: string, qtyDelta: number, type: StockMovement['type'], note: string, unitCost?: number, ref?: string) => void;
  transferStockBetweenBusinesses: (productId: string, targetBusinessId: string, qty: number, note: string) => void;
  mergeCategories: (sourceCat: string, targetCat: string) => void;
  addCategory: (name: string) => void;
  createRestockOrder: (order: Omit<RestockOrder, 'id' | 'businessId' | 'createdAt' | 'number'>) => RestockOrder;
  receiveRestockOrder: (orderId: string, adjustedItems?: {productId: string; received: boolean; receivedQty: number; unitCost: number}[]) => void;
  recordInvoice: (invoice: Omit<Invoice, 'id' | 'businessId' | 'createdAt' | 'actor' | 'deviceName' | 'number'>) => Invoice;
  recordPurchase: (purchase: Omit<Purchase, 'id' | 'businessId' | 'createdAt' | 'actor' | 'deviceName' | 'number'>) => void;
  upsertParty: (party: Omit<Party, 'id' | 'businessId' | 'createdAt' | 'updatedAt'> & {id?: string}) => Party;
  addLedgerEntry: (entry: {
    partyId: string;
    type: 'credit' | 'payment';
    amount: number;
    date: string;
    billRef?: string;
    note: string;
    billNotes?: string;
    accountId?: string;
  }) => void;
  upsertAccount: (acc: Omit<CashAccount, 'id' | 'businessId' | 'updatedAt'> & {id?: string}) => void;
  recordCashTransaction: (tx: Omit<CashTransaction, 'id' | 'businessId' | 'createdAt' | 'actor' | 'deviceName'>) => void;
  addExpense: (exp: Omit<Expense, 'id' | 'businessId' | 'createdAt' | 'actor' | 'deviceName'>) => void;
  updateExpense: (id: string, patch: Partial<Omit<Expense, 'id' | 'businessId' | 'createdAt'>>) => void;
  saveRoznamchaDay: (day: Omit<RoznamchaDay, 'id' | 'businessId' | 'updatedAt' | 'calculatedSale'>) => void;
  upsertDiaryNote: (note: Omit<DiaryNote, 'id' | 'businessId' | 'createdAt'> & {id?: string}) => void;
  upsertStaff: (member: Omit<StaffMember, 'id' | 'businessId' | 'createdAt'> & {id?: string}) => void;
  softDelete: (entityType: TrashItem['entityType'], id: string) => void;
  restoreFromTrash: (trashId: string) => void;
  permanentlyDeleteTrash: (trashId: string) => void;
  logAudit: (action: string, module: string, details: string) => void;
  addEscrowEntry: (entry: EscrowEntry) => void;
  removeEscrowEntry: (id: string) => void;

  // Backups
  rollingBackupMeta: BackupSlotMeta | null;
  manualBackupsMeta: BackupSlotMeta[];
  runBackupNow: (kind: 'rolling_auto' | 'manual', label?: string) => Promise<void>;
  exportFullWorkspaceJson: () => Record<string, unknown>;
  restoreFullWorkspaceJson: (raw: Record<string, unknown>) => void;
  previewBackupJson: (rawText: string) => ParsedBackupResult;
  importBackupJson: (rawText: string, mode: 'merge' | 'replace', intoActiveBusiness?: boolean) => ParsedBackupResult;
  exportBusinessLanPacket: () => string;
  importLanPacket: (jsonStr: string) => void;

  // Offline Backup Vault (IndexedDB)
  offlineBackups: OfflineBackupRecord[];
  saveLocalOfflineBackup: (label?: string) => Promise<void>;
  restoreLocalOfflineBackup: (id: string, mode: 'merge' | 'replace') => void;
  deleteLocalOfflineBackup: (id: string) => Promise<void>;

  // Custom Username/Password Server Auth & Multi-Device Auto-Sync
  serverToken: string | null;
  serverUser: ServerUserInfo | null;
  serverBusiness: ServerBusinessInfo | null;
  serverDevices: ServerDeviceInfo[];
  serverSyncState: SyncState;
  serverSyncError: string | null;
  pendingSyncCount: number;
  setServerSession: (token: string, user: ServerUserInfo, business: ServerBusinessInfo | null) => void;
  serverLogout: () => void;
  syncWithServerNow: (direction?: 'both' | 'push' | 'pull') => Promise<void>;

  // Local App Folder Sync (PC .exe / Mobile .apk / Chrome & Edge Folder)
  folderSyncMode: FolderSyncMode;
  linkedFolderName: string | null;
  lastFolderSaveAt: string | null;
  folderSyncError: string | null;
  linkLocalFolder: () => Promise<void>;
  unlinkLocalFolder: () => Promise<void>;
  saveToLocalFolderNow: (interactive?: boolean) => Promise<void>;
  loadFromLocalFolderNow: () => Promise<void>;
}

const ERPContext = createContext<ERPContextValue | null>(null);

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error('LocalStorage write failed:', err);
  }
}

export const ERPProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [navFocus, setNavFocus] = useState<NavFocus | null>(null);
  const navigateTo = useCallback((m: ModuleId, focus?: NavFocus) => {
    setNavFocus(focus || null);
    setActiveModule(m);
  }, []);
  const clearNavFocus = useCallback(() => setNavFocus(null), []);
  const [globalSearch, setGlobalSearch] = useState('');
  const [toast, setToast] = useState<{message: string; tone: 'info' | 'success' | 'error'} | null>(null);

  const [settings, setSettings] = useState<AppSettingsState>(() => {
    const saved = safeReadJson<Partial<AppSettingsState>>(STORAGE_SETTINGS, {});
    return {...createDefaultSettings(), ...saved};
  });

  const [businesses, setBusinesses] = useState<BusinessProfile[]>(() => {
    const saved = safeReadJson<BusinessProfile[]>(STORAGE_BUSINESSES, []);
    return saved.length > 0 ? saved : [createDefaultBusiness()];
  });

  const [allBundles, setAllBundles] = useState<Record<string, BusinessDataBundle>>(() => {
    const saved = safeReadJson<Record<string, BusinessDataBundle>>(STORAGE_DATA, {});
    if (Object.keys(saved).length === 0) {
      return {biz_israr_main: createEmptyBundle('biz_israr_main')};
    }
    return saved;
  });

  const [isLocked, setIsLocked] = useState<boolean>(() => Boolean(settings.pinEnabled && settings.pinHash));
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>('local');
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [rollingBackupMeta, setRollingBackupMeta] = useState<BackupSlotMeta | null>(() => {
    const raw = safeReadJson<{meta?: BackupSlotMeta} | null>(STORAGE_AUTO_BACKUP, null);
    return raw?.meta || null;
  });
  const [manualBackupsMeta, setManualBackupsMeta] = useState<BackupSlotMeta[]>(() =>
    safeReadJson<BackupSlotMeta[]>(STORAGE_MANUAL_BACKUPS, []),
  );

  // In-memory custom server session (token is never persisted to localStorage/sessionStorage)
  const [serverToken, setServerToken] = useState<string | null>(null);
  const [serverUser, setServerUser] = useState<ServerUserInfo | null>(null);
  const [serverBusiness, setServerBusiness] = useState<ServerBusinessInfo | null>(null);
  const [serverDevices, setServerDevices] = useState<ServerDeviceInfo[]>([]);
  const [serverSyncState, setServerSyncState] = useState<SyncState>('local');
  const [serverSyncError, setServerSyncError] = useState<string | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [offlineBackups, setOfflineBackups] = useState<OfflineBackupRecord[]>([]);
  const suppressAutoPushRef = useRef<boolean>(false);
  const hasHydratedQueueRef = useRef<boolean>(false);
  const serverSyncingRef = useRef<boolean>(false);

  // Local App Folder Sync state (PC .exe IPKbizpro-Data / Mobile .apk Documents/IPKbizpro / Browser Folder)
  const folderSyncMode = useMemo<FolderSyncMode>(() => getFolderSyncMode(), []);
  const folderHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const [linkedFolderName, setLinkedFolderName] = useState<string | null>(() => getNativeFolderLabel());
  const [lastFolderSaveAt, setLastFolderSaveAt] = useState<string | null>(null);
  const [folderSyncError, setFolderSyncError] = useState<string | null>(null);

  const toastTimer = useRef<number | null>(null);
  const notify = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({message, tone});
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  // Persist locally on changes (offline-first)
  useEffect(() => safeWriteJson(STORAGE_SETTINGS, settings), [settings]);
  useEffect(() => safeWriteJson(STORAGE_BUSINESSES, businesses), [businesses]);
  useEffect(() => safeWriteJson(STORAGE_DATA, allBundles), [allBundles]);

  // Apply theme, dark class, language RTL, and UI button/font scale to <html>
  useEffect(() => {
    const root = document.documentElement;
    const themeId = resolveThemeId(settings.theme);
    const dark = isDarkTheme(themeId);
    root.setAttribute('data-theme', themeId);
    root.classList.toggle('dark', dark);
    root.style.colorScheme = dark ? 'dark' : 'light';
    root.lang = settings.language;
    root.dir = settings.language === 'ur' ? 'rtl' : 'ltr';
    root.setAttribute('data-scale', settings.uiScale);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', getThemeMeta(themeId).swatches.accent);
    }
  }, [settings.theme, settings.language, settings.uiScale]);

  // Test Firestore connection at boot
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setSyncState('local');
        return;
      }
      setSyncState('syncing');
      try {
        const userRef = doc(db, 'users', nextUser.uid);
        await setDoc(
          userRef,
          {
            uid: nextUser.uid,
            email: nextUser.email || '',
            displayName: nextUser.displayName || 'Owner',
            language: settings.language,
            theme: settings.theme,
            uiScale: settings.uiScale,
            activeBusinessId: settings.activeBusinessId,
            pinHash: settings.pinHash || '',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            serverUpdatedAt: serverTimestamp(),
          },
          {merge: true},
        );
        setSyncState('synced');
      } catch (err) {
        console.warn('User profile sync deferred:', err);
        setLastSyncError(err instanceof Error ? err.message : 'Sync pending');
        setSyncState('error');
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live Firestore real-time listener for businesses & active business records when signed in
  const activeBusinessId = settings.activeBusinessId;
  const uid = user?.uid;

  useEffect(() => {
    if (!authReady || !uid) return;
    const q = query(
      collection(db, 'businesses'),
      where('ownerId', '==', uid),
      limit(25),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          const remote = snap.docs.map((d) => d.data() as BusinessProfile);
          setBusinesses((prev) => {
            const byId = new Map<string, BusinessProfile>(prev.map((b) => [b.id, b]));
            for (const r of remote) {
              const existing = byId.get(r.id);
              if (!existing || (r.updatedAt && (!existing.updatedAt || r.updatedAt >= existing.updatedAt))) {
                byId.set(r.id, {...existing, ...r});
              }
            }
            return Array.from(byId.values());
          });
        }
        setSyncState('synced');
      },
      (err) => {
        console.warn('Businesses listener error:', err);
        setLastSyncError(err.message);
        setSyncState('error');
      },
    );
    return unsub;
  }, [authReady, uid]);

  useEffect(() => {
    if (!authReady || !uid || !activeBusinessId) return;
    const q = query(
      collection(db, 'businesses', activeBusinessId, 'records'),
      where('ownerId', '==', uid),
      limit(300),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (snap.empty) return;
        setAllBundles((prev) => {
          const base = prev[activeBusinessId] || createEmptyBundle(activeBusinessId, settings.deviceName);
          const next: BusinessDataBundle = {...base};
          snap.docs.forEach((docSnap) => {
            const d = docSnap.data() as {recordType: string; payload: Record<string, unknown>};
            const listKey = d.recordType as keyof BusinessDataBundle;
            if (!Array.isArray(next[listKey])) return;
            const arr = [...(next[listKey] as unknown as Array<{id: string}>)];
            const item = d.payload as unknown as {id: string};
            const idx = arr.findIndex((x) => x.id === item.id);
            if (idx >= 0) arr[idx] = item;
            else arr.unshift(item);
            (next as unknown as Record<string, unknown>)[listKey] = arr;
          });
          return {...prev, [activeBusinessId]: next};
        });
        setSyncState('synced');
      },
      (err) => {
        console.warn('Records sync listener:', err.message);
      },
    );
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, uid, activeBusinessId]);

  const activeBusiness = useMemo(() => {
    return businesses.find((b) => b.id === settings.activeBusinessId && !b.archived) ||
      businesses.find((b) => !b.archived) ||
      businesses[0];
  }, [businesses, settings.activeBusinessId]);

  const data = useMemo(() => {
    return allBundles[activeBusiness.id] || createEmptyBundle(activeBusiness.id, settings.deviceName);
  }, [allBundles, activeBusiness.id, settings.deviceName]);

  const activeStaff = useMemo<StaffMember>(() => {
    if (serverUser) {
      return {
        id: serverUser.id,
        businessId: activeBusiness.id,
        name: serverUser.displayName?.trim() || serverUser.username,
        role: serverUser.staffRole || (serverUser.role === 'developer' || serverUser.role === 'admin' ? 'Owner' : 'Salesperson'),
        phone: '',
        active: true,
        createdAt: new Date().toISOString(),
      };
    }
    return (
      data.staff.find((s) => s.id === settings.activeStaffId) ||
      data.staff[0] || {
        id: `${activeBusiness.id}_owner`,
        businessId: activeBusiness.id,
        name: `${activeBusiness.ownerName} (Owner)`,
        role: 'Owner',
        phone: activeBusiness.phone,
        active: true,
        createdAt: new Date().toISOString(),
      }
    );
  }, [serverUser, data.staff, settings.activeStaffId, activeBusiness]);

  const permissions = useMemo<RolePermissions>(
    () => resolveEffectivePermissions(activeStaff.role, serverUser?.role, serverUser?.permissions),
    [activeStaff.role, serverUser?.role, serverUser?.permissions],
  );

  // Helpers to push single docs to Firestore when signed in
  const syncBusinessDoc = useCallback(
    async (biz: BusinessProfile) => {
      if (!user) return;
      try {
        await setDoc(
          doc(db, 'businesses', biz.id),
          {
            id: biz.id,
            ownerId: user.uid,
            name: biz.name.slice(0, 120),
            ownerName: biz.ownerName.slice(0, 120),
            phone: (biz.phone || '').slice(0, 40),
            address: (biz.address || '').slice(0, 300),
            businessType: (biz.businessType || '').slice(0, 80),
            invoiceFooter: (biz.invoiceFooter || '').slice(0, 300),
            currencySymbol: (biz.currencySymbol || 'Rs').slice(0, 12),
            taxEnabled: Boolean(biz.taxEnabled),
            taxRate: Number(biz.taxRate) || 0,
            openingDate: biz.openingDate || todayIso(),
            allowNegativeStock: Boolean(biz.allowNegativeStock),
            costingMethod: biz.costingMethod,
            archived: Boolean(biz.archived),
            createdAt: biz.createdAt,
            updatedAt: new Date().toISOString(),
          },
          {merge: true},
        );
        setSyncState('synced');
      } catch (err) {
        console.warn('Cloud business sync failed:', err);
        setLastSyncError(err instanceof Error ? err.message : 'Sync failed');
        setSyncState('error');
      }
    },
    [user],
  );

  const syncRecordDoc = useCallback(
    async (businessId: string, recordType: string, id: string, payload: unknown, immutable = false) => {
      if (!user) return;
      const safeId = `${recordType}_${id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      const colName = immutable ? 'immutableLogs' : 'records';
      try {
        const now = new Date().toISOString();
        await setDoc(doc(db, 'businesses', businessId, colName, safeId), {
          id: safeId,
          ownerId: user.uid,
          businessId,
          recordType,
          payload,
          createdAt: now,
          updatedAt: now,
        });
        setSyncState('synced');
      } catch (err) {
        console.warn(`Cloud record sync (${recordType}) deferred:`, err);
      }
    },
    [user],
  );

  const deleteRecordDoc = useCallback(
    async (businessId: string, recordType: string, id: string) => {
      if (!user) return;
      const safeId = `${recordType}_${id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      try {
        await deleteDoc(doc(db, 'businesses', businessId, 'records', safeId));
      } catch {
        // Ignore if not yet synced
      }
    },
    [user],
  );

  const mutateBundle = useCallback(
    (businessId: string, updater: (prev: BusinessDataBundle) => BusinessDataBundle) => {
      setAllBundles((prev) => {
        const current = prev[businessId] || createEmptyBundle(businessId, settings.deviceName);
        return {...prev, [businessId]: updater(current)};
      });
    },
    [settings.deviceName],
  );

  const logAudit = useCallback(
    (action: string, module: string, details: string) => {
      const entry: AuditLog = {
        id: makeId('aud'),
        businessId: activeBusiness.id,
        action,
        module,
        details: details.slice(0, 500),
        actor: activeStaff.name,
        role: activeStaff.role,
        deviceName: settings.deviceName,
        createdAt: new Date().toISOString(),
      };
      mutateBundle(activeBusiness.id, (b) => ({
        ...b,
        auditLogs: [entry, ...b.auditLogs].slice(0, 500),
      }));
      void syncRecordDoc(activeBusiness.id, 'auditLogs', entry.id, entry, true);
    },
    [activeBusiness.id, activeStaff.name, activeStaff.role, settings.deviceName, mutateBundle, syncRecordDoc],
  );

  const updateSettings = useCallback((patch: Partial<AppSettingsState>) => {
    setSettings((prev) => ({...prev, ...patch}));
  }, []);

  const switchBusiness = useCallback((businessId: string) => {
    setSettings((prev) => ({...prev, activeBusinessId: businessId}));
    notify('Switched business profile', 'info');
  }, [notify]);

  const addBusiness = useCallback(
    (profile: Omit<BusinessProfile, 'id' | 'createdAt' | 'updatedAt'>) => {
      const biz = createDefaultBusiness({...profile, id: makeId('biz')});
      setBusinesses((prev) => [...prev, biz]);
      setAllBundles((prev) => ({...prev, [biz.id]: createEmptyBundle(biz.id, settings.deviceName)}));
      setSettings((prev) => ({...prev, activeBusinessId: biz.id}));
      void syncBusinessDoc(biz);
      notify(`Created business: ${biz.name}`, 'success');
    },
    [settings.deviceName, syncBusinessDoc, notify],
  );

  const updateBusiness = useCallback(
    (businessId: string, patch: Partial<BusinessProfile>) => {
      setBusinesses((prev) =>
        prev.map((b) => {
          if (b.id !== businessId) return b;
          const updated = {...b, ...patch, updatedAt: new Date().toISOString()};
          void syncBusinessDoc(updated);
          return updated;
        }),
      );
      logAudit('UPDATE_BUSINESS', 'Settings', `Updated profile fields: ${Object.keys(patch).join(', ')}`);
      notify('Business settings saved', 'success');
    },
    [syncBusinessDoc, logAudit, notify],
  );

  const addCategory = useCallback(
    (name: string) => {
      const clean = name.trim();
      if (!clean) return;
      mutateBundle(activeBusiness.id, (b) => ({
        ...b,
        categories: b.categories.includes(clean) ? b.categories : [...b.categories, clean],
      }));
    },
    [activeBusiness.id, mutateBundle],
  );

  const mergeCategories = useCallback(
    (sourceCat: string, targetCat: string) => {
      if (!sourceCat || !targetCat || sourceCat === targetCat) return;
      mutateBundle(activeBusiness.id, (b) => ({
        ...b,
        products: b.products.map((p) => (p.category === sourceCat ? {...p, category: targetCat, updatedAt: new Date().toISOString()} : p)),
        categories: Array.from(new Set(b.categories.filter((c) => c !== sourceCat).concat(targetCat))),
      }));
      logAudit('MERGE_CATEGORIES', 'Stock', `Merged "${sourceCat}" into "${targetCat}"`);
      notify(`Merged ${sourceCat} → ${targetCat}`, 'success');
    },
    [activeBusiness.id, mutateBundle, logAudit, notify],
  );

  const upsertProduct = useCallback(
    (product: Product, reason?: string) => {
      const now = new Date().toISOString();
      const next: Product = {...product, businessId: activeBusiness.id, updatedAt: now};
      mutateBundle(activeBusiness.id, (b) => {
        const exists = b.products.some((p) => p.id === next.id);
        const products = exists ? b.products.map((p) => (p.id === next.id ? next : p)) : [next, ...b.products];
        const categories = b.categories.includes(next.category) ? b.categories : [...b.categories, next.category];
        return {...b, products, categories};
      });
      void syncRecordDoc(activeBusiness.id, 'products', next.id, next);
      logAudit(reason || 'SAVE_PRODUCT', 'Stock', `${next.name} (SKU: ${next.sku}, Qty: ${next.stockQty})`);
    },
    [activeBusiness.id, mutateBundle, syncRecordDoc, logAudit],
  );

  const adjustProductStock = useCallback(
    (productId: string, qtyDelta: number, type: StockMovement['type'], note: string, unitCost?: number, ref = '') => {
      const now = new Date().toISOString();
      mutateBundle(activeBusiness.id, (b) => {
        const prod = b.products.find((p) => p.id === productId);
        if (!prod) return b;
        const newQty = prod.stockQty + qtyDelta;
        if (newQty < 0 && !activeBusiness.allowNegativeStock && type !== 'damage' && type !== 'expiry') {
          notify(`Negative stock blocked for ${prod.name}`, 'error');
          return b;
        }

        const effectiveCost = unitCost ?? prod.costPrice;
        let nextCost = prod.costPrice;
        let nextLayers = prod.fifoLayers ? [...prod.fifoLayers] : [];

        if (qtyDelta > 0) {
          if (activeBusiness.costingMethod === 'weighted_average') {
            const existingVal = Math.max(0, prod.stockQty) * prod.costPrice;
            const addedVal = qtyDelta * effectiveCost;
            const denom = Math.max(0, prod.stockQty) + qtyDelta;
            nextCost = denom > 0 ? Math.round(((existingVal + addedVal) / denom) * 100) / 100 : effectiveCost;
          } else {
            nextLayers.push({qty: qtyDelta, cost: effectiveCost, date: todayIso()});
          }
        } else if (qtyDelta < 0 && activeBusiness.costingMethod === 'fifo' && nextLayers.length > 0) {
          let rem = Math.abs(qtyDelta);
          while (rem > 0 && nextLayers.length > 0) {
            if (nextLayers[0].qty <= rem) {
              rem -= nextLayers[0].qty;
              nextLayers.shift();
            } else {
              nextLayers[0] = {...nextLayers[0], qty: nextLayers[0].qty - rem};
              rem = 0;
            }
          }
          if (nextLayers.length > 0) nextCost = nextLayers[0].cost;
        }

        const damagedQty = type === 'damage' || type === 'expiry' ? prod.damagedQty + Math.abs(qtyDelta) : prod.damagedQty;
        const updatedProd: Product = {...prod, stockQty: newQty, costPrice: nextCost, fifoLayers: nextLayers, damagedQty, updatedAt: now};
        const mov: StockMovement = {
          id: makeId('mov'),
          businessId: activeBusiness.id,
          productId: prod.id,
          productName: prod.name,
          type,
          qtyDelta,
          balanceAfter: newQty,
          unitCost: effectiveCost,
          reference: ref,
          note,
          actor: activeStaff.name,
          deviceName: settings.deviceName,
          createdAt: now,
        };
        void syncRecordDoc(activeBusiness.id, 'products', updatedProd.id, updatedProd);
        void syncRecordDoc(activeBusiness.id, 'stockMovements', mov.id, mov, true);

        let updatedProducts = b.products.map((p) => (p.id === prod.id ? updatedProd : p));
        let updatedMovements = [mov, ...b.stockMovements];

        // Shared / linked stock pool parent deduction
        if (prod.parentProductId && prod.parentDeductRatio && qtyDelta < 0 && (type === 'sale' || type === 'transfer_out')) {
          const parent = updatedProducts.find((p) => p.id === prod.parentProductId);
          if (parent) {
            const pDelta = qtyDelta * prod.parentDeductRatio;
            const pNewQty = Math.round((parent.stockQty + pDelta) * 1000) / 1000;
            const updatedParent: Product = {...parent, stockQty: pNewQty, updatedAt: now};
            updatedProducts = updatedProducts.map((p) => (p.id === parent.id ? updatedParent : p));
            const pMov: StockMovement = {
              id: makeId('mov'),
              businessId: activeBusiness.id,
              productId: parent.id,
              productName: parent.name,
              type: 'pool_deduct',
              qtyDelta: pDelta,
              balanceAfter: pNewQty,
              unitCost: parent.costPrice,
              reference: ref || prod.sku,
              note: `Linked pool deduction from ${prod.name}`,
              actor: activeStaff.name,
              deviceName: settings.deviceName,
              createdAt: now,
            };
            updatedMovements = [pMov, ...updatedMovements];
            void syncRecordDoc(activeBusiness.id, 'products', updatedParent.id, updatedParent);
            void syncRecordDoc(activeBusiness.id, 'stockMovements', pMov.id, pMov, true);
          }
        }

        return {...b, products: updatedProducts, stockMovements: updatedMovements.slice(0, 1000)};
      });
    },
    [activeBusiness.id, activeBusiness.allowNegativeStock, activeBusiness.costingMethod, activeStaff.name, settings.deviceName, mutateBundle, syncRecordDoc, notify],
  );

  const transferStockBetweenBusinesses = useCallback(
    (productId: string, targetBusinessId: string, qty: number, note: string) => {
      if (targetBusinessId === activeBusiness.id || qty <= 0) return;
      const sourceProd = data.products.find((p) => p.id === productId);
      const targetBiz = businesses.find((b) => b.id === targetBusinessId);
      if (!sourceProd || !targetBiz) return;

      adjustProductStock(productId, -qty, 'transfer_out', `Transferred to ${targetBiz.name}: ${note}`, sourceProd.costPrice, targetBiz.name);

      const now = new Date().toISOString();
      mutateBundle(targetBusinessId, (tb) => {
        const match = tb.products.find((p) => p.sku === sourceProd.sku || p.barcode === sourceProd.barcode);
        let nextProds: Product[];
        let newBal = qty;
        let targetProdId: string;
        if (match) {
          newBal = match.stockQty + qty;
          targetProdId = match.id;
          nextProds = tb.products.map((p) => (p.id === match.id ? {...p, stockQty: newBal, updatedAt: now} : p));
        } else {
          targetProdId = makeId('prd');
          const cloned: Product = {
            ...sourceProd,
            id: targetProdId,
            businessId: targetBusinessId,
            stockQty: qty,
            parentProductId: undefined,
            createdAt: now,
            updatedAt: now,
          };
          nextProds = [cloned, ...tb.products];
        }
        const mov: StockMovement = {
          id: makeId('mov'),
          businessId: targetBusinessId,
          productId: targetProdId,
          productName: sourceProd.name,
          type: 'transfer_in',
          qtyDelta: qty,
          balanceAfter: newBal,
          unitCost: sourceProd.costPrice,
          reference: activeBusiness.name,
          note: `Received from ${activeBusiness.name}: ${note}`,
          actor: activeStaff.name,
          deviceName: settings.deviceName,
          createdAt: now,
        };
        return {...tb, products: nextProds, stockMovements: [mov, ...tb.stockMovements]};
      });
      logAudit('INTER_BUSINESS_TRANSFER', 'Stock', `${qty} × ${sourceProd.name} → ${targetBiz.name}`);
      notify(`Transferred ${qty} × ${sourceProd.name} to ${targetBiz.name}`, 'success');
    },
    [activeBusiness.id, activeBusiness.name, data.products, businesses, adjustProductStock, mutateBundle, activeStaff.name, settings.deviceName, logAudit, notify],
  );

  const createRestockOrder = useCallback(
    (order: Omit<RestockOrder, 'id' | 'businessId' | 'createdAt' | 'number'>): RestockOrder => {
      const next: RestockOrder = {
        ...order,
        id: makeId('rst'),
        businessId: activeBusiness.id,
        number: `PO-${String(data.restockOrders.length + 1).padStart(4, '0')}`,
        createdAt: new Date().toISOString(),
      };
      mutateBundle(activeBusiness.id, (b) => ({...b, restockOrders: [next, ...b.restockOrders]}));
      void syncRecordDoc(activeBusiness.id, 'restockOrders', next.id, next);
      notify(
        settings.language === 'ur'
          ? `ریسٹاک آرڈر ${next.number} محفوظ ہو گیا`
          : `Created restock order ${next.number}`,
        'success',
      );
      return next;
    },
    [activeBusiness.id, data.restockOrders.length, settings.language, mutateBundle, syncRecordDoc, notify],
  );

  const receiveRestockOrder = useCallback(
    (
      orderId: string,
      adjustedItems?: {productId: string; received: boolean; receivedQty: number; unitCost: number}[],
    ) => {
      const order = data.restockOrders.find((o) => o.id === orderId);
      if (!order || order.status === 'received') return;

      const updatedItems = order.items.map((item) => {
        const adj = adjustedItems?.find((a) => a.productId === item.productId);
        const received = adj ? adj.received : true;
        const receivedQty = received ? Math.max(0, Number(adj ? adj.receivedQty : item.orderQty) || 0) : 0;
        const unitCost = adj ? Math.max(0, Number(adj.unitCost) || 0) : item.unitCost;
        if (received && receivedQty > 0) {
          adjustProductStock(
            item.productId,
            receivedQty,
            'restock_receive',
            `Received via ${order.number} (Ordered ${item.orderQty}, Received ${receivedQty})`,
            unitCost,
            order.number,
          );
        }
        return {...item, unitCost, received, receivedQty};
      });

      const receivedCount = updatedItems.filter((i) => i.received && (i.receivedQty || 0) > 0).length;
      const totalEstimated = updatedItems.reduce((s, i) => s + (i.receivedQty || 0) * i.unitCost, 0);
      const updated: RestockOrder = {
        ...order,
        items: updatedItems,
        totalEstimated,
        status: 'received',
        receivedAt: new Date().toISOString(),
      };
      mutateBundle(activeBusiness.id, (b) => ({
        ...b,
        restockOrders: b.restockOrders.map((o) => (o.id === orderId ? updated : o)),
      }));
      void syncRecordDoc(activeBusiness.id, 'restockOrders', updated.id, updated);
      logAudit('RECEIVE_RESTOCK', 'Stock', `Received ${order.number} (${receivedCount}/${updatedItems.length} items)`);
      notify(
        settings.language === 'ur'
          ? `${order.number} کے ${receivedCount} آئٹمز اسٹاک میں شامل ہو گئے`
          : `Received ${receivedCount} items from ${order.number} into stock`,
        'success',
      );
    },
    [activeBusiness.id, data.restockOrders, settings.language, adjustProductStock, mutateBundle, syncRecordDoc, logAudit, notify],
  );

  const upsertParty = useCallback(
    (party: Omit<Party, 'id' | 'businessId' | 'createdAt' | 'updatedAt'> & {id?: string}): Party => {
      const now = new Date().toISOString();
      const existing = party.id ? data.parties.find((p) => p.id === party.id) : undefined;
      const next: Party = existing
        ? {...existing, ...party, updatedAt: now}
        : {
            ...party,
            id: party.id || makeId('pty'),
            businessId: activeBusiness.id,
            createdAt: now,
            updatedAt: now,
          };
      mutateBundle(activeBusiness.id, (b) => ({
        ...b,
        parties: existing ? b.parties.map((p) => (p.id === next.id ? next : p)) : [next, ...b.parties],
      }));
      void syncRecordDoc(activeBusiness.id, 'parties', next.id, next);
      return next;
    },
    [activeBusiness.id, data.parties, mutateBundle, syncRecordDoc],
  );

  const addLedgerEntry = useCallback(
    (entry: {
      partyId: string;
      type: 'credit' | 'payment';
      amount: number;
      date: string;
      billRef?: string;
      note: string;
      billNotes?: string;
      accountId?: string;
    }) => {
      const now = new Date().toISOString();
      mutateBundle(activeBusiness.id, (b) => {
        const party = b.parties.find((p) => p.id === entry.partyId);
        if (!party) return b;
        const delta = entry.type === 'credit' ? entry.amount : -entry.amount;
        const balanceAfter = Math.round((party.balance + delta) * 100) / 100;
        const updatedParty: Party = {...party, balance: balanceAfter, updatedAt: now};
        const ledger: LedgerEntry = {
          id: makeId('ldg'),
          businessId: activeBusiness.id,
          partyId: party.id,
          partyName: party.name,
          partyKind: party.kind,
          type: entry.type,
          amount: entry.amount,
          balanceAfter,
          date: entry.date,
          collector: activeStaff.name,
          deviceName: settings.deviceName,
          billRef: entry.billRef || '',
          note: entry.note,
          billNotes: entry.billNotes || '',
          createdAt: now,
        };
        let nextAccounts = b.accounts;
        if (entry.type === 'payment' && entry.accountId) {
          const cashDelta = party.kind === 'customer' ? entry.amount : -entry.amount;
          nextAccounts = b.accounts.map((a) =>
            a.id === entry.accountId ? {...a, balance: Math.round((a.balance + cashDelta) * 100) / 100, updatedAt: now} : a,
          );
        }
        void syncRecordDoc(activeBusiness.id, 'parties', updatedParty.id, updatedParty);
        void syncRecordDoc(activeBusiness.id, 'ledgerEntries', ledger.id, ledger);
        return {
          ...b,
          parties: b.parties.map((p) => (p.id === party.id ? updatedParty : p)),
          ledgerEntries: [ledger, ...b.ledgerEntries],
          accounts: nextAccounts,
        };
      });
      logAudit('LEDGER_ENTRY', 'Khata', `${entry.type} ${entry.amount} — ${entry.note}`);
    },
    [activeBusiness.id, activeStaff.name, settings.deviceName, mutateBundle, syncRecordDoc, logAudit],
  );

  const recordInvoice = useCallback(
    (invInput: Omit<Invoice, 'id' | 'businessId' | 'createdAt' | 'actor' | 'deviceName' | 'number'>): Invoice => {
      const now = new Date().toISOString();
      const prefix = invInput.kind === 'return' ? 'RET' : 'INV';
      const inv: Invoice = {
        ...invInput,
        id: makeId('inv'),
        businessId: activeBusiness.id,
        number: `${prefix}-${String(data.invoices.length + 1001)}`,
        actor: activeStaff.name,
        deviceName: settings.deviceName,
        createdAt: now,
      };
      mutateBundle(activeBusiness.id, (b) => ({...b, invoices: [inv, ...b.invoices]}));
      void syncRecordDoc(activeBusiness.id, 'invoices', inv.id, inv);

      // Update stock & movement ledger
      for (const item of inv.items) {
        if (!item.productId) continue;
        const delta = inv.kind === 'return' ? item.qty : -item.qty;
        adjustProductStock(item.productId, delta, inv.kind === 'return' ? 'sale_return' : 'sale', inv.partyName, item.unitCost, inv.number);
      }

      // Cash & bank drawer update
      const cashDelta = inv.kind === 'return' ? -inv.paidCash : inv.paidCash;
      const bankDelta = inv.kind === 'return' ? -inv.paidBank : inv.paidBank;
      if (cashDelta !== 0 || bankDelta !== 0) {
        mutateBundle(activeBusiness.id, (b) => {
          const nextAccs = b.accounts.map((a) => {
            if (a.kind === 'cash' && cashDelta !== 0 && a.id === b.accounts.find((x) => x.kind === 'cash')?.id) {
              return {...a, balance: Math.round((a.balance + cashDelta) * 100) / 100, updatedAt: now};
            }
            if (a.kind === 'bank' && bankDelta !== 0 && a.id === b.accounts.find((x) => x.kind === 'bank')?.id) {
              return {...a, balance: Math.round((a.balance + bankDelta) * 100) / 100, updatedAt: now};
            }
            return a;
          });
          return {...b, accounts: nextAccs};
        });
      }

      // Customer Khata entry if Udhar > 0
      if (inv.udharAmount > 0 && inv.partyId) {
        addLedgerEntry({
          partyId: inv.partyId,
          type: inv.kind === 'return' ? 'payment' : 'credit',
          amount: inv.udharAmount,
          date: inv.date,
          billRef: inv.number,
          note: inv.note || `${inv.kind === 'return' ? 'Sale Return' : 'POS Invoice'} ${inv.number}`,
          billNotes: inv.items.map((i) => `${i.name} × ${i.qty} @ ${i.unitPrice} = ${i.lineTotal}`).join('\n'),
        });
      }

      logAudit(inv.kind === 'return' ? 'SALE_RETURN' : 'POS_SALE', 'POS', `${inv.number} · ${inv.partyName} · ${inv.total}`);
      notify(`${inv.kind === 'return' ? 'Return' : 'Invoice'} ${inv.number} saved`, 'success');
      return inv;
    },
    [activeBusiness.id, data.invoices.length, activeStaff.name, settings.deviceName, mutateBundle, syncRecordDoc, adjustProductStock, addLedgerEntry, logAudit, notify],
  );

  const recordPurchase = useCallback(
    (pInput: Omit<Purchase, 'id' | 'businessId' | 'createdAt' | 'actor' | 'deviceName' | 'number'>) => {
      const now = new Date().toISOString();
      const pur: Purchase = {
        ...pInput,
        id: makeId('pur'),
        businessId: activeBusiness.id,
        number: `${pInput.kind === 'return' ? 'PR' : 'PB'}-${String(data.purchases.length + 1001)}`,
        actor: activeStaff.name,
        deviceName: settings.deviceName,
        createdAt: now,
      };
      mutateBundle(activeBusiness.id, (b) => ({...b, purchases: [pur, ...b.purchases]}));
      void syncRecordDoc(activeBusiness.id, 'purchases', pur.id, pur);

      for (const item of pur.items) {
        const delta = pur.kind === 'return' ? -item.qty : item.qty;
        adjustProductStock(item.productId, delta, pur.kind === 'return' ? 'purchase_return' : 'purchase', pur.supplierName, item.unitCost, pur.number);
      }

      if (pur.payableAmount > 0 && pur.supplierId) {
        addLedgerEntry({
          partyId: pur.supplierId,
          type: pur.kind === 'return' ? 'payment' : 'credit',
          amount: pur.payableAmount,
          date: pur.date,
          billRef: pur.number,
          note: pur.note || `Purchase Bill ${pur.number}`,
          billNotes: pur.items.map((i) => `${i.name} × ${i.qty} @ ${i.unitCost}`).join('; '),
        });
      }

      if (pur.paidAmount > 0) {
        mutateBundle(activeBusiness.id, (b) => {
          const firstCash = b.accounts.find((a) => a.kind === 'cash') || b.accounts[0];
          if (!firstCash) return b;
          const d = pur.kind === 'return' ? pur.paidAmount : -pur.paidAmount;
          return {
            ...b,
            accounts: b.accounts.map((a) => (a.id === firstCash.id ? {...a, balance: Math.round((a.balance + d) * 100) / 100, updatedAt: now} : a)),
          };
        });
      }

      logAudit('PURCHASE_ENTRY', 'Purchases', `${pur.number} · ${pur.supplierName} · ${pur.total}`);
      notify(`Purchase ${pur.number} recorded`, 'success');
    },
    [activeBusiness.id, data.purchases.length, activeStaff.name, settings.deviceName, mutateBundle, syncRecordDoc, adjustProductStock, addLedgerEntry, logAudit, notify],
  );

  const upsertAccount = useCallback(
    (acc: Omit<CashAccount, 'id' | 'businessId' | 'updatedAt'> & {id?: string}) => {
      const now = new Date().toISOString();
      const next: CashAccount = {
        ...acc,
        id: acc.id || makeId('acc'),
        businessId: activeBusiness.id,
        updatedAt: now,
      };
      mutateBundle(activeBusiness.id, (b) => {
        const exists = b.accounts.some((a) => a.id === next.id);
        return {...b, accounts: exists ? b.accounts.map((a) => (a.id === next.id ? next : a)) : [...b.accounts, next]};
      });
      void syncRecordDoc(activeBusiness.id, 'accounts', next.id, next);
      notify(`Account "${next.name}" saved`, 'success');
    },
    [activeBusiness.id, mutateBundle, syncRecordDoc, notify],
  );

  const recordCashTransaction = useCallback(
    (txInput: Omit<CashTransaction, 'id' | 'businessId' | 'createdAt' | 'actor' | 'deviceName'>) => {
      const now = new Date().toISOString();
      const tx: CashTransaction = {
        ...txInput,
        id: makeId('ctx'),
        businessId: activeBusiness.id,
        actor: activeStaff.name,
        deviceName: settings.deviceName,
        createdAt: now,
      };
      mutateBundle(activeBusiness.id, (b) => {
        const accounts = b.accounts.map((a) => {
          let bal = a.balance;
          if (tx.type === 'deposit' && a.id === tx.toAccountId) bal += tx.amount;
          if (tx.type === 'withdrawal' && a.id === tx.fromAccountId) bal -= tx.amount;
          if (tx.type === 'transfer') {
            if (a.id === tx.fromAccountId) bal -= tx.amount;
            if (a.id === tx.toAccountId) bal += tx.amount;
          }
          return bal !== a.balance ? {...a, balance: Math.round(bal * 100) / 100, updatedAt: now} : a;
        });
        return {...b, accounts, cashTransactions: [tx, ...b.cashTransactions]};
      });
      void syncRecordDoc(activeBusiness.id, 'cashTransactions', tx.id, tx);
      logAudit('CASH_TX', 'Cash & Bank', `${tx.type} ${tx.amount} — ${tx.note}`);
      notify('Transaction recorded', 'success');
    },
    [activeBusiness.id, activeStaff.name, settings.deviceName, mutateBundle, syncRecordDoc, logAudit, notify],
  );

  const addExpense = useCallback(
    (expInput: Omit<Expense, 'id' | 'businessId' | 'createdAt' | 'actor' | 'deviceName'>) => {
      const now = new Date().toISOString();
      const exp: Expense = {
        ...expInput,
        id: makeId('exp'),
        businessId: activeBusiness.id,
        actor: activeStaff.name,
        deviceName: settings.deviceName,
        createdAt: now,
      };
      mutateBundle(activeBusiness.id, (b) => {
        const accounts = exp.accountId
          ? b.accounts.map((a) =>
              a.id === exp.accountId ? {...a, balance: Math.round((a.balance - exp.amount) * 100) / 100, updatedAt: now} : a,
            )
          : b.accounts;
        return {...b, expenses: [exp, ...b.expenses], accounts};
      });
      void syncRecordDoc(activeBusiness.id, 'expenses', exp.id, exp);
      logAudit('ADD_EXPENSE', 'Expenses', `${exp.scope.toUpperCase()} · ${exp.category}: ${exp.title} (${exp.amount})`);
      notify(`Expense "${exp.title}" recorded`, 'success');
    },
    [activeBusiness.id, activeStaff.name, settings.deviceName, mutateBundle, syncRecordDoc, logAudit, notify],
  );

  const updateExpense = useCallback(
    (id: string, patch: Partial<Omit<Expense, 'id' | 'businessId' | 'createdAt'>>) => {
      let updated: Expense | null = null;
      const now = new Date().toISOString();
      mutateBundle(activeBusiness.id, (b) => {
        const existing = b.expenses.find((e) => e.id === id);
        if (!existing) return b;
        const nextAmt = patch.amount !== undefined ? Math.max(0, Number(patch.amount) || 0) : existing.amount;
        const delta = nextAmt - existing.amount;
        const nextExp: Expense = {
          ...existing,
          ...patch,
          amount: nextAmt,
          title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
        };
        updated = nextExp;
        const accounts =
          existing.accountId && delta !== 0
            ? b.accounts.map((a) =>
                a.id === existing.accountId ? {...a, balance: Math.round((a.balance - delta) * 100) / 100, updatedAt: now} : a,
              )
            : b.accounts;
        return {
          ...b,
          expenses: b.expenses.map((e) => (e.id === id ? nextExp : e)),
          accounts,
        };
      });
      if (updated) {
        void syncRecordDoc(activeBusiness.id, 'expenses', id, updated);
        const u = updated as Expense;
        logAudit('UPDATE_EXPENSE', 'Expenses', `${u.scope.toUpperCase()} · ${u.category}: ${u.title} (${u.amount})`);
        notify(settings.language === 'ur' ? `"${u.title}" اپ ڈیٹ ہو گیا` : `Updated "${u.title}"`, 'success');
      }
    },
    [activeBusiness.id, mutateBundle, syncRecordDoc, logAudit, notify, settings.language],
  );

  const saveRoznamchaDay = useCallback(
    (dayInput: Omit<RoznamchaDay, 'id' | 'businessId' | 'updatedAt' | 'calculatedSale'>) => {
      const round2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
      const morning = dayInput.pocketMorning || dayInput.openingBalance || 0;
      const night = dayInput.pocketNight || dayInput.endingBalance || 0;
      const supplierListSum = Array.isArray(dayInput.supplierPayments)
        ? dayInput.supplierPayments.reduce((s, sp) => s + (Number(sp.amount) || 0), 0)
        : 0;
      const supplierPaid = round2(
        typeof dayInput.supplierPaid === 'number' && dayInput.supplierPaid > 0
          ? dayInput.supplierPaid
          : supplierListSum,
      );
      const easypaisa = round2(dayInput.easypaisa || 0);
      const shopExpenses = round2(dayInput.shopExpenses || 0);
      const extraExpenses = round2(dayInput.extraExpenses || 0);
      const cashToBank = round2(dayInput.cashToBank || 0);
      const otherOutflow = round2(dayInput.otherOutflow || 0);

      const difference = round2(night - morning);
      const totalOutflow = round2(shopExpenses + supplierPaid + extraExpenses + cashToBank + otherOutflow);
      // Shop Sale = (Pocket Night - Pocket Morning) + Shop Expenses + Supplier Paid + Bank/Other Outflow + EasyPaisa
      const calculatedSale = round2(difference + shopExpenses + supplierPaid + cashToBank + otherOutflow + easypaisa);

      const next: RoznamchaDay = {
        ...dayInput,
        id: dayInput.date,
        businessId: activeBusiness.id,
        openingBalance: round2(dayInput.openingBalance || morning),
        endingBalance: round2(dayInput.endingBalance || night),
        pocketMorning: round2(morning),
        pocketNight: round2(night),
        shopExpenses,
        extraExpenses,
        cashToBank,
        otherOutflow,
        supplierPaid,
        supplierPayments: dayInput.supplierPayments || [],
        easypaisa,
        difference,
        totalOutflow,
        itemsSummary: dayInput.itemsSummary || '',
        calculatedSale,
        actor: activeStaff.name,
        deviceName: settings.deviceName,
        updatedAt: new Date().toISOString(),
      };
      mutateBundle(activeBusiness.id, (b) => {
        const exists = b.roznamcha.some((r) => r.id === next.id);
        return {
          ...b,
          roznamcha: exists ? b.roznamcha.map((r) => (r.id === next.id ? next : r)) : [next, ...b.roznamcha].sort((a, c) => c.date.localeCompare(a.date)),
        };
      });
      void syncRecordDoc(activeBusiness.id, 'roznamcha', next.id, next);
      logAudit('SAVE_ROZNAMCHA', 'Cashbook', `${next.date} · Sale = ${calculatedSale}`);
      notify(
        settings.language === 'ur'
          ? `${next.date} کا روزنامچہ محفوظ ہو گیا`
          : `Cashbook saved for ${next.date}`,
        'success',
      );
    },
    [activeBusiness.id, activeStaff.name, settings.deviceName, settings.language, mutateBundle, syncRecordDoc, logAudit, notify],
  );

  const upsertDiaryNote = useCallback(
    (note: Omit<DiaryNote, 'id' | 'businessId' | 'createdAt'> & {id?: string}) => {
      const now = new Date().toISOString();
      const next: DiaryNote = {
        ...note,
        id: note.id || makeId('dry'),
        businessId: activeBusiness.id,
        actor: note.actor || activeStaff.name,
        deviceName: note.deviceName || settings.deviceName,
        createdAt: now,
      };
      mutateBundle(activeBusiness.id, (b) => {
        const exists = b.diary.some((d) => d.id === next.id);
        return {...b, diary: exists ? b.diary.map((d) => (d.id === next.id ? next : d)) : [next, ...b.diary]};
      });
      void syncRecordDoc(activeBusiness.id, 'diary', next.id, next);
      logAudit('SAVE_DIARY', 'Diary', `${next.date} · ${next.title}`);
      notify('Diary entry saved', 'success');
    },
    [activeBusiness.id, activeStaff.name, settings.deviceName, mutateBundle, syncRecordDoc, logAudit, notify],
  );

  const upsertStaff = useCallback(
    (member: Omit<StaffMember, 'id' | 'businessId' | 'createdAt'> & {id?: string}) => {
      let saved: StaffMember | null = null;
      mutateBundle(activeBusiness.id, (b) => {
        const existing = member.id ? b.staff.find((s) => s.id === member.id) : undefined;
        const next: StaffMember = existing
          ? {...existing, ...member}
          : {
              ...member,
              id: member.id || makeId('stf'),
              businessId: activeBusiness.id,
              createdAt: new Date().toISOString(),
            };
        saved = next;
        void syncRecordDoc(activeBusiness.id, 'staff', next.id, next);
        return {...b, staff: existing ? b.staff.map((s) => (s.id === next.id ? next : s)) : [...b.staff, next]};
      });
      if (saved) {
        notify(
          settings.language === 'ur'
            ? `"${(saved as StaffMember).name}" محفوظ ہو گیا`
            : `Staff member "${(saved as StaffMember).name}" saved`,
          'success',
        );
      }
    },
    [activeBusiness.id, settings.language, mutateBundle, syncRecordDoc, notify],
  );

  const softDelete = useCallback(
    (entityType: TrashItem['entityType'], id: string) => {
      if (!permissions.canDelete) {
        notify(
          settings.language === 'ur'
            ? 'آپ کو ریکارڈ حذف کرنے کی اجازت نہیں ہے۔ مین یوزر سے اجازت لیں۔'
            : 'Permission denied: Main user has not allowed you to delete records.',
          'error',
        );
        return;
      }
      const now = new Date().toISOString();
      mutateBundle(activeBusiness.id, (b) => {
        let removed: Record<string, unknown> | undefined;
        let label = id;
        let next = {...b};
        if (entityType === 'product') {
          const item = b.products.find((x) => x.id === id);
          if (!item) return b;
          removed = item as unknown as Record<string, unknown>;
          label = `${item.name} (${item.sku})`;
          next.products = b.products.filter((x) => x.id !== id);
          void deleteRecordDoc(activeBusiness.id, 'products', id);
        } else if (entityType === 'party') {
          const item = b.parties.find((x) => x.id === id);
          if (!item) return b;
          removed = item as unknown as Record<string, unknown>;
          label = `${item.name} (${item.kind})`;
          next.parties = b.parties.filter((x) => x.id !== id);
          void deleteRecordDoc(activeBusiness.id, 'parties', id);
        } else if (entityType === 'invoice') {
          const item = b.invoices.find((x) => x.id === id);
          if (!item) return b;
          removed = item as unknown as Record<string, unknown>;
          label = `${item.number} (${item.partyName})`;
          next.invoices = b.invoices.filter((x) => x.id !== id);
          void deleteRecordDoc(activeBusiness.id, 'invoices', id);
        } else if (entityType === 'purchase') {
          const item = b.purchases.find((x) => x.id === id);
          if (!item) return b;
          removed = item as unknown as Record<string, unknown>;
          label = `${item.number} (${item.supplierName})`;
          next.purchases = b.purchases.filter((x) => x.id !== id);
          void deleteRecordDoc(activeBusiness.id, 'purchases', id);
        } else if (entityType === 'expense') {
          const item = b.expenses.find((x) => x.id === id);
          if (!item) return b;
          removed = item as unknown as Record<string, unknown>;
          label = `${item.title} (${item.amount})`;
          next.expenses = b.expenses.filter((x) => x.id !== id);
          void deleteRecordDoc(activeBusiness.id, 'expenses', id);
        } else if (entityType === 'diary') {
          const item = b.diary.find((x) => x.id === id);
          if (!item) return b;
          removed = item as unknown as Record<string, unknown>;
          label = item.title;
          next.diary = b.diary.filter((x) => x.id !== id);
          void deleteRecordDoc(activeBusiness.id, 'diary', id);
        }
        if (!removed) return b;
        const trashEntry: TrashItem = {
          id: makeId('trs'),
          businessId: activeBusiness.id,
          entityType,
          label,
          deletedBy: `${activeStaff.name} (${activeStaff.role})`,
          deletedDevice: settings.deviceName,
          deletedAt: now,
          data: removed,
        };
        next.trash = [trashEntry, ...b.trash];
        void syncRecordDoc(activeBusiness.id, 'trash', trashEntry.id, trashEntry);
        return next;
      });
      logAudit('SOFT_DELETE', 'Recycle Bin', `Moved ${entityType}:${id} to Trash`);
      notify('Moved to Recycle Bin', 'info');
    },
    [permissions.canDelete, settings.language, activeBusiness.id, activeStaff.name, activeStaff.role, settings.deviceName, mutateBundle, deleteRecordDoc, syncRecordDoc, logAudit, notify],
  );

  const restoreFromTrash = useCallback(
    (trashId: string) => {
      if (!permissions.canRestoreTrash) {
        notify(
          settings.language === 'ur'
            ? 'آپ کو حذف شدہ آئٹم بحال کرنے کی اجازت نہیں ہے۔ صرف مین یوزر یا اجازت یافتہ یوزر بحال کر سکتا ہے۔'
            : 'Permission denied: Only the main user or authorized staff can restore deleted items.',
          'error',
        );
        return;
      }
      mutateBundle(activeBusiness.id, (b) => {
        const t = b.trash.find((x) => x.id === trashId);
        if (!t) return b;
        const next = {...b, trash: b.trash.filter((x) => x.id !== trashId)};
        const rec = t.data;
        if (t.entityType === 'product') next.products = [rec as unknown as Product, ...b.products];
        if (t.entityType === 'party') next.parties = [rec as unknown as Party, ...b.parties];
        if (t.entityType === 'invoice') next.invoices = [rec as unknown as Invoice, ...b.invoices];
        if (t.entityType === 'purchase') next.purchases = [rec as unknown as Purchase, ...b.purchases];
        if (t.entityType === 'expense') next.expenses = [rec as unknown as Expense, ...b.expenses];
        if (t.entityType === 'diary') next.diary = [rec as unknown as DiaryNote, ...b.diary];
        void deleteRecordDoc(activeBusiness.id, 'trash', trashId);
        return next;
      });
      logAudit('RESTORE_TRASH', 'Recycle Bin', `Restored item ${trashId}`);
      notify(settings.language === 'ur' ? 'آئٹم ری سائیکل بن سے بحال کر دیا گیا' : 'Item restored from Recycle Bin', 'success');
    },
    [permissions.canRestoreTrash, settings.language, activeBusiness.id, mutateBundle, deleteRecordDoc, logAudit, notify],
  );

  const permanentlyDeleteTrash = useCallback(
    (trashId: string) => {
      if (!permissions.canPermanentDelete) {
        notify(
          settings.language === 'ur'
            ? 'آپ کو مستقل حذف کرنے کی اجازت نہیں ہے۔ مین یوزر سے اجازت لیں۔'
            : 'Permission denied: Only the main user or authorized staff can permanently delete items.',
          'error',
        );
        return;
      }
      mutateBundle(activeBusiness.id, (b) => ({...b, trash: b.trash.filter((x) => x.id !== trashId)}));
      void deleteRecordDoc(activeBusiness.id, 'trash', trashId);
      logAudit('PERMANENT_DELETE', 'Recycle Bin', `Permanently removed trash item ${trashId}`);
      notify(settings.language === 'ur' ? 'آئٹم مکمل طور پر حذف ہو گیا' : 'Permanently removed', 'info');
    },
    [permissions.canPermanentDelete, settings.language, activeBusiness.id, mutateBundle, deleteRecordDoc, logAudit, notify],
  );

  const addEscrowEntry = useCallback(
    (entry: EscrowEntry) => {
      mutateBundle(activeBusiness.id, (b) => ({...b, escrow: [entry, ...b.escrow]}));
      logAudit('ESCROW_LOCK', 'Settings', `Locked snapshot "${entry.label}" in Escrow Vault`);
      notify('Encrypted snapshot saved to Escrow Vault', 'success');
    },
    [activeBusiness.id, mutateBundle, logAudit, notify],
  );

  const removeEscrowEntry = useCallback(
    (id: string) => {
      mutateBundle(activeBusiness.id, (b) => ({...b, escrow: b.escrow.filter((e) => e.id !== id)}));
    },
    [activeBusiness.id, mutateBundle],
  );

  const exportFullWorkspaceJson = useCallback(() => {
    const activeData = allBundles[activeBusiness.id] || createEmptyBundle(activeBusiness.id);
    return {
      app: 'IPKbizpro',
      version: '2.0',
      exportedAt: new Date().toISOString(),
      businessName: activeBusiness.name,
      // Top-level Android Kotlin-readable arrays (mirrors active business for bidirectional import/export)
      roznamcha: activeData.roznamcha,
      diary: activeData.diary,
      expenses: activeData.expenses,
      products: activeData.products,
      parties: activeData.parties,
      ledgerEntries: activeData.ledgerEntries,
      invoices: activeData.invoices,
      purchases: activeData.purchases,
      accounts: activeData.accounts,
      staff: activeData.staff,
      categories: activeData.categories,
      // Native multi-business workspace archive
      businesses,
      allBundles,
      settings: {...settings, pinHash: ''},
    };
  }, [activeBusiness, businesses, allBundles, settings]);

  const restoreFullWorkspaceJson = useCallback(
    (raw: Record<string, unknown>) => {
      try {
        const parsed = parseAnyBackupJson(JSON.stringify(raw), activeBusiness);
        if (parsed.businesses.length > 0) {
          setBusinesses(parsed.businesses);
          setSettings((prev) => ({...prev, activeBusinessId: parsed.businesses[0].id}));
        }
        setAllBundles(parsed.bundles);
      } catch {
        if (Array.isArray(raw.businesses) && raw.businesses.length > 0) {
          setBusinesses(raw.businesses as BusinessProfile[]);
        }
        if (raw.allBundles && typeof raw.allBundles === 'object') {
          setAllBundles(raw.allBundles as Record<string, BusinessDataBundle>);
        }
      }
      logAudit('RESTORE_BACKUP', 'Backup', 'Restored full workspace backup JSON');
      notify(settings.language === 'ur' ? 'بیک اپ کامیابی سے بحال ہو گیا' : 'Workspace backup restored successfully', 'success');
    },
    [activeBusiness, logAudit, notify, settings.language],
  );

  const previewBackupJson = useCallback(
    (rawText: string): ParsedBackupResult => {
      return parseAnyBackupJson(rawText, activeBusiness);
    },
    [activeBusiness],
  );

  const importBackupJson = useCallback(
    (rawText: string, mode: 'merge' | 'replace', intoActiveBusiness = false): ParsedBackupResult => {
      const parsed = parseAnyBackupJson(rawText, activeBusiness);
      if (mode === 'replace') {
        if (parsed.businesses.length > 0) {
          setBusinesses(parsed.businesses);
          setSettings((prev) => ({...prev, activeBusinessId: parsed.businesses[0].id}));
        }
        setAllBundles(parsed.bundles);
      } else if (intoActiveBusiness && Object.keys(parsed.bundles).length > 0) {
        setAllBundles((prev) => {
          const next = {...prev};
          let target = next[activeBusiness.id] || createEmptyBundle(activeBusiness.id);
          for (const incoming of Object.values(parsed.bundles)) {
            target = mergeBundles(target, incoming);
          }
          next[activeBusiness.id] = target;
          return next;
        });
      } else {
        setBusinesses((prev) => {
          const map = new Map(prev.map((b) => [b.id, b]));
          parsed.businesses.forEach((b) => {
            if (!map.has(b.id)) map.set(b.id, b);
            else map.set(b.id, {...map.get(b.id)!, ...b});
          });
          return Array.from(map.values());
        });
        const currentBundle = allBundles[activeBusiness.id];
        const currentIsEmpty =
          !currentBundle ||
          currentBundle.products.length +
            currentBundle.parties.length +
            currentBundle.ledgerEntries.length +
            currentBundle.invoices.length +
            currentBundle.purchases.length +
            currentBundle.expenses.length +
            currentBundle.roznamcha.length +
            currentBundle.diary.length ===
            0;
        const importedIds = Object.keys(parsed.bundles);
        setAllBundles((prev) => {
          const next = {...prev};
          for (const [bizId, incoming] of Object.entries(parsed.bundles)) {
            next[bizId] = next[bizId] ? mergeBundles(next[bizId], incoming) : incoming;
          }
          return next;
        });
        if (currentIsEmpty && importedIds.length > 0 && !importedIds.includes(activeBusiness.id)) {
          setSettings((prev) => ({...prev, activeBusinessId: importedIds[0]}));
        }
      }
      const rozCount = parsed.counts.roznamcha || 0;
      const expCount = parsed.counts.expenses || 0;
      const detailParts: string[] = [];
      if (rozCount > 0) detailParts.push(settings.language === 'ur' ? `روزنامچہ: ${rozCount}` : `Cashbook: ${rozCount}`);
      if (expCount > 0) detailParts.push(settings.language === 'ur' ? `اخراجات: ${expCount}` : `Expenses: ${expCount}`);
      const detailSuffix = detailParts.length > 0 ? ` (${detailParts.join(' · ')})` : '';
      logAudit(
        'IMPORT_BACKUP_JSON',
        'Backup',
        `${mode.toUpperCase()} import (${parsed.format}): ${parsed.totalRecords} records${detailSuffix}`,
      );
      notify(
        settings.language === 'ur'
          ? `${parsed.totalRecords} ریکارڈ امپورٹ ہو گئے${detailSuffix}`
          : `Imported ${parsed.totalRecords} records (${mode})${detailSuffix}`,
        'success',
      );
      return parsed;
    },
    [activeBusiness, allBundles, logAudit, notify, settings.language],
  );

  // Load IndexedDB Offline Backup Vault & queued sync count on mount
  useEffect(() => {
    void listOfflineBackups().then(setOfflineBackups);
    void getQueuedSyncItems().then((items) => setPendingSyncCount(items.length));
    hasHydratedQueueRef.current = true;
  }, []);

  const saveLocalOfflineBackup = useCallback(
    async (label?: string) => {
      const snapshot = exportFullWorkspaceJson();
      const json = JSON.stringify(snapshot);
      const count = Object.values(allBundles).reduce(
        (sum, b) =>
          sum +
          b.products.length +
          b.invoices.length +
          b.purchases.length +
          b.parties.length +
          b.ledgerEntries.length +
          b.expenses.length +
          b.roznamcha.length +
          b.diary.length,
        0,
      );
      const rec: OfflineBackupRecord = {
        id: makeId('offbk'),
        label: label?.trim() || `Offline Vault ${todayIso()} ${new Date().toTimeString().slice(0, 5)}`,
        createdAt: new Date().toISOString(),
        recordCount: count,
        sizeBytes: json.length,
        json,
      };
      await saveOfflineBackup(rec);
      const list = await listOfflineBackups();
      setOfflineBackups(list);
      notify(`Saved offline backup (${count} records)`, 'success');
    },
    [allBundles, exportFullWorkspaceJson, notify],
  );

  const restoreLocalOfflineBackup = useCallback(
    (id: string, mode: 'merge' | 'replace') => {
      const found = offlineBackups.find((x) => x.id === id);
      if (!found) {
        notify('Offline backup entry not found', 'error');
        return;
      }
      try {
        importBackupJson(found.json, mode);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to restore offline backup', 'error');
      }
    },
    [offlineBackups, importBackupJson, notify],
  );

  const deleteLocalOfflineBackup = useCallback(
    async (id: string) => {
      await deleteOfflineBackup(id);
      const list = await listOfflineBackups();
      setOfflineBackups(list);
      notify('Offline backup removed', 'info');
    },
    [notify],
  );

  const setServerSession = useCallback(
    (token: string, nextUser: ServerUserInfo, biz: ServerBusinessInfo | null) => {
      setServerToken(token);
      setServerUser(nextUser);
      setServerBusiness(biz);
      setServerSyncError(null);
      setServerSyncState(biz?.status === 'approved' ? 'local' : 'local');
    },
    [],
  );

  const serverLogout = useCallback(() => {
    setServerToken(null);
    setServerUser(null);
    setServerBusiness(null);
    setServerDevices([]);
    setServerSyncState('local');
    setServerSyncError(null);
    notify('Signed out from username/password account', 'info');
  }, [notify]);

  // Keep latest state refs for async sync calls without tearing down listeners
  const activeBusinessRef = useRef(activeBusiness);
  const allBundlesRef = useRef(allBundles);
  useEffect(() => {
    activeBusinessRef.current = activeBusiness;
  }, [activeBusiness]);
  useEffect(() => {
    allBundlesRef.current = allBundles;
  }, [allBundles]);

  // Always queue active business edits locally in IndexedDB so offline changes sync when back online
  useEffect(() => {
    if (!hasHydratedQueueRef.current) return;
    if (suppressAutoPushRef.current) {
      suppressAutoPushRef.current = false;
      return;
    }
    const biz = activeBusinessRef.current;
    const bundle = allBundles[biz.id];
    if (!bundle) return;
    const timer = window.setTimeout(() => {
      void enqueueOfflineSync({
        id: `latest_${biz.id}`,
        businessId: biz.id,
        business: biz,
        bundle,
        deviceName: settings.deviceName,
        queuedAt: new Date().toISOString(),
      }).then(() =>
        getQueuedSyncItems().then((items) => setPendingSyncCount(items.length)),
      );
    }, 600);
    return () => window.clearTimeout(timer);
  }, [businesses, allBundles, settings.deviceName]);

  const syncWithServerNow = useCallback(
    async (direction: 'both' | 'push' | 'pull' = 'both') => {
      if (!serverToken || !serverUser) return;
      if (serverUser.role === 'developer' || serverBusiness?.status !== 'approved') return;
      if (!navigator.onLine) {
        setServerSyncState('local');
        setServerSyncError('Device is offline — changes are queued safely locally.');
        return;
      }
      if (serverSyncingRef.current) return;
      serverSyncingRef.current = true;
      setServerSyncState('syncing');
      setServerSyncError(null);

      try {
        const headers: HeadersInit = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverToken}`,
        };

        let mergedBundle: BusinessDataBundle | null = allBundlesRef.current[activeBusinessRef.current.id] || null;

        // Pull first so we merge remote changes before pushing (prevents offline devices from overwriting each other)
        if (direction === 'pull' || direction === 'both') {
          const pullRes = await apiFetchJson<{
            business?: ServerBusinessInfo;
            snapshot?: {business?: BusinessProfile | null; bundle?: BusinessDataBundle | null} | null;
            devices?: ServerDeviceInfo[];
          }>('/api/sync/pull', {headers}, settings.language);
          if (pullRes.status === 401) {
            throw new Error(
              settings.language === 'ur'
                ? 'سیشن ختم ہو گیا — براہ کرم دوبارہ سائن ان کریں۔'
                : 'Session expired — please sign in again.',
            );
          }
          if (!pullRes.ok) {
            throw new Error(pullRes.error || (settings.language === 'ur' ? 'سنک پل ناکام ہو گیا۔' : 'Sync pull failed.'));
          }
          if (pullRes.data.business) setServerBusiness(pullRes.data.business);
          if (Array.isArray(pullRes.data.devices)) setServerDevices(pullRes.data.devices);

          const remoteBundle = pullRes.data.snapshot?.bundle;
          if (remoteBundle && typeof remoteBundle === 'object') {
            const localId = activeBusinessRef.current.id;
            const localBundle = allBundlesRef.current[localId] || createEmptyBundle(localId);
            mergedBundle = mergeBundles(localBundle, remoteBundle);
            suppressAutoPushRef.current = true;
            setAllBundles((prev) => ({...prev, [localId]: mergedBundle!}));
          }
        }

        if (direction === 'push' || direction === 'both') {
          const biz = activeBusinessRef.current;
          const queued = await getQueuedSyncItems();
          const bundleToPush = mergedBundle || allBundlesRef.current[biz.id];
          const pushRes = await apiFetchJson<{devices?: ServerDeviceInfo[]}>(
            '/api/sync/push',
            {
              method: 'POST',
              headers,
              body: JSON.stringify({
                business: biz,
                bundle: bundleToPush,
                deviceId: settings.deviceId,
                deviceName: settings.deviceName,
              }),
            },
            settings.language,
          );
          if (!pushRes.ok) {
            throw new Error(pushRes.error || (settings.language === 'ur' ? 'سنک پش ناکام ہو گیا۔' : 'Sync push failed.'));
          }
          if (Array.isArray(pushRes.data.devices)) setServerDevices(pushRes.data.devices);
          for (const q of queued) {
            await clearQueuedSyncItem(q.id);
          }
          setPendingSyncCount(0);
        }

        setServerSyncState('synced');
        // Mirror freshly merged data back into local IPKbizpro folder (EXE/APK/linked PC folder)
        if (folderSyncMode === 'native_exe' || folderSyncMode === 'native_apk' || folderHandleRef.current) {
          const mirrorPayload = JSON.stringify({
            app: 'IPKbizpro',
            version: '1.0',
            exportedAt: new Date().toISOString(),
            businesses,
            allBundles: mergedBundle
              ? {...allBundlesRef.current, [activeBusinessRef.current.id]: mergedBundle}
              : allBundlesRef.current,
          });
          void writeLiveDataToFolder(mirrorPayload, folderHandleRef.current, false).then((res) => {
            if (res.ok) {
              setLastFolderSaveAt(new Date().toISOString());
              setFolderSyncError(null);
            }
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Server sync failed.';
        setServerSyncState('error');
        setServerSyncError(msg);
      } finally {
        serverSyncingRef.current = false;
      }
    },
    [serverToken, serverUser, serverBusiness?.status, settings.deviceId, settings.deviceName, folderSyncMode, businesses],
  );

  // Automatic multi-device sync triggers: login, reconnect, app reopen/focus, & Service Worker Background Sync
  useEffect(() => {
    if (!serverToken || !serverUser || serverUser.role === 'developer' || serverBusiness?.status !== 'approved') {
      return;
    }

    // Immediate sync upon login
    void syncWithServerNow('both');

    const handleReconnect = () => {
      if (navigator.onLine) void syncWithServerNow('both');
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void syncWithServerNow('both');
      }
    };
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'IPK_BACKGROUND_SYNC_TRIGGER' && navigator.onLine) {
        void syncWithServerNow('both');
      }
    };

    window.addEventListener('online', handleReconnect);
    window.addEventListener('focus', handleReconnect);
    document.addEventListener('visibilitychange', handleVisibility);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    return () => {
      window.removeEventListener('online', handleReconnect);
      window.removeEventListener('focus', handleReconnect);
      document.removeEventListener('visibilitychange', handleVisibility);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [serverToken, serverUser, serverBusiness?.status, syncWithServerNow]);

  // Debounced auto-push on local edits while logged into an approved business and online
  useEffect(() => {
    if (!serverToken || !serverUser || serverUser.role === 'developer' || serverBusiness?.status !== 'approved') {
      return;
    }
    if (suppressAutoPushRef.current) return;
    if (!navigator.onLine) return;
    const t = window.setTimeout(() => {
      void syncWithServerNow('push');
    }, 2000);
    return () => window.clearTimeout(t);
  }, [allBundles, businesses, serverToken, serverUser, serverBusiness?.status, syncWithServerNow]);

  // Restore saved browser folder handle on mount
  useEffect(() => {
    if (folderSyncMode !== 'browser_folder') return;
    void getStoredDirectoryHandle().then((h) => {
      if (h) {
        folderHandleRef.current = h;
        setLinkedFolderName(h.name);
      }
    });
  }, [folderSyncMode]);

  const saveToLocalFolderNow = useCallback(
    async (interactive = true) => {
      const jsonText = JSON.stringify(exportFullWorkspaceJson());
      const res = await writeLiveDataToFolder(jsonText, folderHandleRef.current, interactive);
      if (res.ok) {
        setLastFolderSaveAt(new Date().toISOString());
        setFolderSyncError(null);
        if (interactive) notify(`Saved data to ${res.label}`, 'success');
      } else if (res.error) {
        setFolderSyncError(res.error);
        if (interactive) notify(res.error, 'error');
      }
    },
    [exportFullWorkspaceJson, notify],
  );

  const linkLocalFolder = useCallback(async () => {
    if (folderSyncMode === 'native_exe' || folderSyncMode === 'native_apk') {
      await saveToLocalFolderNow(true);
      return;
    }
    try {
      const {handle, name} = await pickBrowserFolder();
      folderHandleRef.current = handle;
      setLinkedFolderName(name);
      setFolderSyncError(null);
      const res = await writeLiveDataToFolder(JSON.stringify(exportFullWorkspaceJson()), handle, true);
      if (res.ok) {
        setLastFolderSaveAt(new Date().toISOString());
        notify(`Folder "${name}" linked — auto-saving IPKbizpro_LiveData.json`, 'success');
      } else if (res.error) {
        setFolderSyncError(res.error);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Could not link local folder.';
      setFolderSyncError(msg);
      notify(msg, 'error');
    }
  }, [folderSyncMode, exportFullWorkspaceJson, saveToLocalFolderNow, notify]);

  const unlinkLocalFolder = useCallback(async () => {
    folderHandleRef.current = null;
    await clearStoredDirectoryHandle();
    setLinkedFolderName(getNativeFolderLabel());
    setFolderSyncError(null);
    notify('Local folder disconnected', 'info');
  }, [notify]);

  const loadFromLocalFolderNow = useCallback(async () => {
    const res = await readLiveDataFromFolder(folderHandleRef.current, true);
    if (!res.ok || !res.content) {
      const msg = res.error || 'No IPKbizpro_LiveData.json found in that folder yet.';
      setFolderSyncError(msg);
      notify(msg, 'error');
      return;
    }
    try {
      importBackupJson(res.content, 'merge');
      setFolderSyncError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not read folder backup JSON.';
      setFolderSyncError(msg);
      notify(msg, 'error');
    }
  }, [importBackupJson, notify]);

  // Debounced auto-save to local IPKbizpro folder whenever data changes (EXE / APK / linked PC folder)
  useEffect(() => {
    if (!hasHydratedQueueRef.current) return;
    if (folderSyncMode !== 'native_exe' && folderSyncMode !== 'native_apk' && !folderHandleRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      void saveToLocalFolderNow(false);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [allBundles, businesses, folderSyncMode, linkedFolderName, saveToLocalFolderNow]);

  const runBackupNow = useCallback(
    async (kind: 'rolling_auto' | 'manual', label?: string) => {
      const snapshot = exportFullWorkspaceJson();
      const jsonStr = JSON.stringify(snapshot);
      const count =
        data.products.length +
        data.invoices.length +
        data.purchases.length +
        data.parties.length +
        data.ledgerEntries.length +
        data.expenses.length +
        data.roznamcha.length +
        data.diary.length;
      const now = new Date().toISOString();
      const slotId = kind === 'rolling_auto' ? 'rolling_auto' : makeId('bk');
      const meta: BackupSlotMeta = {
        id: slotId,
        kind,
        label: label || (kind === 'rolling_auto' ? '8-Hour Rolling Auto-Backup' : `Manual Backup ${todayIso()}`),
        updatedAt: now,
        recordCount: count,
        sizeBytes: jsonStr.length,
        deviceName: settings.deviceName,
      };

      if (kind === 'rolling_auto') {
        // Single-file rolling overwrite (never creates duplicate backup files)
        safeWriteJson(STORAGE_AUTO_BACKUP, {meta, snapshot});
        setRollingBackupMeta(meta);
        setSettings((prev) => ({...prev, lastAutoBackupAt: now}));
      } else {
        const nextList = [meta, ...manualBackupsMeta].slice(0, 10);
        setManualBackupsMeta(nextList);
        safeWriteJson(STORAGE_MANUAL_BACKUPS, nextList);
      }

      if (user && jsonStr.length < 750_000) {
        try {
          const createdAt = kind === 'rolling_auto' && rollingBackupMeta?.updatedAt ? rollingBackupMeta.updatedAt : now;
          await setDoc(doc(db, 'businesses', activeBusiness.id, 'backups', slotId), {
            id: slotId,
            ownerId: user.uid,
            businessId: activeBusiness.id,
            kind,
            deviceName: settings.deviceName.slice(0, 100),
            recordCount: count,
            snapshotJson: jsonStr,
            createdAt,
            updatedAt: now,
          });
        } catch (err) {
          console.warn('Cloud backup slot sync deferred:', err);
        }
      }
      if (kind === 'manual') notify('Manual backup saved', 'success');
    },
    [activeBusiness.id, data, exportFullWorkspaceJson, manualBackupsMeta, settings.deviceName, user, notify],
  );

  // 8-hour single-file rolling auto-backup scheduler
  useEffect(() => {
    if (!settings.autoBackupEnabled) return;
    const check = () => {
      const last = settings.lastAutoBackupAt ? new Date(settings.lastAutoBackupAt).getTime() : 0;
      if (Date.now() - last >= EIGHT_HOURS_MS) {
        void runBackupNow('rolling_auto');
      }
    };
    const t0 = window.setTimeout(check, 6000);
    const interval = window.setInterval(check, 15 * 60 * 1000);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(interval);
    };
  }, [settings.autoBackupEnabled, settings.lastAutoBackupAt, runBackupNow]);

  const exportBusinessLanPacket = useCallback(() => {
    return JSON.stringify({
      packet: 'IPKbizpro-LAN-Sync',
      exportedAt: new Date().toISOString(),
      business: activeBusiness,
      bundle: data,
    });
  }, [activeBusiness, data]);

  const importLanPacket = useCallback(
    (jsonStr: string) => {
      const parsed = JSON.parse(jsonStr) as {business?: BusinessProfile; bundle?: BusinessDataBundle};
      if (!parsed.business || !parsed.bundle) throw new Error('Invalid LAN sync packet');
      setBusinesses((prev) => {
        const exists = prev.some((b) => b.id === parsed.business!.id);
        return exists ? prev.map((b) => (b.id === parsed.business!.id ? parsed.business! : b)) : [...prev, parsed.business!];
      });
      setAllBundles((prev) => ({...prev, [parsed.business!.id]: parsed.bundle!}));
      notify(`Merged LAN sync packet for ${parsed.business.name}`, 'success');
    },
    [notify],
  );

  const loginWithGoogle = useCallback(async () => {
    try {
      await signInWithGoogle();
      notify(
        settings.language === 'ur'
          ? 'گوگل سے سائن ان ہو گیا — کلاؤڈ سنک فعال ہے'
          : 'Signed in with Google — Cloud sync enabled',
        'success',
      );
    } catch (err) {
      notify(formatGoogleAuthError(err, settings.language), 'error');
    }
  }, [notify, settings.language]);

  const logout = useCallback(async () => {
    await signOutUser();
    notify('Signed out — Working in Local Offline Mode', 'info');
  }, [notify]);

  const pushAllLocalToCloud = useCallback(async () => {
    if (!user) return;
    setSyncState('syncing');
    try {
      await syncBusinessDoc(activeBusiness);
      const existingCheck = await getDocs(
        query(collection(db, 'businesses', activeBusiness.id, 'records'), where('ownerId', '==', user.uid), limit(1)),
      );
      void existingCheck;
      const syncList = <T extends {id: string}>(type: string, items: T[], immutable = false) =>
        Promise.all(items.slice(0, 100).map((it) => syncRecordDoc(activeBusiness.id, type, it.id, it, immutable)));
      await syncList('products', data.products);
      await syncList('parties', data.parties);
      await syncList('invoices', data.invoices);
      await syncList('purchases', data.purchases);
      await syncList('ledgerEntries', data.ledgerEntries);
      await syncList('expenses', data.expenses);
      await syncList('roznamcha', data.roznamcha);
      await syncList('diary', data.diary);
      await syncList('accounts', data.accounts);
      setSyncState('synced');
      notify('All local data synced to Cloud', 'success');
    } catch (err) {
      setSyncState('error');
      notify(err instanceof Error ? err.message : 'Cloud sync error', 'error');
    }
  }, [user, activeBusiness, data, syncBusinessDoc, syncRecordDoc, notify]);

  const value: ERPContextValue = {
    activeModule,
    setActiveModule,
    navFocus,
    navigateTo,
    clearNavFocus,
    globalSearch,
    setGlobalSearch,
    toast,
    notify,
    isLocked,
    setIsLocked,
    user,
    authReady,
    syncState,
    lastSyncError,
    loginWithGoogle,
    logout,
    pushAllLocalToCloud,
    settings,
    updateSettings,
    businesses,
    activeBusiness,
    activeStaff,
    permissions,
    switchBusiness,
    addBusiness,
    updateBusiness,
    data,
    allBundles,
    upsertProduct,
    adjustProductStock,
    transferStockBetweenBusinesses,
    mergeCategories,
    addCategory,
    createRestockOrder,
    receiveRestockOrder,
    recordInvoice,
    recordPurchase,
    upsertParty,
    addLedgerEntry,
    upsertAccount,
    recordCashTransaction,
    addExpense,
    updateExpense,
    saveRoznamchaDay,
    upsertDiaryNote,
    upsertStaff,
    softDelete,
    restoreFromTrash,
    permanentlyDeleteTrash,
    logAudit,
    addEscrowEntry,
    removeEscrowEntry,
    rollingBackupMeta,
    manualBackupsMeta,
    runBackupNow,
    exportFullWorkspaceJson,
    restoreFullWorkspaceJson,
    previewBackupJson,
    importBackupJson,
    exportBusinessLanPacket,
    importLanPacket,
    offlineBackups,
    saveLocalOfflineBackup,
    restoreLocalOfflineBackup,
    deleteLocalOfflineBackup,
    serverToken,
    serverUser,
    serverBusiness,
    serverDevices,
    serverSyncState,
    serverSyncError,
    pendingSyncCount,
    setServerSession,
    serverLogout,
    syncWithServerNow,
    folderSyncMode,
    linkedFolderName,
    lastFolderSaveAt,
    folderSyncError,
    linkLocalFolder,
    unlinkLocalFolder,
    saveToLocalFolderNow,
    loadFromLocalFolderNow,
  };

  return <ERPContext.Provider value={value}>{children}</ERPContext.Provider>;
};

export function useERP() {
  const ctx = useContext(ERPContext);
  if (!ctx) throw new Error('useERP must be used within ERPProvider');
  return ctx;
}
