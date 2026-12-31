import type {
  AppSettingsState,
  BusinessDataBundle,
  BusinessProfile,
  ModuleId,
} from '../types/erp';
import {getDeviceName, makeId, todayIso} from '../utils/export';

export const DEFAULT_MODULE_ORDER: ModuleId[] = [
  'pos',
  'stock',
  'khata',
  'purchases',
  'roznamcha',
  'expenses',
  'cashbank',
  'reports',
  'diary',
  'ai',
  'trash',
  'settings',
];

export function createDefaultBusiness(overrides?: Partial<BusinessProfile>): BusinessProfile {
  const now = new Date().toISOString();
  return {
    id: overrides?.id || 'biz_israr_main',
    name: overrides?.name || 'Israr Business',
    ownerName: overrides?.ownerName || 'Israr',
    phone: overrides?.phone || '',
    address: overrides?.address || '',
    businessType: overrides?.businessType || 'Retail & Wholesale Store',
    invoiceFooter: overrides?.invoiceFooter || 'Thank you for your business! Goods once sold are exchangeable within 7 days with receipt.',
    currencySymbol: overrides?.currencySymbol || 'Rs',
    taxEnabled: overrides?.taxEnabled ?? false,
    taxRate: overrides?.taxRate ?? 0,
    openingDate: overrides?.openingDate || todayIso(),
    allowNegativeStock: overrides?.allowNegativeStock ?? false,
    costingMethod: overrides?.costingMethod || 'weighted_average',
    archived: false,
    notifications: {
      lowStock: true,
      overdueUdhar: true,
      supplierPayables: true,
      failedSync: true,
      backupReminders: true,
    },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function createEmptyBundle(businessId: string, deviceName = getDeviceName()): BusinessDataBundle {
  const now = new Date().toISOString();
  return {
    products: [],
    stockMovements: [],
    invoices: [],
    purchases: [],
    restockOrders: [],
    parties: [],
    ledgerEntries: [],
    accounts: [
      {
        id: `${businessId}_cash`,
        businessId,
        name: 'Shop Cash Drawer',
        kind: 'cash',
        accountNumber: 'CASH-01',
        balance: 0,
        updatedAt: now,
      },
      {
        id: `${businessId}_bank`,
        businessId,
        name: 'Primary Bank Account',
        kind: 'bank',
        accountNumber: 'BANK-01',
        balance: 0,
        updatedAt: now,
      },
    ],
    cashTransactions: [],
    expenses: [],
    roznamcha: [],
    diary: [],
    staff: [
      {
        id: `${businessId}_owner`,
        businessId,
        name: 'Israr (Owner)',
        role: 'Owner',
        phone: '',
        active: true,
        createdAt: now,
      },
    ],
    auditLogs: [],
    trash: [],
    devices: [
      {
        id: makeId('dev'),
        name: deviceName,
        platform: typeof navigator !== 'undefined' ? navigator.platform || 'Web' : 'Web',
        lastSeenAt: now,
        syncStatus: 'synced',
      },
    ],
    conflicts: [],
    escrow: [],
    categories: ['General', 'Grocery', 'Electronics', 'Garments', 'Hardware', 'Trade Goods'],
  };
}

export function createDefaultSettings(): AppSettingsState {
  const deviceId = makeId('device');
  return {
    language: 'en',
    theme: 'sapphire',
    uiScale: 'normal',
    activeBusinessId: 'biz_israr_main',
    activeStaffId: 'biz_israr_main_owner',
    pinEnabled: false,
    pinHash: '',
    deviceId,
    deviceName: getDeviceName(),
    reportFontSize: 'base',
    cardLayoutSize: 'md',
    autoBackupEnabled: true,
    lastAutoBackupAt: null,
    moduleOrder: DEFAULT_MODULE_ORDER,
  };
}
