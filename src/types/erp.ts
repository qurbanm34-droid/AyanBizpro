import type {ThemeMode} from '../config/themes';
export type {ThemeMode};
export type Language = 'en' | 'ur';
export type UiScale = 'compact' | 'normal' | 'large' | 'xlarge';
export type CostingMethod = 'weighted_average' | 'fifo';
export type StaffRole = 'Owner' | 'Manager' | 'Salesperson' | 'Stock Manager' | 'Accountant';

export type ModuleId =
  | 'dashboard'
  | 'pos'
  | 'stock'
  | 'purchases'
  | 'khata'
  | 'cashbank'
  | 'expenses'
  | 'roznamcha'
  | 'reports'
  | 'diary'
  | 'ai'
  | 'trash'
  | 'settings';

export interface NotificationSettings {
  lowStock: boolean;
  overdueUdhar: boolean;
  supplierPayables: boolean;
  failedSync: boolean;
  backupReminders: boolean;
}

export interface BusinessProfile {
  id: string;
  name: string;
  ownerName: string;
  phone: string;
  address: string;
  businessType: string;
  logoDataUrl?: string;
  invoiceFooter: string;
  currencySymbol: string;
  taxEnabled: boolean;
  taxRate: number;
  openingDate: string;
  allowNegativeStock: boolean;
  costingMethod: CostingMethod;
  archived: boolean;
  notifications: NotificationSettings;
  lastAutoBackupAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FifoLayer {
  qty: number;
  cost: number;
  date: string;
}

export interface Product {
  id: string;
  businessId: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  brand: string;
  listName: string; // multi-list stock grouping
  unit: string;
  costPrice: number;
  salePrice: number;
  stockQty: number;
  minStock: number;
  expiryDate?: string;
  damagedQty: number;
  // Shared / linked stock pool (parent-child deduction)
  parentProductId?: string;
  parentDeductRatio?: number; // e.g. 1 child consumes 1/12 or 12 units of parent
  autoAddTradeStock?: boolean;
  archived: boolean;
  fifoLayers?: FifoLayer[];
  updatedAt: string;
  createdAt: string;
}

export interface StockMovement {
  id: string;
  businessId: string;
  productId: string;
  productName: string;
  type: 'sale' | 'sale_return' | 'purchase' | 'purchase_return' | 'damage' | 'expiry' | 'adjustment' | 'transfer_in' | 'transfer_out' | 'pool_deduct' | 'restock_receive' | 'auto_trade';
  qtyDelta: number;
  balanceAfter: number;
  unitCost: number;
  reference: string;
  note: string;
  actor: string;
  deviceName: string;
  createdAt: string;
}

export interface InvoiceItem {
  productId: string;
  name: string;
  sku: string;
  barcode: string;
  qty: number;
  unitPrice: number;
  unitCost: number;
  discount: number;
  lineTotal: number;
}

export interface Invoice {
  id: string;
  businessId: string;
  number: string;
  kind: 'sale' | 'return';
  date: string;
  partyId?: string;
  partyName: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  taxEnabled: boolean;
  taxRate: number;
  taxAmount: number;
  total: number;
  paidCash: number;
  paidBank: number;
  udharAmount: number;
  profit: number;
  note: string;
  actor: string;
  deviceName: string;
  createdAt: string;
}

export interface PurchaseItem {
  productId: string;
  name: string;
  qty: number;
  unitCost: number;
  lineTotal: number;
}

export interface Purchase {
  id: string;
  businessId: string;
  number: string;
  kind: 'purchase' | 'return';
  date: string;
  supplierId?: string;
  supplierName: string;
  items: PurchaseItem[];
  total: number;
  paidAmount: number;
  payableAmount: number;
  note: string;
  actor: string;
  deviceName: string;
  createdAt: string;
}

export interface RestockOrderItem {
  productId: string;
  name: string;
  sku: string;
  currentQty: number;
  orderQty: number;
  unitCost: number;
  received?: boolean;
  receivedQty?: number;
}

export interface RestockOrder {
  id: string;
  businessId: string;
  number: string;
  supplierName: string;
  status: 'draft' | 'ordered' | 'received';
  items: RestockOrderItem[];
  totalEstimated: number;
  note?: string;
  createdAt: string;
  receivedAt?: string;
}

export interface Party {
  id: string;
  businessId: string;
  kind: 'customer' | 'supplier';
  name: string;
  phone: string;
  address: string;
  balance: number; // Customer: + means receivable (udhar), Supplier: + means payable
  creditLimit: number;
  dueDate?: string;
  note: string;
  updatedAt: string;
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  businessId: string;
  partyId: string;
  partyName: string;
  partyKind: 'customer' | 'supplier';
  type: 'credit' | 'payment'; // credit = udhar/bill added, payment = received/paid
  amount: number;
  balanceAfter: number;
  date: string;
  collector: string;
  deviceName: string;
  billRef: string;
  note: string; // full untruncated note
  billNotes: string; // full untruncated bill details
  createdAt: string;
}

export interface CashAccount {
  id: string;
  businessId: string;
  name: string;
  kind: 'cash' | 'bank' | 'wallet';
  accountNumber: string;
  balance: number;
  updatedAt: string;
}

export interface CashTransaction {
  id: string;
  businessId: string;
  type: 'deposit' | 'withdrawal' | 'transfer';
  fromAccountId?: string;
  toAccountId?: string;
  amount: number;
  date: string;
  note: string;
  actor: string;
  deviceName: string;
  createdAt: string;
}

export interface Expense {
  id: string;
  businessId: string;
  category: string;
  scope: 'shop' | 'extra'; // 'extra' (salary/extra) does NOT reduce Roznamcha shop sale
  title: string;
  amount: number;
  date: string;
  accountId?: string;
  note: string;
  actor: string;
  deviceName: string;
  createdAt: string;
}

export interface RoznamchaSupplierPayment {
  id: string;
  name: string;
  amount: number;
  note?: string;
}

export interface RoznamchaDay {
  id: string; // YYYY-MM-DD
  businessId: string;
  date: string;
  openingBalance: number;
  endingBalance: number;
  pocketMorning: number;
  pocketNight: number;
  cashToBank: number;
  otherOutflow: number;
  shopExpenses: number;
  extraExpenses: number; // salary / extra — excluded from reducing shop sale
  supplierPaid?: number;
  supplierPayments?: RoznamchaSupplierPayment[];
  easypaisa?: number;
  difference?: number;
  totalOutflow?: number;
  itemsSummary?: string;
  note: string;
  calculatedSale: number;
  actor?: string;
  deviceName?: string;
  updatedAt: string;
}

export interface DiaryNote {
  id: string;
  businessId: string;
  date: string;
  title: string;
  body: string;
  voiceTranscript?: string;
  photoDataUrl?: string;
  reminderDate?: string;
  completed: boolean;
  actor?: string;
  deviceName?: string;
  createdAt: string;
}

export interface StaffMember {
  id: string;
  businessId: string;
  name: string;
  role: StaffRole;
  phone: string;
  active: boolean;
  signatureDataUrl?: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  businessId: string;
  action: string;
  module: string;
  details: string;
  actor: string;
  role: StaffRole;
  deviceName: string;
  createdAt: string;
}

export interface TrashItem {
  id: string;
  businessId: string;
  entityType: 'product' | 'party' | 'invoice' | 'purchase' | 'expense' | 'diary' | 'ledgerEntry';
  label: string;
  deletedBy: string;
  deletedDevice: string;
  deletedAt: string;
  data: Record<string, unknown>;
}

export interface LinkedDevice {
  id: string;
  name: string;
  platform: string;
  lastSeenAt: string;
  syncStatus: 'synced' | 'offline' | 'pending';
}

export interface SyncConflict {
  id: string;
  entityType: string;
  entityId: string;
  summary: string;
  resolvedAt?: string;
  createdAt: string;
}

export interface EscrowEntry {
  id: string;
  label: string;
  createdAt: string;
  recordCount: number;
  ciphertext: string;
  iv: string;
  salt: string;
}

export interface BackupSlotMeta {
  id: string;
  kind: 'rolling_auto' | 'manual';
  label: string;
  updatedAt: string;
  recordCount: number;
  sizeBytes: number;
  deviceName: string;
}

export interface ModuleCardConfig {
  id: ModuleId;
  size: 'normal' | 'wide';
  order: number;
}

export interface BusinessDataBundle {
  products: Product[];
  stockMovements: StockMovement[];
  invoices: Invoice[];
  purchases: Purchase[];
  restockOrders: RestockOrder[];
  parties: Party[];
  ledgerEntries: LedgerEntry[];
  accounts: CashAccount[];
  cashTransactions: CashTransaction[];
  expenses: Expense[];
  roznamcha: RoznamchaDay[];
  diary: DiaryNote[];
  staff: StaffMember[];
  auditLogs: AuditLog[];
  trash: TrashItem[];
  devices: LinkedDevice[];
  conflicts: SyncConflict[];
  escrow: EscrowEntry[];
  categories: string[];
}

export interface AppSettingsState {
  language: Language;
  theme: ThemeMode;
  uiScale: UiScale;
  activeBusinessId: string;
  activeStaffId: string;
  pinEnabled: boolean;
  pinHash: string;
  deviceId: string;
  deviceName: string;
  reportFontSize: 'sm' | 'base' | 'lg';
  cardLayoutSize: 'sm' | 'md' | 'lg';
  autoBackupEnabled: boolean;
  lastAutoBackupAt: string | null;
  moduleOrder: ModuleId[];
}
