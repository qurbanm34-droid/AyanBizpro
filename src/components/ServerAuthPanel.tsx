import React, {useCallback, useEffect, useState} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {
  Building2,
  CheckCircle2,
  Copy,
  Globe,
  Info,
  KeyRound,
  Link2,
  LogOut,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  WifiOff,
  QrCode,
  X,
} from 'lucide-react';
import {useERP, type ServerBusinessInfo, type ServerUserInfo} from '../store/ERPContext';
import type {StaffRole} from '../types/erp';
import {
  PERMISSION_KEYS,
  PERMISSION_LABELS,
  ROLE_PERMISSIONS,
  resolveEffectivePermissions,
  type PermissionKey,
  type RolePermissions,
} from '../config/permissions';
import {apiFetchJson, getApiBase, isStandaloneOfflineShell, setApiBase} from '../utils/api';

interface AuthStatus {
  developerClaimed: boolean;
  envDevConfigured: boolean;
  businessCount: number;
}

interface DevBusinessRow extends ServerBusinessInfo {
  adminUsername: string;
  userCount: number;
  connectedDevices: number;
  lastSyncAt: string | null;
}

interface AdminUserRow extends ServerUserInfo {
  active: boolean;
  createdAt?: string;
}

const STAFF_ROLES: StaffRole[] = ['Manager', 'Salesperson', 'Stock Manager', 'Accountant'];

interface ServerAuthPanelProps {
  defaultTab?: 'login' | 'join' | 'register' | 'setup';
  hideGuide?: boolean;
}

