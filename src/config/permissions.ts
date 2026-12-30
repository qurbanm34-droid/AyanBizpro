import type {StaffRole} from '../types/erp';

export interface RolePermissions {
  canSell: boolean;
  canEditStock: boolean;
  canManagePurchases: boolean;
  canEditKhata: boolean;
  canManageCashBank: boolean;
  canManageExpenses: boolean;
  canManageRoznamcha: boolean;
  canViewReports: boolean;
  canExportData: boolean;
  canDelete: boolean;
  canRestoreTrash: boolean;
  canPermanentDelete: boolean;
  canManageSettings: boolean;
}

export type PermissionKey = keyof RolePermissions;

export const PERMISSION_KEYS: PermissionKey[] = [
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
];

export const PERMISSION_LABELS: Record<PermissionKey, {en: string; ur: string}> = {
  canSell: {en: 'POS Sales & Bills', ur: 'پی او ایس فروخت اور بل'},
  canEditStock: {en: 'Add / Edit Stock', ur: 'اسٹاک شامل / تبدیل'},
  canManagePurchases: {en: 'Purchases & Returns', ur: 'خریداری اور واپسی'},
  canEditKhata: {en: 'Khata Entries', ur: 'کھاتہ اندراجات'},
  canManageCashBank: {en: 'Cash & Bank', ur: 'کیش اور بینک'},
  canManageExpenses: {en: 'Expenses', ur: 'اخراجات'},
  canManageRoznamcha: {en: 'Roznamcha (Cashbook)', ur: 'روزنامچہ'},
  canViewReports: {en: 'View Reports', ur: 'رپورٹس دیکھیں'},
  canExportData: {en: 'Print / PDF / Excel', ur: 'پرنٹ / پی ڈی ایف / ایکسل'},
  canDelete: {en: 'Move to Trash (Delete)', ur: 'ری سائیکل بن میں بھیجنا (حذف)'},
  canRestoreTrash: {en: 'Restore Deleted Items', ur: 'حذف شدہ اشیاء بحال کرنا'},
  canPermanentDelete: {en: 'Permanently Delete', ur: 'مکمل حذف کرنا'},
  canManageSettings: {en: 'Settings & Backups', ur: 'سیٹنگز اور بیک اپ'},
};

export const ROLE_PERMISSIONS: Record<StaffRole, RolePermissions> = {
  Owner: {
    canSell: true,
    canEditStock: true,
    canManagePurchases: true,
    canEditKhata: true,
    canManageCashBank: true,
    canManageExpenses: true,
    canManageRoznamcha: true,
    canViewReports: true,
    canExportData: true,
    canDelete: true,
    canRestoreTrash: true,
    canPermanentDelete: true,
    canManageSettings: true,
  },
  Manager: {
    canSell: true,
    canEditStock: true,
    canManagePurchases: true,
    canEditKhata: true,
    canManageCashBank: true,
    canManageExpenses: true,
    canManageRoznamcha: true,
    canViewReports: true,
    canExportData: true,
    canDelete: true,
    canRestoreTrash: false,
    canPermanentDelete: false,
    canManageSettings: false,
  },
  Salesperson: {
    canSell: true,
    canEditStock: false,
    canManagePurchases: false,
    canEditKhata: true,
    canManageCashBank: false,
    canManageExpenses: false,
    canManageRoznamcha: false,
    canViewReports: false,
    canExportData: true,
    canDelete: false,
    canRestoreTrash: false,
    canPermanentDelete: false,
    canManageSettings: false,
  },
  'Stock Manager': {
    canSell: false,
    canEditStock: true,
    canManagePurchases: true,
    canEditKhata: false,
    canManageCashBank: false,
    canManageExpenses: false,
    canManageRoznamcha: false,
    canViewReports: true,
    canExportData: true,
    canDelete: false,
    canRestoreTrash: false,
    canPermanentDelete: false,
    canManageSettings: false,
  },
  Accountant: {
    canSell: false,
    canEditStock: false,
    canManagePurchases: true,
    canEditKhata: true,
    canManageCashBank: true,
    canManageExpenses: true,
    canManageRoznamcha: true,
    canViewReports: true,
    canExportData: true,
    canDelete: false,
    canRestoreTrash: false,
    canPermanentDelete: false,
    canManageSettings: false,
  },
};

export function resolveEffectivePermissions(
  role: StaffRole,
  serverAccountRole?: 'developer' | 'admin' | 'staff',
  overrides?: Partial<RolePermissions>,
): RolePermissions {
  if (serverAccountRole === 'developer' || serverAccountRole === 'admin' || role === 'Owner') {
    return {...ROLE_PERMISSIONS.Owner};
  }
  const base = ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.Salesperson;
  if (!overrides) return {...base};
  const next: RolePermissions = {...base};
  for (const key of PERMISSION_KEYS) {
    if (typeof overrides[key] === 'boolean') {
      next[key] = overrides[key]!;
    }
  }
  return next;
}
