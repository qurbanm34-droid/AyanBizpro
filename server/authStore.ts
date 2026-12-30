import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type ServerUserRole = 'developer' | 'admin' | 'staff';
export type StaffRoleName = 'Owner' | 'Manager' | 'Salesperson' | 'Stock Manager' | 'Accountant';
export type BusinessApprovalStatus = 'pending' | 'approved' | 'suspended';

export const ALLOWED_PERMISSION_KEYS = [
  'canSell',
  'canEditStock',
  'canManagePurchases',
  'canEditKhata',
  'canManageCashBank',
  'canManageExpenses',
  'canManageRoznamcha',
  'canViewReports',
  'canExportData',
  'canDelete',
  'canRestoreTrash',
  'canPermanentDelete',
  'canManageSettings',
] as const;

export type PermissionKey = (typeof ALLOWED_PERMISSION_KEYS)[number];
export type UserPermissionOverrides = Partial<Record<PermissionKey, boolean>>;

export interface ServerUser {
  id: string;
  username: string;
  displayName: string;
  passwordHash: string;
  salt: string;
  role: ServerUserRole;
  staffRole: StaffRoleName;
  businessId: string | null;
  active: boolean;
  permissions?: UserPermissionOverrides;
  createdAt: string;
}

export interface ServerBusiness {
  id: string;
  name: string;
  ownerName: string;
  phone: string;
  status: BusinessApprovalStatus;
  maxUsers: number;
  joinCode?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServerSyncDevice {
  deviceId: string;
  deviceName: string;
  username: string;
  lastSeenAt: string;
}

export interface ServerBusinessSnapshot {
  business: Record<string, unknown> | null;
  bundle: Record<string, unknown> | null;
  updatedAt: string;
  updatedBy: string;
  deviceName: string;
  version: number;
}

interface ServerDatabase {
  users: ServerUser[];
  businesses: ServerBusiness[];
  syncData: Record<string, ServerBusinessSnapshot>;
  devices: Record<string, ServerSyncDevice[]>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.resolve(DATA_DIR, 'ipkbizpro-server.json');

// Assert resolved path stays confined inside DATA_DIR
if (!DB_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid database file path resolution.');
}

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface SessionPayload {
  sub: string;
  username: string;
  displayName: string;
  role: ServerUserRole;
  staffRole: StaffRoleName;
  businessId: string | null;
  exp: number;
}

export function hashPassword(password: string, salt?: string): {hash: string; salt: string} {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(password, s, 64).toString('hex');
  return {hash: h, salt: s};
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const target = Buffer.from(storedHash, 'hex');
    if (derived.length !== target.length) return false;
    return crypto.timingSafeEqual(derived, target);
  } catch {
    return false;
  }
}

export function signSession(payload: Omit<SessionPayload, 'exp'>): string {
  const full: SessionPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySession(token: string): SessionPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function loadDb(): ServerDatabase {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true});
    }
    if (!fs.existsSync(DB_FILE)) {
      const empty: ServerDatabase = {users: [], businesses: [], syncData: {}, devices: {}};
      saveDb(empty);
      return empty;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServerDatabase>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      businesses: Array.isArray(parsed.businesses) ? parsed.businesses : [],
      syncData: parsed.syncData && typeof parsed.syncData === 'object' ? parsed.syncData : {},
      devices: parsed.devices && typeof parsed.devices === 'object' ? parsed.devices : {},
    };
  } catch {
    return {users: [], businesses: [], syncData: {}, devices: {}};
  }
}

export function saveDb(db: ServerDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  const tmpFile = path.resolve(DATA_DIR, `ipkbizpro-server.${process.pid}.${Date.now()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp file path.');
  }
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function sanitizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replace(/[^a-z0-9._\-@]/g, '').slice(0, 64);
}

export function sanitizeString(raw: unknown, maxLen = 120): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

export function sanitizePermissions(raw: unknown): UserPermissionOverrides | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const out: UserPermissionOverrides = {};
  let hasAny = false;
  for (const key of ALLOWED_PERMISSION_KEYS) {
    if (typeof src[key] === 'boolean') {
      out[key] = src[key] as boolean;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

export function publicUser(u: ServerUser) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    staffRole: u.staffRole,
    businessId: u.businessId,
    active: u.active,
    permissions: u.permissions || {},
    createdAt: u.createdAt,
  };
}

export function isEnvDevConfigured(): boolean {
  return Boolean(process.env.DEV_ADMIN_USERNAME?.trim() && process.env.DEV_ADMIN_PASSWORD?.trim());
}

export function makeServerId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function generateJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    part += chars[bytes[i] % chars.length];
  }
  return `IPK-${part}`;
}