export const ServerAuthPanel: React.FC<ServerAuthPanelProps> = ({defaultTab = 'login', hideGuide = false}) => {
  const {
    settings,
    updateSettings,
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
    notify,
  } = useERP();
  const isUr = settings.language === 'ur';

  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [authTab, setAuthTab] = useState<'login' | 'join' | 'register' | 'setup'>(() => {
    try {
      if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('joinCode')) {
        return 'join';
      }
    } catch {
      // ignore
    }
    return defaultTab;
  });
  const [qrScanOpen, setQrScanOpen] = useState(false);
  const [qrScanError, setQrScanError] = useState<string | null>(null);
  const qrVideoRef = React.useRef<HTMLVideoElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBase());
  const [showServerUrl, setShowServerUrl] = useState(() => isStandaloneOfflineShell() || Boolean(getApiBase()));
  const [serverReachable, setServerReachable] = useState<boolean | null>(null);
  const lang: 'en' | 'ur' = isUr ? 'ur' : 'en';

  // Join existing business with Link Code (mobile / laptop linking)
  const [joinCode, setJoinCode] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        return (new URLSearchParams(window.location.search).get('joinCode') || '').toUpperCase();
      }
    } catch {
      // ignore
    }
    return '';
  });
  const [joinDisplayName, setJoinDisplayName] = useState('');
  const [joinDeviceName, setJoinDeviceName] = useState(settings.deviceName || '');
  const [joinUsername, setJoinUsername] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [showQr, setShowQr] = useState(false);

  // Login form
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');

  // Developer setup form
  const [setupUser, setSetupUser] = useState('');
  const [setupDisplay, setSetupDisplay] = useState('Developer Admin');
  const [setupPass, setSetupPass] = useState('');

  // Register business form
  const [regBizName, setRegBizName] = useState('');
  const [regOwner, setRegOwner] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regUser, setRegUser] = useState('');
  const [regPass, setRegPass] = useState('');

  // Developer console state
  const [devBusinesses, setDevBusinesses] = useState<DevBusinessRow[]>([]);
  const [newBizName, setNewBizName] = useState('');
  const [newBizOwner, setNewBizOwner] = useState('');
  const [newBizPhone, setNewBizPhone] = useState('');
  const [newBizAdminUser, setNewBizAdminUser] = useState('');
  const [newBizAdminPass, setNewBizAdminPass] = useState('');
  const [newBizMaxUsers, setNewBizMaxUsers] = useState(10);
  const [devSelectedBizId, setDevSelectedBizId] = useState<string | null>(null);
  const [devBizUsers, setDevBizUsers] = useState<AdminUserRow[]>([]);

  // Admin staff manager state
  const [adminUsers, setAdminUsers] = useState<AdminUserRow[]>([]);
  const [staffUser, setStaffUser] = useState('');
  const [staffDisplay, setStaffDisplay] = useState('');
  const [staffPass, setStaffPass] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('Salesperson');
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPassDraft, setResetPassDraft] = useState('');
  const [permTargetId, setPermTargetId] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    const res = await apiFetchJson<AuthStatus>('/api/auth/status', undefined, lang);
    if (!res.ok) {
      setServerReachable(false);
      if (res.nonJson) setShowServerUrl(true);
      return;
    }
    setServerReachable(true);
    setStatus(res.data);
    if (!res.data.developerClaimed) {
      setAuthTab((prev) => (prev === 'register' || prev === 'join' ? prev : 'setup'));
    }
  }, [lang]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // Helper: extract joinCode & optional server URL from pasted URL or plain code
  const applyJoinInput = useCallback(
    (raw: string) => {
      const trimmed = raw.trim();
      if (/^https?:\/\//i.test(trimmed) || trimmed.includes('joinCode=')) {
        try {
          const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://x.local/?${trimmed.replace(/^\?/, '')}`);
          const code = (parsed.searchParams.get('joinCode') || '').trim().toUpperCase();
          if (code) setJoinCode(code);
          if (/^https?:\/\//i.test(trimmed) && parsed.origin && parsed.origin !== 'https://x.local') {
            setApiBase(parsed.origin);
            setServerUrlInput(parsed.origin);
            setServerReachable(null);
            notify(
              isUr ? `لنک کوڈ اور سرور URL خودکار سیٹ ہو گئے: ${code}` : `Auto-detected Link Code & Server URL: ${code}`,
              'success',
            );
          }
          return true;
        } catch {
          // fall through to plain uppercase code
        }
      }
      setJoinCode(trimmed.toUpperCase());
      return false;
    },
    [isUr, notify],
  );

  // Camera QR Scanner (works on Android Chrome / Edge / supporting mobile & desktop browsers)
  useEffect(() => {
    if (!qrScanOpen) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;
    setQrScanError(null);

    const start = async () => {
      const DetectorCtor = (window as unknown as {BarcodeDetector?: new (opts?: {formats?: string[]}) => {detect: (src: HTMLVideoElement) => Promise<{rawValue?: string}[]>}}).BarcodeDetector;
      if (!navigator.mediaDevices?.getUserMedia) {
        setQrScanError(
          isUr
            ? 'کیمرہ دستیاب نہیں ہے۔ براہ کرم لنک کوڈ یا مکمل لنک اوپر پیسٹ کریں۔'
            : 'Camera not available. Please paste the Link Code or full Join Link URL.',
        );
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}});
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (qrVideoRef.current) {
          qrVideoRef.current.srcObject = stream;
          await qrVideoRef.current.play().catch(() => {});
        }
        if (!DetectorCtor) {
          setQrScanError(
            isUr
              ? 'اس براؤزر میں خودکار QR اسکین سپورٹ نہیں ہے۔ فون کیمرہ سے اسکین کر کے لنک کھولیں یا کوڈ پیسٹ کریں۔'
              : 'Live QR scan is not supported in this browser. Scan with your phone camera app to open the link, or paste the Link Code.',
          );
          return;
        }
        const detector = new DetectorCtor({formats: ['qr_code']});
        const tick = async () => {
          if (cancelled || !qrVideoRef.current) return;
          try {
            const codes = await detector.detect(qrVideoRef.current);
            const val = codes?.[0]?.rawValue;
            if (val) {
              applyJoinInput(val);
              setQrScanOpen(false);
              return;
            }
          } catch {
            // keep scanning
          }
          timerId = window.setTimeout(() => void tick(), 250);
        };
        void tick();
      } catch {
        setQrScanError(
          isUr
            ? 'کیمرہ کھولنے کی اجازت نہیں ملی۔ براہ کرم لنک کوڈ دستی درج کریں۔'
            : 'Camera permission denied. Please enter the Link Code manually.',
        );
      }
    };
    void start();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [qrScanOpen, applyJoinInput, isUr]);

  const handleSaveServerUrl = async () => {
    const clean = serverUrlInput.trim().replace(/\/+$/, '');
    if (clean && !/^https?:\/\//i.test(clean)) {
      setErrorMsg(
        isUr
          ? 'سرور URL https:// یا http:// سے شروع ہونا چاہیے۔'
          : 'Server URL must start with https:// or http://',
      );
      return;
    }
    setApiBase(clean);
    setServerUrlInput(clean);
    setErrorMsg(null);
    setSuccessMsg(null);
    const res = await apiFetchJson<AuthStatus>('/api/auth/status', undefined, lang);
    if (res.ok) {
      setServerReachable(true);
      setStatus(res.data);
      setSuccessMsg(
        isUr
          ? 'لائیو سنک سرور سے رابطہ کامیاب ہو گیا۔'
          : 'Connected to live sync server successfully.',
      );
    } else {
      setServerReachable(false);
      setShowServerUrl(true);
      setErrorMsg(res.error || (isUr ? 'سرور سے رابطہ نہیں ہو سکا۔' : 'Could not connect to server.'));
    }
  };

  const handleResetServerUrl = () => {
    setApiBase('');
    setServerUrlInput('');
    setErrorMsg(null);
    setSuccessMsg(null);
    void loadStatus();
  };

  const loadDevBusinesses = useCallback(async () => {
    if (!serverToken || serverUser?.role !== 'developer') return;
    const res = await apiFetchJson<{businesses: DevBusinessRow[]}>(
      '/api/dev/businesses',
      {headers: {Authorization: `Bearer ${serverToken}`}},
      lang,
    );
    if (res.ok) {
      setDevBusinesses(res.data.businesses || []);
    }
  }, [serverToken, serverUser?.role, lang]);

  const loadDevBizUsers = useCallback(
    async (businessId: string) => {
      if (!serverToken || serverUser?.role !== 'developer') return;
      const res = await apiFetchJson<{users: AdminUserRow[]}>(
        `/api/admin/users?businessId=${encodeURIComponent(businessId)}`,
        {headers: {Authorization: `Bearer ${serverToken}`}},
        lang,
      );
      if (res.ok) {
        setDevBizUsers(res.data.users || []);
      }
    },
    [serverToken, serverUser?.role, lang],
  );

  const handleDevToggleUserActive = async (row: AdminUserRow) => {
    if (!serverToken || !devSelectedBizId) return;
    const res = await apiFetchJson(
      `/api/admin/users/${row.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverToken}`,
        },
        body: JSON.stringify({active: !row.active}),
      },
      lang,
    );
    if (res.ok) {
      notify(
        row.active
          ? isUr
            ? `صارف "${row.username}" کو بلاک کر دیا گیا`
            : `User "${row.username}" denied (disabled)`
          : isUr
            ? `صارف "${row.username}" کو اجازت دے دی گئی`
            : `User "${row.username}" allowed (enabled)`,
        'info',
      );
      await loadDevBizUsers(devSelectedBizId);
    } else {
      notify(res.error || (isUr ? 'صارف کی اجازت تبدیل نہیں ہو سکی' : 'Could not update user access'), 'error');
    }
  };

  const loadAdminUsers = useCallback(async () => {
    if (!serverToken || serverUser?.role !== 'admin') return;
    const res = await apiFetchJson<{users: AdminUserRow[]}>(
      '/api/admin/users',
      {headers: {Authorization: `Bearer ${serverToken}`}},
      lang,
    );
    if (res.ok) {
      setAdminUsers(res.data.users || []);
    }
  }, [serverToken, serverUser?.role, lang]);

  useEffect(() => {
    if (serverUser?.role === 'developer') void loadDevBusinesses();
    if (serverUser?.role === 'admin') void loadAdminUsers();
  }, [serverUser?.role, loadDevBusinesses, loadAdminUsers]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetchJson<{
        token?: string;
        user?: ServerUserInfo;
        business?: ServerBusinessInfo | null;
        error?: string;
      }>(
        '/api/auth/login',
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({username: loginUser, password: loginPass}),
        },
        lang,
      );
      if (res.nonJson) setShowServerUrl(true);
      if (!res.ok || !res.data.token || !res.data.user) {
        throw new Error(res.error || (isUr ? 'غلط یوزرنیم یا پاس ورڈ۔' : 'Invalid credentials.'));
      }
      setServerSession(res.data.token, res.data.user, res.data.business || null);
      setLoginPass('');
      notify(
        isUr
          ? `${res.data.user.username} (${res.data.user.role}) کے طور پر سائن ان ہو گیا`
          : `Signed in as ${res.data.user.username} (${res.data.user.role})`,
        'success',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isUr ? 'لاگ ان ناکام ہو گیا۔' : 'Login failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeveloperSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetchJson<{
        token?: string;
        user?: ServerUserInfo;
        error?: string;
      }>(
        '/api/auth/setup-developer',
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            username: setupUser,
            displayName: setupDisplay,
            password: setupPass,
          }),
        },
        lang,
      );
      if (res.nonJson) setShowServerUrl(true);
      if (!res.ok || !res.data.token || !res.data.user) {
        throw new Error(res.error || (isUr ? 'ڈویلپر اکاؤنٹ نہیں بن سکا۔' : 'Could not claim Developer account.'));
      }
      setServerSession(res.data.token, res.data.user, null);
      setSetupPass('');
      void loadStatus();
      notify(isUr ? 'ڈویلپر اکاؤنٹ کامیابی سے بن گیا' : 'Developer account claimed successfully', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isUr ? 'سیٹ اپ ناکام ہو گیا۔' : 'Setup failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetchJson<{message?: string; error?: string}>(
        '/api/auth/register-business',
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            businessName: regBizName,
            ownerName: regOwner,
            phone: regPhone,
            username: regUser,
            password: regPass,
          }),
        },
        lang,
      );
      if (res.nonJson) setShowServerUrl(true);
      if (!res.ok) throw new Error(res.error || (isUr ? 'رجسٹریشن ناکام ہو گئی۔' : 'Registration failed.'));
      setSuccessMsg(
        isUr
          ? 'کاروباری اکاؤنٹ کی درخواست جمع ہو گئی! ڈویلپر کی منظوری کے بعد سائن ان کریں۔'
          : res.data.message || 'Business request submitted! Waiting for Developer approval.',
      );
      setRegBizName('');
      setRegOwner('');
      setRegPhone('');
      setRegUser('');
      setRegPass('');
      setAuthTab('login');
      void loadStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isUr ? 'رجسٹریشن ناکام ہو گئی۔' : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDevCreateBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverToken) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetchJson<{error?: string}>(
        '/api/dev/businesses',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${serverToken}`,
          },
          body: JSON.stringify({
            name: newBizName,
            ownerName: newBizOwner,
            phone: newBizPhone,
            username: newBizAdminUser,
            password: newBizAdminPass,
            maxUsers: newBizMaxUsers,
          }),
        },
        lang,
      );
      if (!res.ok) throw new Error(res.error || (isUr ? 'کاروبار نہیں بن سکا۔' : 'Failed to create business.'));
      setNewBizName('');
      setNewBizOwner('');
      setNewBizPhone('');
      setNewBizAdminUser('');
      setNewBizAdminPass('');
      notify(isUr ? 'منظور شدہ کاروبار اور ایڈمن بن گیا' : 'Approved business & admin created', 'success');
      await loadDevBusinesses();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isUr ? 'بنانے میں خرابی۔' : 'Create failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDevSetStatus = async (bizId: string, nextStatus: 'approved' | 'pending' | 'suspended', maxUsers?: number) => {
    if (!serverToken) return;
    try {
      const res = await apiFetchJson(
        `/api/dev/businesses/${bizId}/status`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${serverToken}`,
          },
          body: JSON.stringify({status: nextStatus, maxUsers}),
        },
        lang,
      );
      if (!res.ok) throw new Error(res.error || 'Update failed.');
      notify(isUr ? `کاروبار کی حالت تبدیل ہو گئی: ${nextStatus}` : `Business marked ${nextStatus}`, 'success');
      await loadDevBusinesses();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Status update failed', 'error');
    }
  };

  const handleAdminCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverToken) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetchJson<{error?: string}>(
        '/api/admin/users',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${serverToken}`,
          },
          body: JSON.stringify({
            username: staffUser,
            displayName: staffDisplay,
            password: staffPass,
            staffRole,
          }),
        },
        lang,
      );
      if (!res.ok) throw new Error(res.error || (isUr ? 'صارف نہیں بن سکا۔' : 'Failed to create user.'));
      setStaffUser('');
      setStaffDisplay('');
      setStaffPass('');
      notify(isUr ? 'اسٹاف اکاؤنٹ لنک ہو گیا' : 'Staff account connected', 'success');
      await loadAdminUsers();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isUr ? 'صارف بنانے میں خرابی۔' : 'Create user failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminToggleActive = async (row: AdminUserRow) => {
    if (!serverToken) return;
    const res = await apiFetchJson(
      `/api/admin/users/${row.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverToken}`,
        },
        body: JSON.stringify({active: !row.active}),
      },
      lang,
    );
    if (res.ok) {
      notify(
        row.active
          ? isUr
            ? 'صارف بلاک کر دیا گیا'
            : 'User disabled'
          : isUr
            ? 'صارف فعال کر دیا گیا'
            : 'User enabled',
        'info',
      );
      await loadAdminUsers();
    } else {
      notify(res.error || (isUr ? 'تبدیلی محفوظ نہیں ہو سکی' : 'Update failed'), 'error');
    }
  };

  const handleAdminRoleChange = async (row: AdminUserRow, nextRole: StaffRole) => {
    if (!serverToken) return;
    const res = await apiFetchJson(
      `/api/admin/users/${row.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverToken}`,
        },
        body: JSON.stringify({staffRole: nextRole}),
      },
      lang,
    );
    if (res.ok) {
      notify(isUr ? 'رول تبدیل ہو گیا' : 'Role updated', 'success');
      await loadAdminUsers();
    }
  };

  const handleToggleUserPermission = async (row: AdminUserRow, key: PermissionKey) => {
    if (!serverToken) return;
    const effective = resolveEffectivePermissions(row.staffRole, row.role, row.permissions);
    const nextVal = !effective[key];
    const nextOverrides: Partial<RolePermissions> = {
      ...(row.permissions || {}),
      [key]: nextVal,
    };
    const res = await apiFetchJson(
      `/api/admin/users/${row.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverToken}`,
        },
        body: JSON.stringify({permissions: nextOverrides}),
      },
      lang,
    );
    if (res.ok) {
      notify(
        isUr
          ? `${PERMISSION_LABELS[key].ur}: ${nextVal ? 'اجازت دی گئی' : 'بند کی گئی'}`
          : `${PERMISSION_LABELS[key].en}: ${nextVal ? 'Allowed' : 'Denied'}`,
        nextVal ? 'success' : 'info',
      );
      await loadAdminUsers();
    } else {
      notify(res.error || (isUr ? 'اجازت محفوظ نہیں ہو سکی' : 'Could not update permission'), 'error');
    }
  };

  const handleResetUserPermissions = async (row: AdminUserRow) => {
    if (!serverToken) return;
    const base = ROLE_PERMISSIONS[row.staffRole] || ROLE_PERMISSIONS.Salesperson;
    const res = await apiFetchJson(
      `/api/admin/users/${row.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverToken}`,
        },
        body: JSON.stringify({permissions: base}),
      },
      lang,
    );
    if (res.ok) {
      notify(isUr ? 'رول کی ڈیفالٹ اجازتیں بحال ہو گئیں' : 'Reset permissions to role defaults', 'success');
      await loadAdminUsers();
    }
  };

  const handleAdminResetPassword = async (userId: string) => {
    if (!serverToken || resetPassDraft.length < 6) {
      notify(isUr ? 'نیا پاس ورڈ کم از کم 6 حروف کا ہو' : 'New password must be at least 6 characters', 'error');
      return;
    }
    const res = await apiFetchJson(
      `/api/admin/users/${userId}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverToken}`,
        },
        body: JSON.stringify({password: resetPassDraft}),
      },
      lang,
    );
    if (res.ok) {
      setResetTargetId(null);
      setResetPassDraft('');
      notify(isUr ? 'پاس ورڈ تبدیل ہو گیا' : 'Password updated', 'success');
    } else {
      notify(res.error || (isUr ? 'پاس ورڈ تبدیل نہیں ہو سکا' : 'Password update failed'), 'error');
    }
  };

  const handleAdminDeleteUser = async (userId: string) => {
    if (!serverToken) return;
    const res = await apiFetchJson(
      `/api/admin/users/${userId}`,
      {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${serverToken}`},
      },
      lang,
    );
    if (res.ok) {
      notify(isUr ? 'صارف ہٹا دیا گیا' : 'Staff account removed', 'info');
      await loadAdminUsers();
    } else {
      notify(res.error || (isUr ? 'صارف ہٹایا نہیں جا سکا' : 'Could not remove account'), 'error');
    }
  };

  const handleJoinBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const cleanDevice = joinDeviceName.trim() || settings.deviceName || 'Linked Device';
      const res = await apiFetchJson<{
        token?: string;
        user?: ServerUserInfo;
        business?: ServerBusinessInfo | null;
        error?: string;
      }>(
        '/api/auth/join-business',
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            joinCode: joinCode.trim().toUpperCase(),
            displayName: joinDisplayName.trim(),
            deviceName: cleanDevice,
            deviceId: settings.deviceId,
            username: joinUsername.trim(),
            password: joinPassword,
          }),
        },
        lang,
      );
      if (res.nonJson) setShowServerUrl(true);
      if (!res.ok || !res.data.token || !res.data.user) {
        throw new Error(res.error || (isUr ? 'ڈیوائس لنک نہیں ہو سکی' : 'Could not link device.'));
      }
      updateSettings({deviceName: cleanDevice});
      setServerSession(res.data.token, res.data.user, res.data.business || null);
      setJoinPassword('');
      notify(
        isUr
          ? `یہ ڈیوائس (${cleanDevice}) کامیابی سے لنک ہو گئی`
          : `Device "${cleanDevice}" linked to ${res.data.business?.name || 'business'}`,
        'success',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isUr ? 'لنک کرنے میں خرابی' : 'Join failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateJoinCode = async () => {
    if (!serverToken) return;
    const res = await apiFetchJson<{business?: ServerBusinessInfo; joinCode?: string; error?: string}>(
      '/api/admin/business/regenerate-code',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serverToken}`,
        },
        body: JSON.stringify({}),
      },
      lang,
    );
    if (!res.ok || !res.data.business) {
      notify(res.error || (isUr ? 'کوڈ تبدیل نہیں ہو سکا' : 'Could not regenerate link code'), 'error');
      return;
    }
    if (serverUser) {
      setServerSession(serverToken, serverUser, res.data.business);
    }
    notify(isUr ? `نیا لنک کوڈ بن گیا: ${res.data.joinCode}` : `New link code: ${res.data.joinCode}`, 'success');
  };

  const copyText = (text: string, label: string) => {
    try {
      void navigator.clipboard?.writeText(text);
      notify(isUr ? `${label} کاپی ہو گیا` : `${label} copied`, 'success');
    } catch {
      notify(text, 'info');
    }
  };

  // Logged-out view
  if (!serverUser || !serverToken) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-teal-700" />
              {isUr ? 'لاگ ان، ڈویلپر کنٹرول اور ڈیوائس لنک' : 'Login, Developer Control & Multi-Device Linking'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isUr
                ? 'ڈویلپر اکاؤنٹ کی اجازت یا بلاک کرتا ہے ← مین صارف فون یا لیپ ٹاپ لنک کرتا ہے ← ہر انٹری پر صارف اور ڈیوائس کا نام درج ہوتا ہے۔'
                : 'Developer allows/blocks businesses & users → Main User links phones/laptops with a Link Code → every entry stamps User + Device Name.'}
            </p>
          </div>
          {pendingSyncCount > 0 && (
            <span className="inline-flex items-center gap-1 text-xs font-mono text-amber-700 dark:text-amber-400">
              <WifiOff className="w-3.5 h-3.5" /> {pendingSyncCount} {isUr ? 'آف لائن زیر التوا' : 'pending offline'}
            </span>
          )}
        </div>

        {/* Editable Device Name */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 px-3 py-2">
          <MonitorSmartphone className="w-4 h-4 text-teal-700 shrink-0" />
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            {isUr ? 'اس ڈیوائس کا نام:' : 'This Device Name:'}
          </span>
          <input
            type="text"
            value={settings.deviceName}
            onChange={(e) => {
              updateSettings({deviceName: e.target.value});
              setJoinDeviceName(e.target.value);
            }}
            placeholder={isUr ? 'مثلاً علی کا موبائل / کاؤنٹر لیپ ٹاپ' : 'e.g. Ali Phone / Counter Laptop'}
            className="flex-1 min-w-[160px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap rounded-lg bg-slate-100 dark:bg-slate-800 p-1 gap-1">
            <button
              type="button"
              onClick={() => {setAuthTab('login'); setErrorMsg(null); setSuccessMsg(null);}}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${authTab === 'login' ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-700 dark:text-slate-300'}`}
            >
              {isUr ? 'سائن ان' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => {setAuthTab('register'); setErrorMsg(null); setSuccessMsg(null);}}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${authTab === 'register' ? 'bg-slate-900 dark:bg-teal-700 text-white shadow-sm' : 'text-slate-700 dark:text-slate-300'}`}
            >
              {isUr ? 'سائن اپ (نیا کاروبار)' : 'Sign Up (New Business)'}
            </button>
            <button
              type="button"
              onClick={() => {setAuthTab('join'); setErrorMsg(null); setSuccessMsg(null);}}
              className={`inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${authTab === 'join' ? 'bg-teal-700 text-white shadow-sm' : 'text-teal-700 dark:text-teal-300'}`}
            >
              <Link2 className="w-3.5 h-3.5" />
              {isUr ? 'لنک کوڈ سے ڈیوائس جوڑیں' : 'Join with Link Code'}
            </button>
            {status && !status.developerClaimed && (
              <button
                type="button"
                onClick={() => {setAuthTab('setup'); setErrorMsg(null); setSuccessMsg(null);}}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${authTab === 'setup' ? 'bg-white dark:bg-slate-900 shadow-sm text-teal-700 dark:text-teal-400' : 'text-teal-700 dark:text-teal-400'}`}
              >
                {isUr ? 'ڈویلپر اکاؤنٹ بنائیں' : 'First-Run Developer Setup'}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowServerUrl((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Globe className="w-3.5 h-3.5 text-teal-700" />
            {isUr ? 'سرور URL' : 'Server URL'}
          </button>
        </div>

        {/* Clear Developer, Sign-Up & Multi-Device Guide */}
        {!hideGuide && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 p-3 text-[11px] leading-relaxed space-y-1.5">
          <p className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            {isUr ? 'سائن ان اور سائن اپ رہنمائی' : 'Quick Guide: Developer, Sign Up & Multi-Device Sync'}
          </p>
          <ul className="space-y-1 text-slate-600 dark:text-slate-400 list-disc ps-4">
            <li>
              <strong className="text-slate-800 dark:text-slate-200">{isUr ? 'ڈویلپر لاگ ان:' : 'Developer Login:'}</strong>{' '}
              {status?.envDevConfigured
                ? isUr
                  ? 'اس سرور پر ڈویلپر اکاؤنٹ سرور سیٹنگز میں پہلے سے موجود ہے۔ اپنا ڈویلپر یوزرنیم اور پاس ورڈ اوپر "سائن ان" ٹیب میں درج کریں۔'
                  : 'Developer credentials are configured on this server. Enter your DEV_ADMIN_USERNAME and DEV_ADMIN_PASSWORD in the Sign In tab.'
                : status && !status.developerClaimed
                  ? isUr
                    ? 'ابھی کوئی ڈویلپر اکاؤنٹ نہیں بنا۔ "ڈویلپر اکاؤنٹ بنائیں" ٹیب میں جا کر پہلی بار اپنا اکاؤنٹ بنائیں۔'
                    : 'No Developer account exists yet. Open First-Run Developer Setup to claim it.'
                  : isUr
                    ? 'اپنے ڈویلپر یوزرنیم اور پاس ورڈ کے ساتھ "سائن ان" ٹیب میں لاگ ان کریں۔'
                    : 'Sign in using your Developer username and password in the Sign In tab.'}
            </li>
            <li>
              <strong className="text-slate-800 dark:text-slate-200">{isUr ? 'نیا دکاندار (سائن اپ):' : 'New Shop Owner (Sign Up):'}</strong>{' '}
              {isUr
                ? '"سائن اپ (نیا کاروبار)" میں اپنی دکان کا نام، یوزرنیم اور پاس ورڈ درج کریں۔ ڈویلپر کے اجازت دینے کے بعد آپ دیگر فون اور لیپ ٹاپ کے لیے لنک کوڈ بنا سکیں گے۔'
                : 'Open Sign Up (New Business), enter your shop name, username, and password. After the Developer allows your account, you can share a Link Code or QR.'}
            </li>
            <li>
              <strong className="text-slate-800 dark:text-slate-200">{isUr ? 'اسٹاف / اضافی ڈیوائسز:' : 'Staff / Extra Devices:'}</strong>{' '}
              {isUr
                ? 'مین صارف سے لنک کوڈ لیں اور "لنک کوڈ سے ڈیوائس جوڑیں" استعمال کریں۔ آف لائن کی گئی ہر انٹری انٹرنیٹ آتے ہی خودکار طور پر سنک ہو جاتی ہے۔'
                : 'Use Join with Link Code from the Main Owner. All entries save offline first and sync automatically in real time once back online.'}
            </li>
          </ul>
        </div>
        )}

        {/* Collapsible Live Server URL (crucial for APK / EXE / Static Hosting) */}
        {showServerUrl && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/25 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                {isUr ? 'لائیو سنک سرور URL (APK / EXE کے لیے)' : 'Live Sync Server URL (for APK / EXE / Remote Sync)'}
              </p>
              {serverReachable !== null && (
                <span className={`text-[11px] font-semibold ${serverReachable ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`}>
                  {serverReachable
                    ? isUr
                      ? 'سرور متصل ہے'
                      : 'Server Connected'
                    : isUr
                      ? 'سرور نہیں ملا'
                      : 'Server Unreachable'}
                </span>
              )}
            </div>
            <p className="text-[11px] text-amber-800 dark:text-amber-300/90">
              {isUr
                ? 'اگر آپ موبائل APK یا کمپیوٹر EXE استعمال کر رہے ہیں تو ملٹی ڈیوائس لاگ ان اور ریئل ٹائم سنک کے لیے اپنے لائیو ویب سرور کا URL (https://...) درج کریں۔ خالی چھوڑنے پر موجودہ ڈومین استعمال ہوگا۔'
                : 'When running inside an Android APK or Windows EXE, enter your hosted web server URL (https://...) for multi-device login and real-time sync. Leave blank to use the current web domain.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="url"
                value={serverUrlInput}
                onChange={(e) => setServerUrlInput(e.target.value)}
                placeholder="https://your-live-server.example.com"
                className="flex-1 min-w-[200px] rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono"
              />
              <button
                type="button"
                onClick={() => void handleSaveServerUrl()}
                className="rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white"
              >
                {isUr ? 'محفوظ اور ٹیسٹ کریں' : 'Save & Test'}
              </button>
              {serverUrlInput && (
                <button
                  type="button"
                  onClick={handleResetServerUrl}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
                >
                  {isUr ? 'ری سیٹ' : 'Reset'}
                </button>
              )}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            {successMsg}
          </div>
        )}

        {authTab === 'join' && (
          <form onSubmit={handleJoinBusiness} className="space-y-3 rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/40 dark:bg-teal-950/20 p-4">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              {isUr
                ? 'PC کو موبائل سے یا موبائل کو موبائل سے جوڑیں: مین ڈیوائس سے لنک کوڈ یا QR اسکین کریں، یا پورا لنک URL پیسٹ کریں۔'
                : 'Link PC ↔ Mobile or Mobile ↔ Mobile: enter the Link Code, paste the full Join Link URL, or scan the QR code from the main device.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  required
                  value={joinCode}
                  onChange={(e) => applyJoinInput(e.target.value)}
                  placeholder={isUr ? 'لنک کوڈ یا URL (IPK-...)' : 'Link Code or URL (IPK-...)'}
                  className="flex-1 min-w-0 rounded-lg border border-teal-300 dark:border-teal-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={() => setQrScanOpen(true)}
                  title={isUr ? 'QR اسکین کریں' : 'Scan QR Code'}
                  className="inline-flex items-center justify-center rounded-lg bg-slate-900 hover:bg-slate-800 text-white px-2.5 shrink-0"
                >
                  <QrCode className="w-4 h-4" />
                </button>
              </div>
              <input
                type="text"
                required
                value={joinDisplayName}
                onChange={(e) => setJoinDisplayName(e.target.value)}
                placeholder={isUr ? 'آپ کا پورا نام (ہر انٹری پر)' : 'Your Name (shown on entries)'}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                value={joinDeviceName}
                onChange={(e) => setJoinDeviceName(e.target.value)}
                placeholder={isUr ? 'ڈیوائس کا نام (مثلاً احمد موبائل)' : 'Device Name (e.g. Ahmad Phone)'}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={joinUsername}
                onChange={(e) => setJoinUsername(e.target.value)}
                placeholder={isUr ? 'یوزرنیم (کم از کم 3 حروف)' : 'Username (3+ chars)'}
                autoComplete="username"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="password"
                required
                minLength={6}
                value={joinPassword}
                onChange={(e) => setJoinPassword(e.target.value)}
                placeholder={isUr ? 'پاس ورڈ (کم از کم 6 حروف)' : 'Password (6+ chars)'}
                autoComplete="new-password"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2 text-sm font-semibold text-white whitespace-nowrap"
              >
                {busy ? (isUr ? 'لنک ہو رہا ہے...' : 'Linking…') : isUr ? 'ڈیوائس لنک کریں' : 'Link This Device'}
              </button>
            </div>
            {qrScanOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
                <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-2xl">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold flex items-center gap-1.5">
                      <QrCode className="w-4 h-4 text-teal-700" />
                      {isUr ? 'ڈیوائس لنک QR اسکین کریں' : 'Scan Device Link QR'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQrScanOpen(false)}
                      className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="rounded-xl overflow-hidden bg-slate-950 aspect-square flex items-center justify-center">
                    <video ref={qrVideoRef} playsInline muted className="w-full h-full object-cover" />
                  </div>
                  {qrScanError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 text-center">{qrScanError}</p>
                  )}
                  <p className="text-[11px] text-slate-500 text-center">
                    {isUr
                      ? 'دوسرے موبائل یا کمپیوٹر کی Settings میں دکھائے گئے QR کوڈ کے سامنے کیمرہ رکھیں۔'
                      : 'Point camera at the Link QR shown in Settings on your PC or other phone.'}
                  </p>
                </div>
              </div>
            )}
          </form>
        )}

        {authTab === 'setup' && status && !status.developerClaimed && (
          <form onSubmit={handleDeveloperSetup} className="space-y-3 rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/50 dark:bg-teal-950/20 p-4">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              {isUr
                ? 'ابھی کوئی ڈویلپر اکاؤنٹ موجود نہیں ہے۔ نیچے پہلی بار اپنا سپر ایڈمن (ڈویلپر) یوزرنیم اور پاس ورڈ بنائیں۔'
                : 'No Developer account exists yet. Claim your one-time Super Admin login below (or configure DEV_ADMIN_USERNAME and DEV_ADMIN_PASSWORD in server secrets).'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={setupUser}
                onChange={(e) => setSetupUser(e.target.value)}
                placeholder={isUr ? 'ڈویلپر یوزرنیم (کم از کم 3 حروف)' : 'Developer username (3+ chars)'}
                autoComplete="username"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={setupDisplay}
                onChange={(e) => setSetupDisplay(e.target.value)}
                placeholder={isUr ? 'ظاہری نام' : 'Display name'}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="password"
                required
                minLength={6}
                value={setupPass}
                onChange={(e) => setSetupPass(e.target.value)}
                placeholder={isUr ? 'پاس ورڈ (کم از کم 6 حروف)' : 'Password (6+ chars)'}
                autoComplete="new-password"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white"
            >
              {busy ? (isUr ? 'تیار ہو رہا ہے...' : 'Creating…') : isUr ? 'ڈویلپر اکاؤنٹ بنائیں' : 'Claim Developer Account'}
            </button>
          </form>
        )}

        {authTab === 'login' && (
          <form onSubmit={handleLogin} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              required
              value={loginUser}
              onChange={(e) => setLoginUser(e.target.value)}
              placeholder={isUr ? 'یوزرنیم (ڈویلپر یا صارف)' : 'Username (Developer or User)'}
              autoComplete="username"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
            <input
              type="password"
              required
              value={loginPass}
              onChange={(e) => setLoginPass(e.target.value)}
              placeholder={isUr ? 'پاس ورڈ' : 'Password'}
              autoComplete="current-password"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2 text-sm font-semibold text-white whitespace-nowrap"
            >
              {busy ? (isUr ? 'سائن ان ہو رہا ہے...' : 'Signing in…') : isUr ? 'سائن ان' : 'Sign In'}
            </button>
          </form>
        )}

        {authTab === 'register' && (
          <form onSubmit={handleRegisterBusiness} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={regBizName}
                onChange={(e) => setRegBizName(e.target.value)}
                placeholder={isUr ? 'کاروبار / دکان کا نام' : 'Business / Shop Name'}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={regOwner}
                onChange={(e) => setRegOwner(e.target.value)}
                placeholder={isUr ? 'مالک کا نام' : 'Owner Name'}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={regPhone}
                onChange={(e) => setRegPhone(e.target.value)}
                placeholder={isUr ? 'فون نمبر (اختیاری)' : 'Phone (optional)'}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={regUser}
                onChange={(e) => setRegUser(e.target.value)}
                placeholder={isUr ? 'یوزرنیم (کم از کم 3 حروف)' : 'Admin Username (3+ chars)'}
                autoComplete="username"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="password"
                required
                minLength={6}
                value={regPass}
                onChange={(e) => setRegPass(e.target.value)}
                placeholder={isUr ? 'پاس ورڈ (کم از کم 6 حروف)' : 'Password (6+ chars)'}
                autoComplete="new-password"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-slate-900 dark:bg-teal-700 hover:opacity-90 disabled:opacity-60 px-4 py-2 text-sm font-semibold text-white whitespace-nowrap"
              >
                {busy
                  ? isUr
                    ? 'جمع ہو رہا ہے...'
                    : 'Submitting…'
                  : isUr
                    ? 'سائن اپ کریں (منظوری کے لیے)'
                    : 'Sign Up for Approval'}
              </button>
            </div>
          </form>
        )}

        <p className="text-[11px] text-slate-500">
          {isUr
            ? 'آپ کا ڈیٹا آف لائن بھی محفوظ رہتا ہے اور انٹرنیٹ آتے ہی خودکار طور پر باقی تمام ڈیوائسز سے سنک ہو جاتا ہے۔ تمام پاس ورڈز سرور پر محفوظ انداز میں انکرپٹ ہوتے ہیں۔'
            : 'All records stay saved offline first and sync automatically when online. Passwords are encrypted server-side with salted scrypt hashing.'}
        </p>
      </div>
    );
  }

  // Developer Super Admin Console
  if (serverUser.role === 'developer') {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              Developer Approval Console
            </h3>
            <p className="text-xs text-slate-500">
              Signed in as <strong className="text-slate-900 dark:text-slate-100">{serverUser.username}</strong> (Developer)
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void loadDevBusinesses()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            <button
              type="button"
              onClick={serverLogout}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleDevCreateBusiness} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5 bg-slate-50/60 dark:bg-slate-950/40">
          <h4 className="text-xs font-semibold flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-teal-700" /> Create Approved Business & Admin
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input type="text" required value={newBizName} onChange={(e) => setNewBizName(e.target.value)} placeholder="Business name" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs" />
            <input type="text" value={newBizOwner} onChange={(e) => setNewBizOwner(e.target.value)} placeholder="Owner name" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs" />
            <input type="text" value={newBizPhone} onChange={(e) => setNewBizPhone(e.target.value)} placeholder="Phone" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input type="text" required value={newBizAdminUser} onChange={(e) => setNewBizAdminUser(e.target.value)} placeholder="Admin username" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs" />
            <input type="password" required minLength={6} value={newBizAdminPass} onChange={(e) => setNewBizAdminPass(e.target.value)} placeholder="Admin password (6+)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs" />
            <input type="number" min={1} max={200} value={newBizMaxUsers} onChange={(e) => setNewBizMaxUsers(Number(e.target.value) || 5)} placeholder="Max users" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono" />
            <button type="submit" disabled={busy} className="rounded-lg bg-teal-700 text-white px-3 py-1.5 text-xs font-semibold">
              Add & Approve
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 pe-3 text-start">Business</th>
                <th className="py-2 px-2 text-start">Admin</th>
                <th className="py-2 px-2 text-start">Status</th>
                <th className="py-2 px-2 text-end">Users</th>
                <th className="py-2 px-2 text-end">Devices</th>
                <th className="py-2 px-2 text-start">Last Sync</th>
                <th className="py-2 ps-2 text-end">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {devBusinesses.length === 0 ? (
                <tr><td colSpan={7} className="py-6 text-center text-slate-400">No businesses registered yet.</td></tr>
              ) : (
                devBusinesses.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2.5 pe-3 font-medium">
                      <div>{b.name}</div>
                      <div className="text-[11px] text-slate-500">{b.ownerName} {b.phone ? `· ${b.phone}` : ''}</div>
                    </td>
                    <td className="py-2.5 px-2 font-mono">{b.adminUsername}</td>
                    <td className="py-2.5 px-2 capitalize font-semibold">
                      <span className={b.status === 'approved' ? 'text-emerald-700 dark:text-emerald-400' : b.status === 'suspended' ? 'text-rose-600' : 'text-amber-700 dark:text-amber-400'}>
                        {b.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-end font-mono tabular-nums">{b.userCount}/{b.maxUsers}</td>
                    <td className="py-2.5 px-2 text-end font-mono tabular-nums">{b.connectedDevices}</td>
                    <td className="py-2.5 px-2 font-mono text-slate-500">{b.lastSyncAt ? b.lastSyncAt.slice(0, 16).replace('T', ' ') : '—'}</td>
                    <td className="py-2.5 ps-2 text-end whitespace-nowrap space-x-1.5">
                      {b.status !== 'approved' && (
                        <button type="button" onClick={() => void handleDevSetStatus(b.id, 'approved')} className="rounded bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-semibold">
                          {isUr ? 'اجازت دیں' : 'Allow / Approve'}
                        </button>
                      )}
                      {b.status !== 'suspended' && (
                        <button type="button" onClick={() => void handleDevSetStatus(b.id, 'suspended')} className="rounded border border-rose-300 dark:border-rose-800 text-rose-600 px-2.5 py-1 text-[11px] font-semibold">
                          {isUr ? 'بلاک کریں' : 'Block / Suspend'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (devSelectedBizId === b.id) {
                            setDevSelectedBizId(null);
                            setDevBizUsers([]);
                          } else {
                            setDevSelectedBizId(b.id);
                            void loadDevBizUsers(b.id);
                          }
                        }}
                        className={`rounded border px-2 py-1 text-[11px] font-medium ${devSelectedBizId === b.id ? 'border-teal-700 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300' : 'border-slate-300 dark:border-slate-700'}`}
                      >
                        {isUr ? 'صارفین' : 'Users'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDevSetStatus(b.id, b.status, b.maxUsers + 5)}
                        className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px]"
                        title="Increase max users by 5"
                      >
                        {isUr ? '+5 ڈیوائسز' : '+5 Seats'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {devSelectedBizId && (
          <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/40 dark:bg-teal-950/20 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">
                {isUr ? 'صارفین کو اجازت دیں / بلاک کریں' : 'Allow / Block Users'} — {devBusinesses.find((x) => x.id === devSelectedBizId)?.name || devSelectedBizId}
              </span>
              <button
                type="button"
                onClick={() => {setDevSelectedBizId(null); setDevBizUsers([]);}}
                className="text-slate-500 hover:underline"
              >
                {isUr ? 'بند کریں' : 'Close'}
              </button>
            </div>
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {devBizUsers.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">{isUr ? 'اس کاروبار کا کوئی صارف موجود نہیں۔' : 'No users found for this business.'}</p>
              ) : (
                devBizUsers.map((u) => (
                  <div key={u.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono font-semibold">{u.username}</span>
                      <span className="ms-2 text-slate-500">{u.displayName} · {u.role} ({u.staffRole})</span>
                      <span className={`ms-2 font-semibold ${u.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`}>
                        {u.active ? (isUr ? 'اجازت یافتہ' : 'Allowed') : (isUr ? 'بلاک شدہ' : 'Blocked')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDevToggleUserActive(u)}
                      className={`rounded px-2.5 py-1 text-[11px] font-semibold ${u.active ? 'border border-rose-300 dark:border-rose-800 text-rose-600' : 'bg-emerald-700 text-white'}`}
                    >
                      {u.active ? (isUr ? 'بلاک کریں' : 'Block') : (isUr ? 'اجازت دیں' : 'Allow')}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Logged-in Business Admin or Staff view
  const isApproved = serverBusiness?.status === 'approved';
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Building2 className="w-4 h-4 text-teal-700" />
            {serverBusiness?.name || 'Linked Business'}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Account: <strong className="text-slate-900 dark:text-slate-100">{serverUser.username}</strong> ({serverUser.role} · {serverUser.staffRole}) · Approval:{' '}
            <span className={isApproved ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-amber-700 dark:text-amber-400 font-semibold capitalize'}>
              {serverBusiness?.status || 'pending'}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isApproved && (
            <button
              type="button"
              onClick={() => void syncWithServerNow('both')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${serverSyncState === 'syncing' ? 'animate-spin' : ''}`} />
              {serverSyncState === 'syncing' ? 'Syncing…' : 'Sync Now'}
            </button>
          )}
          <button
            type="button"
            onClick={serverLogout}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </div>

      {!isApproved && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-300">
          Your business is currently <strong>{serverBusiness?.status}</strong>. Ask the Developer to approve it before multi-device sync and staff account connections are enabled.
        </div>
      )}

      {/* Editable Device Name (stamped on every entry, receipt, Khata & delete) */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 px-3 py-2">
        <MonitorSmartphone className="w-4 h-4 text-teal-700 shrink-0" />
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
          {isUr ? 'اس ڈیوائس کا نام (ہر انٹری اور رسید پر درج ہوگا):' : 'This Device Name (stamped on every entry, receipt & delete):'}
        </span>
        <input
          type="text"
          value={settings.deviceName}
          onChange={(e) => updateSettings({deviceName: e.target.value})}
          placeholder={isUr ? 'مثلاً علی موبائل / کاؤنٹر لیپ ٹاپ' : 'e.g. Ali Phone / Counter Laptop'}
          className="flex-1 min-w-[160px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium"
        />
      </div>

      {/* Device Link Code & QR Sharing for Admin */}
      {isApproved && serverUser.role === 'admin' && (
        <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/50 dark:bg-teal-950/25 p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h4 className="text-xs font-bold flex items-center gap-1.5 text-teal-900 dark:text-teal-200">
                <Link2 className="w-4 h-4 text-teal-700" />
                {isUr ? 'دیگر موبائل فون اور لیپ ٹاپ لنک کریں' : 'Link Phones & Laptops to This Account'}
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {isUr
                  ? 'یہ لنک کوڈ یا QR دوسرے موبائل یا لیپ ٹاپ پر "لنک کوڈ سے ڈیوائس جوڑیں" میں ڈالیں۔ تمام ڈیوائسز ایک ہی کھاتے پر لائیو چلیں گی۔'
                  : 'Share this Link Code or QR. On any other phone/laptop, open "Join with Link Code" to connect directly to this same business account.'}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="rounded-lg bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 px-3 py-1.5 text-sm font-mono font-bold tracking-wider text-teal-900 dark:text-teal-200">
                  {serverBusiness?.joinCode || '—'}
                </span>
                {serverBusiness?.joinCode && (
                  <>
                    <button
                      type="button"
                      onClick={() => copyText(serverBusiness.joinCode || '', isUr ? 'لنک کوڈ' : 'Link Code')}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-700 text-white px-2.5 py-1.5 text-xs font-medium"
                    >
                      <Copy className="w-3.5 h-3.5" /> {isUr ? 'کوڈ کاپی کریں' : 'Copy Code'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          `${window.location.origin}/?joinCode=${encodeURIComponent(serverBusiness.joinCode || '')}`,
                          isUr ? 'لنک' : 'Join Link',
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-teal-400 dark:border-teal-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
                    >
                      <Link2 className="w-3.5 h-3.5" /> {isUr ? 'لنک کاپی کریں' : 'Copy Link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowQr((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
                    >
                      {showQr ? (isUr ? 'QR چھپائیں' : 'Hide QR') : (isUr ? 'QR دکھائیں' : 'Show QR')}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void handleRegenerateJoinCode()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> {isUr ? 'نیا کوڈ' : 'New Code'}
                </button>
              </div>
            </div>
            {showQr && serverBusiness?.joinCode && (
              <div className="bg-white p-2 rounded-xl border border-slate-200 shrink-0">
                <QRCodeSVG
                  value={`${window.location.origin}/?joinCode=${encodeURIComponent(serverBusiness.joinCode)}`}
                  size={108}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {isApproved && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-medium">
              <CheckCircle2 className={`w-3.5 h-3.5 ${serverSyncState === 'synced' ? 'text-emerald-600' : serverSyncState === 'error' ? 'text-rose-600' : 'text-slate-400'}`} />
              {isUr ? 'سنک حالت:' : 'Sync Status:'} <span className="capitalize">{serverSyncState}</span>
              {pendingSyncCount > 0 && <span className="text-amber-700 dark:text-amber-400 font-mono">· {pendingSyncCount} {isUr ? 'آف لائن قطار میں' : 'queued offline'}</span>}
            </span>
            <span className="text-slate-500 flex items-center gap-1 font-mono">
              <MonitorSmartphone className="w-3.5 h-3.5" /> {serverDevices.length} {isUr ? 'لنک شدہ ڈیوائسز' : 'connected device(s)'}
            </span>
          </div>
          {serverSyncError && <p className="text-xs text-rose-600">{serverSyncError}</p>}
          {serverDevices.length > 0 && (
            <div className="flex flex-wrap gap-2 text-[11px] text-slate-600 dark:text-slate-400 pt-1">
              {serverDevices.map((d) => (
                <span key={d.deviceId} className="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2 py-0.5 font-mono">
                  {d.deviceName} ({d.username}) · {d.lastSeenAt.slice(5, 16).replace('T', ' ')}
                </span>
              ))}
            </div>
          )}
          <p className="text-[11px] text-slate-500 pt-1">
            {isUr
              ? 'ہر تبدیلی پہلے ڈیوائس میں محفوظ ہوتی ہے اور انٹرنیٹ آتے ہی خودکار طریقے سے باقی تمام موبائل اور لیپ ٹاپ پر سنک ہو جاتی ہے۔'
              : 'Auto-sync stores every edit locally in IndexedDB and merges automatically across all connected phones and laptops when online.'}
          </p>
        </div>
      )}

      {serverUser.role === 'admin' && isApproved && (
        <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
          <h4 className="text-xs font-semibold flex items-center gap-1.5">
            <Users className="w-4 h-4 text-teal-700" />
            Connected Staff Users ({adminUsers.length}/{serverBusiness?.maxUsers || 5})
          </h4>
          {errorMsg && <p className="text-xs text-rose-600">{errorMsg}</p>}
          <form onSubmit={handleAdminCreateUser} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <input type="text" required value={staffUser} onChange={(e) => setStaffUser(e.target.value)} placeholder="Username" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs" />
            <input type="text" value={staffDisplay} onChange={(e) => setStaffDisplay(e.target.value)} placeholder="Staff name" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs" />
            <input type="password" required minLength={6} value={staffPass} onChange={(e) => setStaffPass(e.target.value)} placeholder="Password (6+)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs" />
            <select value={staffRole} onChange={(e) => setStaffRole(e.target.value as StaffRole)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs">
              {STAFF_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1 rounded-lg bg-teal-700 text-white px-3 py-1.5 text-xs font-semibold">
              <UserPlus className="w-3.5 h-3.5" /> Connect User
            </button>
          </form>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {adminUsers.map((u) => {
              const eff = resolveEffectivePermissions(u.staffRole, u.role, u.permissions);
              const isExpanded = permTargetId === u.id;
              return (
                <div key={u.id} className="py-2.5 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold">{u.username}</span>
                      <span className="ms-2 text-slate-500">{u.displayName}</span>
                      <span className={`ms-2 ${u.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`}>
                        {u.role === 'admin'
                          ? (isUr ? 'مین یوزر (مکمل اختیارات)' : 'Main Owner (All Allowed)')
                          : u.active
                            ? (isUr ? 'فعال' : 'Active')
                            : (isUr ? 'بلاک شدہ' : 'Blocked')}
                      </span>
                    </div>
                    {u.role !== 'admin' && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={u.staffRole}
                          onChange={(e) => void handleAdminRoleChange(u, e.target.value as StaffRole)}
                          className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                        >
                          {STAFF_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                        <button
                          type="button"
                          onClick={() => setPermTargetId(isExpanded ? null : u.id)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                            isExpanded
                              ? 'border-teal-700 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                              : 'border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          <ShieldCheck className="w-3 h-3" />
                          {isUr ? 'اجازتیں' : 'Permissions'}
                        </button>
                        <button type="button" onClick={() => void handleAdminToggleActive(u)} className={`rounded border px-2 py-1 text-[11px] ${u.active ? 'border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-300' : 'border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300'}`}>
                          {u.active ? (isUr ? 'بلاک کریں' : 'Block') : (isUr ? 'اجازت دیں' : 'Allow')}
                        </button>
                        {resetTargetId === u.id ? (
                          <span className="inline-flex items-center gap-1">
                            <input
                              type="password"
                              value={resetPassDraft}
                              onChange={(e) => setResetPassDraft(e.target.value)}
                              placeholder={isUr ? 'نیا پاسورڈ' : 'New pass (6+)'}
                              className="w-24 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                            />
                            <button type="button" onClick={() => void handleAdminResetPassword(u.id)} className="rounded bg-teal-700 text-white px-2 py-1 text-[11px]">{isUr ? 'محفوظ' : 'Save'}</button>
                            <button type="button" onClick={() => {setResetTargetId(null); setResetPassDraft('');}} className="text-[11px] text-slate-500">{isUr ? 'منسوخ' : 'Cancel'}</button>
                          </span>
                        ) : (
                          <button type="button" onClick={() => setResetTargetId(u.id)} className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px]">
                            {isUr ? 'پاسورڈ بدلیں' : 'Reset Pass'}
                          </button>
                        )}
                        <button type="button" onClick={() => void handleAdminDeleteUser(u.id)} className="p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950 rounded" aria-label="Remove user">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {u.role !== 'admin' && isExpanded && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          {isUr
                            ? `${u.displayName} کے اختیارات (اجازت دیں / منع کریں)`
                            : `Allow / Deny Permissions for ${u.displayName}`}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleResetUserPermissions(u)}
                          className="text-[11px] text-teal-700 dark:text-teal-400 hover:underline"
                        >
                          {isUr ? 'رول کے مطابق ڈیفالٹ' : 'Reset to Role Defaults'}
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {PERMISSION_KEYS.map((key) => {
                          const allowed = eff[key];
                          const highlight = key === 'canRestoreTrash' || key === 'canPermanentDelete' || key === 'canDelete';
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => void handleToggleUserPermission(u, key)}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[11px] transition text-start ${
                                allowed
                                  ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                                  : 'border-rose-200 bg-rose-50/50 text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/30 dark:text-rose-300'
                              } ${highlight ? 'ring-1 ring-amber-400/40' : ''}`}
                            >
                              <span className="font-medium leading-tight">
                                {isUr ? PERMISSION_LABELS[key].ur : PERMISSION_LABELS[key].en}
                              </span>
                              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${allowed ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}>
                                {allowed ? (isUr ? 'اجازت' : 'ALLOW') : (isUr ? 'منع' : 'DENY')}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
