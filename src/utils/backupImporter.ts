import type {
  BusinessDataBundle,
  BusinessProfile,
  CashAccount,
  CashTransaction,
  DiaryNote,
  Expense,
  Invoice,
  LedgerEntry,
  Party,
  Product,
  Purchase,
  RestockOrder,
  RoznamchaDay,
  StaffMember,
  StockMovement,
  TrashItem,
} from '../types/erp';
import {createDefaultBusiness, createEmptyBundle} from '../store/defaults';
import {makeId, todayIso} from './export';
import {detectSmartExpenseCategory} from './expenseSmart';

export interface JsonDiagnosticReport {
  topLevelKeys: string[];
  arrays: {key: string; count: number; sampleKeys: string[]}[];
  roznamchaMatchedKeys: string[];
  expenseMatchedKeys: string[];
  diaryMatchedKeys: string[];
}

export interface ParsedBackupResult {
  format: 'ipkbizpro_full' | 'lan_packet' | 'generic_json';
  businesses: BusinessProfile[];
  bundles: Record<string, BusinessDataBundle>;
  counts: Record<string, number>;
  totalRecords: number;
  warnings: string[];
  diagnostics?: JsonDiagnosticReport;
}

function normalizeKey(k: string): string {
  // Preserve ASCII alphanumeric AND Urdu/Arabic script so keys like "روزنامچہ", "ڈائری", "اخراجات" match cleanly
  return k.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g, '');
}

function tryParseJsonString(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if ((trimmed.startsWith('[') && trimmed.endsWith(']')) || (trimmed.startsWith('{') && trimmed.endsWith('}'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

function asArray(rawVal: unknown): Record<string, unknown>[] {
  const val = tryParseJsonString(rawVal);
  if (Array.isArray(val)) return val.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[];
  if (val && typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>);
    const objEntries = entries.filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v));
    if (objEntries.length > 0 && objEntries.length === entries.length) {
      return objEntries.map(([k, v]) => {
        const obj = v as Record<string, unknown>;
        return {
          _mapKey: k,
          ...(obj.id !== undefined || obj._id !== undefined ? {} : {id: k}),
          ...obj,
        };
      });
    }
    // Map with mixed primitive metadata (e.g., { version: 1, "2026-01-10": { ... }, "2026_01_11": { ... } })
    if (objEntries.length > 0 && objEntries.some(([k]) => /^\d{4}[-/_]\d{1,2}[-/_]\d{1,2}/.test(k) || /^\d{1,2}[-/_]\d{1,2}[-/_]\d{4}/.test(k))) {
      return objEntries.map(([k, v]) => {
        const obj = v as Record<string, unknown>;
        return {
          _mapKey: k,
          ...(obj.id !== undefined || obj._id !== undefined ? {} : {id: k}),
          ...obj,
        };
      });
    }
    // Single record object (e.g. { roznamcha: { date: "2026-04-10", opening: 500, ending: 1200 } })
    if (entries.length > 0 && objEntries.length === 0) {
      return [val as Record<string, unknown>];
    }
  }
  return [];
}

function hasValue(v: unknown): boolean {
  return v !== undefined && v !== null && String(v).trim() !== '';
}

function parseRawNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    let cleaned = v.replace(/[,_\s]/g, '').trim();
    if (!cleaned) return null;
    let isNeg = false;
    if (cleaned.startsWith('(') && cleaned.endsWith(')')) {
      isNeg = true;
      cleaned = cleaned.slice(1, -1).trim();
    }
    if (cleaned.startsWith('-')) {
      isNeg = true;
      cleaned = cleaned.slice(1).trim();
    } else if (cleaned.startsWith('+')) {
      cleaned = cleaned.slice(1).trim();
    }
    cleaned = cleaned.replace(/^(rs\.?|pkr|usd|eur|gbp|inr|sar|aed|₨|\$|€|£)/i, '').trim();
    if (cleaned.startsWith('-')) {
      isNeg = true;
      cleaned = cleaned.slice(1).trim();
    } else if (cleaned.startsWith('+')) {
      cleaned = cleaned.slice(1).trim();
    }
    if (!cleaned) return null;
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return null;
    return isNeg ? -Math.abs(n) : n;
  }
  return null;
}

function num(v: unknown, fallback = 0): number {
  const n = parseRawNumber(v);
  return n !== null ? n : fallback;
}

function pickNum(obj: Record<string, unknown>, keys: string[]): number | null {
  const map = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    map.set(normalizeKey(k), v);
  }
  for (const k of keys) {
    const raw = map.get(normalizeKey(k));
    if (hasValue(raw)) {
      const n = parseRawNumber(raw);
      if (n !== null) return n;
    }
  }
  return null;
}

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return fallback;
    return String(v);
  }
  if (typeof v === 'boolean') return String(v);
  if (v && typeof v === 'object') {
    const obj = v as {seconds?: number; _seconds?: number};
    const sec = typeof obj.seconds === 'number' ? obj.seconds : typeof obj._seconds === 'number' ? obj._seconds : null;
    if (sec !== null) {
      const d = new Date(sec * 1000);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
  }
  return fallback;
}

function toBool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'yes' || s === 'y';
  }
  return false;
}

function pickField(obj: Record<string, unknown>, keys: string[]): unknown {
  const map = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    map.set(normalizeKey(k), v);
  }
  for (const k of keys) {
    const raw = map.get(normalizeKey(k));
    if (hasValue(raw)) return raw;
  }
  return undefined;
}

function pickStr(obj: Record<string, unknown>, keys: string[], fallback = ''): string {
  const v = pickField(obj, keys);
  return v !== undefined ? str(v, fallback) : fallback;
}

function tryNormalizeDate(raw: unknown): string | null {
  if (!hasValue(raw)) return null;

  // Firestore Timestamp objects
  if (typeof raw === 'object' && raw !== null) {
    const ts = raw as {seconds?: number; _seconds?: number};
    const sec = ts.seconds ?? ts._seconds;
    if (typeof sec === 'number' && Number.isFinite(sec) && sec >= 100000000) {
      return new Date(sec * 1000).toISOString().slice(0, 10);
    }
    return null;
  }

  // Numeric dates: compact YYYYMMDD or Unix timestamps (ignore small auto-increment IDs like 1, 2, 42)
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const intVal = Math.trunc(raw);
    if (intVal >= 19900101 && intVal <= 21001231) {
      const ds = String(intVal);
      if (ds.length === 8) {
        const mo = Number(ds.slice(4, 6));
        const dy = Number(ds.slice(6, 8));
        if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
          return `${ds.slice(0, 4)}-${ds.slice(4, 6)}-${ds.slice(6, 8)}`;
        }
      }
    }
    if (raw < 100000000) return null;
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime()) && d.getUTCFullYear() >= 1990 && d.getUTCFullYear() <= 2100) {
      return d.toISOString().slice(0, 10);
    }
    return null;
  }

  const s = String(raw).trim();
  if (!s) return null;

  // Compact YYYYMMDD string
  const compactMatch = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compactMatch) {
    const yr = Number(compactMatch[1]);
    const mo = Number(compactMatch[2]);
    const dy = Number(compactMatch[3]);
    if (yr >= 1990 && yr <= 2100 && mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      return `${compactMatch[1]}-${compactMatch[2]}-${compactMatch[3]}`;
    }
  }

  // Pure numeric timestamp string (10..13 digits)
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s);
    const ms = n > 1e12 ? n : n * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime()) && d.getUTCFullYear() >= 1990 && d.getUTCFullYear() <= 2100) {
      return d.toISOString().slice(0, 10);
    }
  }

  // Already YYYY-MM-DD (or ISO string starting with YYYY-MM-DD)
  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY (common in Pakistan/South Asia backups)
  const dmyMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (dmyMatch) {
    const a = Number(dmyMatch[1]);
    const b = Number(dmyMatch[2]);
    const yr = dmyMatch[3];
    // If second part > 12, it must be MM/DD/YYYY
    const day = b > 12 ? b : a;
    const month = b > 12 ? a : b;
    return `${yr}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  // Embedded YYYY-MM-DD inside ID strings like "roz_2026-01-15"
  const embeddedIso = s.match(/(\d{4}-\d{2}-\d{2})/);
  if (embeddedIso) {
    return embeddedIso[1];
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime()) && parsed.getUTCFullYear() >= 1990 && parsed.getUTCFullYear() <= 2100) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function normalizeDate(raw: unknown, fallback = todayIso()): string {
  return tryNormalizeDate(raw) ?? fallback;
}

function collectMatchingArrays(obj: Record<string, unknown>, keyAliases: string[]): Record<string, unknown>[] {
  const wanted = new Set(keyAliases.map(normalizeKey));
  const seen = new Set<string>();
  const out: Record<string, unknown>[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const nk = normalizeKey(k);
    if (wanted.has(nk) && !seen.has(k)) {
      seen.add(k);
      const arr = asArray(v);
      if (arr.length > 0) out.push(...arr);
    }
  }
  return out;
}

const ROZNAMCHA_KEYS = [
  'roznamcha', 'roznamchas', 'roznamchaEntries', 'roznamchaEntry', 'roznamchaList',
  'roznamchaData', 'roznamchaDays', 'roznamchaDay', 'roznamchaRecords', 'roznamchaRecord',
  'roznamchaHistory', 'roznamchaLogs', 'roznamchaJson', 'roznamchaTable', 'roznamchaEntity',
  'roznamchaEntities', 'roznamchaItems', 'roznamchaRows', 'roznamchaSummary', 'roznamchaSummaries',
  'rozNamcha', 'rozNamchaList', 'rozNamchaJson', 'roz_namcha', 'roz_namcha_entries',
  'dailyRoznamcha', 'dailyRoznamchaJson', 'daily_roznamcha', 'roz', 'rozRecords', 'rozDays', 'rozEntries',
  'cashbook', 'cashbooks', 'cash_book', 'cashbookEntries', 'cashbookEntry', 'cashbookList', 'cashbookJson',
  'cashbookData', 'cashbookDays', 'cashbookDay', 'cashbookRecords', 'cashbookRecord',
  'cashbookHistory', 'cashbookLogs', 'dailyCashbook', 'dailyCashbooks', 'dailyCashbookEntries',
  'dailyBook', 'dailyBooks', 'dailyBookEntries', 'daybook', 'daybooks', 'daybookEntries',
  'dailyCash', 'dailyCashEntries', 'dailyCashRecords', 'dailyCashLogs', 'dailyCashReport',
  'dailyClosing', 'dailyClosings', 'daily_closings', 'dailyClosingRecords', 'shopClosing', 'closings', 'closingBalance',
  'dailySale', 'dailySales', 'daily_sales', 'dailySummary', 'dailySummaries', 'daily_summary', 'daySummary', 'summaries', 'summary',
  'dailyRecord', 'dailyRecords', 'dailyReport', 'dailyReports', 'daily_reports',
  'dailyHistory', 'dailyLog', 'dailyLogs', 'dailyRegister', 'dailyTotals', 'dailyEntries', 'dailyAccount', 'dailyHisab', 'dailyLedger', 'daily',
  'dailySheet', 'dailySheets', 'cashRegister', 'cashRegisterEntries',
  'cashLog', 'cashLogs', 'cashHistory', 'cashRecords', 'cashSummary', 'cashClosing',
  'closingHistory', 'closingRecords', 'dayClosings', 'daySummaries',
  'galla', 'gallaHistory', 'gallaRecords', 'gallaEntries', 'hisab',
  'shiftLogs', 'shiftRecords', 'shifts',
  // Urdu script keys
  'روزنامچہ', 'روزنامچه', 'روزنامچے', 'یومیہ', 'یومیہ حساب', 'کیش بک', 'گلہ',
];

const NESTED_ARRAY_CONTAINERS = [
  'entries', 'items', 'records', 'rows', 'list', 'data', 'days', 'history', 'logs', 'values', 'docs', 'entities', 'results',
];

function looksLikeRoznamchaRecord(r: Record<string, unknown>): boolean {
  const keys = Object.keys(r).map(normalizeKey);
  const scoreKeys = new Set([
    'openingbalance', 'endingbalance', 'opening', 'closing', 'starting', 'ending',
    'startingbalance', 'closingbalance', 'startbalance', 'endbalance', 'startcash', 'endcash',
    'pocketmorning', 'pocketnight', 'cashtobank', 'otheroutflow', 'shopexpenses',
    'extraexpenses', 'calculatedsale', 'calcsale', 'totalsale', 'dailysale', 'todaysale', 'daysale',
    'morningcash', 'nightcash', 'gallastart', 'gallaend', 'cashinhand', 'openingcash', 'closingcash',
    'totaloutflow', 'shopexpense', 'extraexpense', 'kharcha', 'cashout', 'cashin',
    'bankdeposit', 'deposited', 'subah', 'raat', 'jaibmorning', 'jaibnight',
  ]);
  return keys.some((k) => scoreKeys.has(k));
}

function collectRoznamchaRecords(
  root: Record<string, unknown>,
  extraRoot?: Record<string, unknown>,
): {records: Record<string, unknown>[]; matchedKeys: string[]} {
  const wanted = new Set(ROZNAMCHA_KEYS.map(normalizeKey));
  const containerKeys = new Set(NESTED_ARRAY_CONTAINERS.map(normalizeKey));
  const matchedKeys = new Set<string>();
  const visitedObjects = new WeakSet<object>();
  const results: Record<string, unknown>[] = [];
  const seenSignatures = new Set<string>();

  const pushUnique = (items: Record<string, unknown>[], label: string) => {
    let added = 0;
    for (const item of items) {
      const sig = (() => {
        try {
          return JSON.stringify(item);
        } catch {
          return '';
        }
      })();
      if (sig && seenSignatures.has(sig)) continue;
      if (sig) seenSignatures.add(sig);
      results.push(item);
      added += 1;
    }
    if (added > 0) matchedKeys.add(label);
  };

  const extractFromMatchedValue = (rawVal: unknown, label: string) => {
    const val = tryParseJsonString(rawVal);
    if (!val || typeof val !== 'object') return;
    if (Array.isArray(val)) {
      const arr = val.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[];
      pushUnique(arr, label);
      return;
    }
    const obj = val as Record<string, unknown>;
    // Check nested array wrappers like { cashbook: { entries: [...] } }
    let foundNested = false;
    for (const [k, v] of Object.entries(obj)) {
      if (containerKeys.has(normalizeKey(k))) {
        const inner = asArray(v);
        if (inner.length > 0) {
          pushUnique(inner, `${label}.${k}`);
          foundNested = true;
        }
      }
    }
    if (foundNested) return;
    // Plain date-keyed or id-keyed map object
    const mapped = asArray(obj);
    if (mapped.length > 0) {
      pushUnique(mapped, label);
    }
  };

  const scan = (node: Record<string, unknown>, depth: number, prefix: string) => {
    if (!node || typeof node !== 'object' || visitedObjects.has(node) || depth > 5) return;
    visitedObjects.add(node);

    // Support SQLite/Room table wrapper shape: { table: "roznamcha", rows: [...] } or { name: "cashbook", data: [...] }
    const tblName = normalizeKey(String(node.name ?? node.table ?? node.tableName ?? node.entity ?? ''));
    if (tblName && wanted.has(tblName)) {
      for (const ck of ['rows', 'data', 'records', 'items', 'entries', 'values', 'list']) {
        if (node[ck] !== undefined) {
          extractFromMatchedValue(node[ck], `${prefix || tblName}.${ck}`);
        }
      }
    }

    for (const [k, v] of Object.entries(node)) {
      const nk = normalizeKey(k);
      const path = prefix ? `${prefix}.${k}` : k;
      if (wanted.has(nk)) {
        extractFromMatchedValue(v, path);
        continue;
      }
      const decoded = tryParseJsonString(v);
      // Recurse into nested objects (including stringified JSON wrappers like sharedPrefs/backupJson)
      if (depth < 5 && decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
        const skip = new Set(['products', 'parties', 'invoices', 'purchases', 'ledgerentries', 'expenses', 'diary', 'auditlogs', 'trash', 'settings', 'businesses']);
        if (!skip.has(nk)) {
          scan(decoded as Record<string, unknown>, depth + 1, path);
        }
      } else if (Array.isArray(decoded) && decoded.length > 0) {
        const skip = new Set(['products', 'items', 'stock', 'parties', 'customers', 'suppliers', 'invoices', 'sales', 'bills', 'purchases', 'ledger', 'ledgerentries', 'khata', 'expenses', 'diary', 'notes', 'staff', 'users', 'accounts', 'trash', 'auditlogs']);
        const objs = decoded.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[];
        if (objs.length === 0) continue;

        // Check if array contains Room table descriptor objects
        if (objs.some((o) => {
          const tn = normalizeKey(String(o.name ?? o.table ?? o.tableName ?? o.entity ?? ''));
          return Boolean(tn && wanted.has(tn));
        })) {
          objs.forEach((o, idx) => scan(o, depth + 1, `${path}[${idx}]`));
          continue;
        }

        // Heuristic fallback at any depth: detect unnamed Roznamcha table if rows clearly carry Roznamcha fields
        if (!skip.has(nk) && objs.filter(looksLikeRoznamchaRecord).length >= Math.max(1, Math.ceil(objs.length * 0.5))) {
          pushUnique(objs, path);
        }
      }
    }
  };

  scan(root, 0, '');
  if (extraRoot && extraRoot !== root) {
    scan(extraRoot, 0, '');
  }

  return {records: results, matchedKeys: Array.from(matchedKeys)};
}

function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '').slice(-10);
}

function normalizeProduct(r: Record<string, unknown>, businessId: string): Product {
  const now = new Date().toISOString();
  const statusStr = pickStr(r, ['status', 'state']).toLowerCase();
  const isArchived = toBool(r.archived) || toBool(r.isArchived) || statusStr === 'archived';
  const rawCreated = r.createdAt ?? r.created_at ?? r.dateAdded ?? r.date;
  const rawUpdated = r.updatedAt ?? r.updated_at ?? rawCreated;
  const safeIso = (v: unknown) => {
    if (typeof v === 'number' && Number.isFinite(v)) {
      const d = new Date(v < 1e12 ? v * 1000 : v);
      return Number.isNaN(d.getTime()) ? now : d.toISOString();
    }
    const s = str(v, '');
    return s ? s : now;
  };
  return {
    id: pickStr(r, ['id', '_id', 'productId', 'product_id', 'itemId', 'item_id', 'sku']) || makeId('prd'),
    businessId,
    name: pickStr(r, ['name', 'title', 'productName', 'product_name', 'itemName', 'item_name', 'label', 'article', 'description'], 'Unnamed Item'),
    sku: pickStr(r, ['sku', 'code', 'itemCode', 'item_code', 'productCode', 'partNumber', 'model']) || makeId('sku'),
    barcode: pickStr(r, ['barcode', 'barCode', 'bar_code', 'ean', 'ean13', 'upc']),
    category: pickStr(r, ['category', 'group', 'cat', 'type', 'department'], 'General'),
    brand: pickStr(r, ['brand', 'company', 'make', 'manufacturer']),
    listName: pickStr(r, ['listName', 'list', 'warehouse', 'godown', 'store', 'location'], 'Main List'),
    unit: pickStr(r, ['unit', 'uom', 'measure', 'packUnit'], 'pcs'),
    costPrice: pickNum(r, ['costPrice', 'cost_price', 'cost', 'purchasePrice', 'purchase_price', 'purchaseRate', 'buyPrice', 'buyingPrice', 'buyRate', 'rate']) ?? 0,
    salePrice: pickNum(r, ['salePrice', 'sale_price', 'saleRate', 'price', 'sellPrice', 'sellingPrice', 'selling_price', 'retailPrice', 'retailRate', 'mrp', 'unitPrice', 'unit_price']) ?? 0,
    stockQty: pickNum(r, ['stockQty', 'stock_qty', 'qty', 'quantity', 'stock', 'count', 'currentStock', 'current_stock', 'availableQty', 'available_qty', 'qtyOnHand', 'onHand', 'openingStock', 'closingStock', 'balanceQty', 'pieces', 'pcs']) ?? 0,
    minStock: pickNum(r, ['minStock', 'min_stock', 'lowStock', 'reorderLevel', 'alertQty', 'minQty']) ?? 5,
    expiryDate: pickStr(r, ['expiryDate', 'expiry_date', 'expiry', 'expDate']) ? normalizeDate(pickField(r, ['expiryDate', 'expiry_date', 'expiry', 'expDate']), '') : undefined,
    damagedQty: pickNum(r, ['damagedQty', 'damaged_qty', 'damage', 'damaged']) ?? 0,
    parentProductId: pickStr(r, ['parentProductId', 'parent_product_id']) || undefined,
    parentDeductRatio: pickNum(r, ['parentDeductRatio', 'parent_deduct_ratio']) ?? undefined,
    autoAddTradeStock: toBool(r.autoAddTradeStock),
    archived: isArchived,
    updatedAt: safeIso(rawUpdated),
    createdAt: safeIso(rawCreated),
  };
}

function normalizeParty(
  r: Record<string, unknown>,
  businessId: string,
  defaultKind: 'customer' | 'supplier',
): {party: Party; hasExplicitBalance: boolean} {
  const now = new Date().toISOString();
  const rawKind = pickStr(r, ['kind', 'type', 'partyType', 'accountType', 'role'], defaultKind).toLowerCase();
  const kind: 'customer' | 'supplier' =
    rawKind.includes('sup') || rawKind.includes('vend') || rawKind.includes('dealer') ? 'supplier' : 'customer';

  const explicitBal = pickNum(r, [
    'balance',
    'closingBalance',
    'currentBalance',
    'netBalance',
    'totalDue',
    'due',
    'udhar',
    'remaining',
    'openingBalance',
    'amount',
  ]);

  return {
    party: {
      id: pickStr(r, ['id', '_id', 'partyId', 'customerId', 'supplierId']) || makeId('pty'),
      businessId,
      kind,
      name: pickStr(r, ['name', 'partyName', 'title', 'customerName', 'supplierName', 'accountName'], 'Unnamed Party'),
      phone: pickStr(r, ['phone', 'mobile', 'contact', 'whatsapp', 'phoneNumber']),
      address: pickStr(r, ['address', 'city', 'location']),
      balance: explicitBal ?? 0,
      creditLimit: pickNum(r, ['creditLimit', 'limit']) ?? 0,
      dueDate: pickStr(r, ['dueDate', 'reminderDate']) ? normalizeDate(pickField(r, ['dueDate', 'reminderDate']), '') : undefined,
      note: pickStr(r, ['note', 'notes', 'remarks', 'details']),
      updatedAt: str(r.updatedAt, now),
      createdAt: str(r.createdAt, now),
    },
    hasExplicitBalance: explicitBal !== null,
  };
}

function classifyLedgerEntry(r: Record<string, unknown>): {type: 'credit' | 'payment'; amount: number} {
  const rawType = pickStr(r, ['type', 'entryType', 'kind', 'txType', 'transactionType', 'direction', 'mode']).toLowerCase().trim();

  // Separate debit/credit or gave/got numeric columns (avoid `??` swallowing 0!)
  const payCol = pickNum(r, ['payment', 'paid', 'received', 'rcv', 'got', 'wasool', 'wasooli', 'jama', 'cashIn', 'inAmount', 'creditReceived']);
  const creditCol = pickNum(r, ['debit', 'dr', 'udhar', 'gave', 'given', 'diya', 'banam', 'billAmount', 'outAmount', 'dueAmount']);
  const genericCreditCol = pickNum(r, ['credit', 'cr']);
  const baseAmt = pickNum(r, ['amount', 'value', 'total', 'amt', 'entryAmount']);

  // 1) Explicit IPKbizpro exact types
  if (rawType === 'payment' || rawType === 'paid' || rawType === 'received' || rawType === 'jama' || rawType === 'wasool' || rawType === 'wasooli' || rawType === 'got' || rawType === 'cash_in' || rawType === 'inflow' || rawType === 'recovery' || rawType === 'deposit') {
    const amt = payCol && payCol > 0 ? payCol : baseAmt !== null ? Math.abs(baseAmt) : genericCreditCol !== null ? Math.abs(genericCreditCol) : creditCol !== null ? Math.abs(creditCol) : 0;
    return {type: 'payment', amount: amt};
  }
  if (rawType === 'credit' || rawType === 'debit' || rawType === 'udhar' || rawType === 'gave' || rawType === 'given' || rawType === 'diya' || rawType === 'banam' || rawType === 'bill' || rawType === 'sale' || rawType === 'cash_out' || rawType === 'outflow' || rawType === 'payable' || rawType === 'dr') {
    const amt = creditCol && creditCol > 0 ? creditCol : baseAmt !== null ? Math.abs(baseAmt) : genericCreditCol !== null ? Math.abs(genericCreditCol) : payCol !== null ? Math.abs(payCol) : 0;
    return {type: 'credit', amount: amt};
  }

  // 2) Inspect non-zero separate columns when type is blank or ambiguous
  if (payCol !== null && Math.abs(payCol) > 0 && !(creditCol !== null && Math.abs(creditCol) > 0)) {
    return {type: 'payment', amount: Math.abs(payCol)};
  }
  if (creditCol !== null && Math.abs(creditCol) > 0 && !(payCol !== null && Math.abs(payCol) > 0)) {
    return {type: 'credit', amount: Math.abs(creditCol)};
  }
  if (genericCreditCol !== null && Math.abs(genericCreditCol) > 0) {
    // In accounting exports (debit/credit pair), credit reduces receivable -> payment
    return {type: 'payment', amount: Math.abs(genericCreditCol)};
  }

  // 3) Fallback keyword match (strict words only — never substring 'in'!)
  const tokens = rawType.split(/[^a-z]+/).filter(Boolean);
  const payKeywords = new Set(['pay', 'payment', 'paid', 'rcv', 'receive', 'received', 'jama', 'wasool', 'wasooli', 'got', 'recovery', 'deposit', 'receipt', 'cr']);
  const isPay = tokens.some((t) => payKeywords.has(t));

  // If amount is negative and no explicit type, treat negative as payment
  if (!rawType && baseAmt !== null && baseAmt < 0) {
    return {type: 'payment', amount: Math.abs(baseAmt)};
  }

  return {
    type: isPay ? 'payment' : 'credit',
    amount: Math.abs(baseAmt ?? payCol ?? creditCol ?? genericCreditCol ?? 0),
  };
}

function normalizeLedger(
  r: Record<string, unknown>,
  businessId: string,
  fallbackParty?: {id: string; name: string; kind: 'customer' | 'supplier'},
): {entry: LedgerEntry; hasExplicitBalanceAfter: boolean} {
  const now = new Date().toISOString();
  const {type, amount} = classifyLedgerEntry(r);
  const explicitBalAfter = pickNum(r, ['balanceAfter', 'runningBalance', 'afterBalance', 'closingBalance', 'balance', 'newBalance']);
  const rawPartyKind = pickStr(r, ['partyKind', 'accountType', 'kind'], fallbackParty?.kind || '').toLowerCase();

  return {
    entry: {
      id: pickStr(r, ['id', '_id', 'entryId']) || makeId('ldg'),
      businessId,
      partyId: pickStr(r, ['partyId', 'customerId', 'supplierId', 'accountId']) || fallbackParty?.id || '',
      partyName: pickStr(r, ['partyName', 'customerName', 'supplierName', 'accountName', 'name'], fallbackParty?.name || 'Party'),
      partyKind: rawPartyKind.includes('sup') || rawPartyKind.includes('vend') ? 'supplier' : fallbackParty?.kind || 'customer',
      type,
      amount,
      balanceAfter: explicitBalAfter ?? 0,
      date: normalizeDate(pickField(r, ['date', 'entryDate', 'txDate', 'transactionDate', 'createdAt', 'timestamp'])),
      collector: pickStr(r, ['collector', 'actor', 'user', 'createdBy', 'staffName'], 'Imported'),
      deviceName: pickStr(r, ['deviceName', 'device'], 'Backup Import'),
      billRef: pickStr(r, ['billRef', 'ref', 'reference', 'invoiceNumber', 'billNo', 'invoiceNo']),
      note: pickStr(r, ['note', 'notes', 'details', 'description', 'remarks', 'narration', 'memo', 'title']),
      billNotes: pickStr(r, ['billNotes', 'itemsSummary', 'extraDetails', 'billDetails']),
      createdAt: str(r.createdAt, now),
    },
    hasExplicitBalanceAfter: explicitBalAfter !== null,
  };
}

function normalizeInvoice(r: Record<string, unknown>, businessId: string): Invoice {
  const now = new Date().toISOString();
  const rawItems = asArray(r.items || r.cart || r.lineItems);
  const total = pickNum(r, ['total', 'grandTotal', 'netTotal', 'amount']) ?? 0;
  const paidCash = pickNum(r, ['paidCash', 'cashPaid', 'paid']) ?? (r.paymentMethod === 'cash' ? total : 0);
  const paidBank = pickNum(r, ['paidBank', 'bankPaid']) ?? 0;
  const udharAmount = pickNum(r, ['udharAmount', 'creditAmount', 'due', 'remaining']) ?? Math.max(0, total - paidCash - paidBank);
  return {
    id: pickStr(r, ['id', '_id', 'invoiceId']) || makeId('inv'),
    businessId,
    number: pickStr(r, ['number', 'invoiceNumber', 'billNo']) || `IMP-${Math.floor(Math.random() * 9000 + 1000)}`,
    kind: pickStr(r, ['kind', 'type'], 'sale').toLowerCase().includes('ret') ? 'return' : 'sale',
    date: normalizeDate(pickField(r, ['date', 'invoiceDate', 'createdAt'])),
    partyId: pickStr(r, ['partyId', 'customerId']) || undefined,
    partyName: pickStr(r, ['partyName', 'customerName', 'customer'], 'Walk-in Customer'),
    items: rawItems.map((it) => {
      const qty = pickNum(it, ['qty', 'quantity']) ?? 1;
      const price = pickNum(it, ['unitPrice', 'price', 'rate']) ?? 0;
      const cost = pickNum(it, ['unitCost', 'cost']) ?? 0;
      const disc = pickNum(it, ['discount']) ?? 0;
      return {
        productId: pickStr(it, ['productId', 'itemId', 'id']),
        name: pickStr(it, ['name', 'productName', 'title'], 'Item'),
        sku: pickStr(it, ['sku']),
        barcode: pickStr(it, ['barcode']),
        qty,
        unitPrice: price,
        unitCost: cost,
        discount: disc,
        lineTotal: pickNum(it, ['lineTotal', 'total']) ?? qty * price - disc,
      };
    }),
    subtotal: pickNum(r, ['subtotal']) ?? total,
    discount: pickNum(r, ['discount']) ?? 0,
    taxEnabled: Boolean(r.taxEnabled || (pickNum(r, ['taxAmount', 'tax']) ?? 0) > 0),
    taxRate: pickNum(r, ['taxRate']) ?? 0,
    taxAmount: pickNum(r, ['taxAmount', 'tax']) ?? 0,
    total,
    paidCash,
    paidBank,
    udharAmount,
    profit: pickNum(r, ['profit']) ?? 0,
    note: pickStr(r, ['note', 'notes', 'remarks']),
    actor: pickStr(r, ['actor', 'createdBy'], 'Imported'),
    deviceName: pickStr(r, ['deviceName', 'device'], 'Backup Import'),
    createdAt: str(r.createdAt, now),
  };
}

const EXPENSE_KEYS = [
  'expenses', 'expense', 'expenseList', 'expenseEntries', 'expenseRecords', 'expenseHistory', 'expenseLogs', 'expenseData',
  'dailyExpenses', 'dailyExpense', 'dailyExp', 'dailyExpenseList', 'dailyExpenseEntries',
  'kharcha', 'kharchay', 'kharch', 'kharchaList', 'kharchaEntries', 'dailyKharcha', 'shopKharcha',
  'akhrajaat', 'akhrajat', 'akhrajatList', 'dailyAkhrajaat', 'dailyAkhrajat',
  'roznamchaExpenses', 'cashbookExpenses', 'cashExpenses', 'shopExpenses', 'extraExpenses',
  'masham', 'mashamExpenses', 'foodExpenses', 'kitchenExpenses', 'khanaExpenses',
  'expensesJson', 'expenseJson', 'kharchaJson', 'akhrajaatJson', 'akhrajatJson',
  'spendings', 'spending', 'spends', 'outflows',
  // Urdu script keys
  'اخراجات', 'خرچہ', 'خرچے', 'مشام', 'کھانا',
];

function collectExpenseRecords(
  root: Record<string, unknown>,
  extraRoot?: Record<string, unknown>,
): {records: Record<string, unknown>[]; matchedKeys: string[]} {
  const wanted = new Set(EXPENSE_KEYS.map(normalizeKey));
  const containerKeys = new Set(NESTED_ARRAY_CONTAINERS.map(normalizeKey));
  const matchedKeys = new Set<string>();
  const visited = new WeakSet<object>();
  const results: Record<string, unknown>[] = [];
  const seenSig = new Set<string>();

  const pushUnique = (items: Record<string, unknown>[], label: string) => {
    let added = 0;
    for (const it of items) {
      let sig = '';
      try { sig = JSON.stringify(it); } catch { /* ignore */ }
      if (sig && seenSig.has(sig)) continue;
      if (sig) seenSig.add(sig);
      results.push(it);
      added += 1;
    }
    if (added > 0) matchedKeys.add(label);
  };

  const scan = (node: Record<string, unknown>, depth: number, prefix: string) => {
    if (!node || typeof node !== 'object' || visited.has(node) || depth > 3) return;
    visited.add(node);
    for (const [k, v] of Object.entries(node)) {
      const nk = normalizeKey(k);
      const path = prefix ? `${prefix}.${k}` : k;
      if (wanted.has(nk)) {
        const parsedVal = tryParseJsonString(v);
        if (Array.isArray(parsedVal)) {
          pushUnique(parsedVal.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[], path);
        } else if (parsedVal && typeof parsedVal === 'object') {
          const obj = parsedVal as Record<string, unknown>;
          let found = false;
          for (const [ck, cv] of Object.entries(obj)) {
            if (containerKeys.has(normalizeKey(ck))) {
              const inner = asArray(cv);
              if (inner.length > 0) {
                pushUnique(inner, `${path}.${ck}`);
                found = true;
              }
            }
          }
          if (!found) {
            const mapped = asArray(obj);
            if (mapped.length > 0) pushUnique(mapped, path);
          }
        }
        continue;
      }
      if (depth < 3 && v && typeof v === 'object' && !Array.isArray(v)) {
        const skip = new Set(['products', 'parties', 'invoices', 'purchases', 'ledgerentries', 'diary', 'auditlogs', 'trash', 'settings', 'businesses']);
        if (!skip.has(nk)) scan(v as Record<string, unknown>, depth + 1, path);
      }
    }
  };

  scan(root, 0, '');
  if (extraRoot && extraRoot !== root) scan(extraRoot, 0, '');
  return {records: results, matchedKeys: Array.from(matchedKeys)};
}

const DIARY_KEYS = [
  'diary', 'diaries', 'diaryNotes', 'diaryNote', 'diaryEntries', 'diaryEntry',
  'diaryList', 'diaryData', 'diaryRecords', 'diaryHistory', 'diaryLogs', 'diaryJson',
  'dailyDiary', 'personalDiary', 'shopDiary', 'workDiary', 'businessDiary',
  'notes', 'note', 'noteList', 'notesList', 'notesData', 'notesJson', 'dailyNotes',
  'reminders', 'reminder', 'reminderList', 'remindersList', 'remindersJson',
  'memos', 'memo', 'memoList', 'journal', 'journals', 'journalEntries',
  'yaddasht', 'yadDasht', 'yaddashtList', 'waqiat', 'tasks', 'todos', 'todoList',
  // Urdu script keys
  'ڈائری', 'یادداشت', 'نوٹس', 'روزانہ نوٹس',
];

function collectDiaryRecords(
  root: Record<string, unknown>,
  extraRoot?: Record<string, unknown>,
): {records: Record<string, unknown>[]; matchedKeys: string[]} {
  const wanted = new Set(DIARY_KEYS.map(normalizeKey));
  const containerKeys = new Set(NESTED_ARRAY_CONTAINERS.map(normalizeKey));
  const matchedKeys = new Set<string>();
  const visited = new WeakSet<object>();
  const results: Record<string, unknown>[] = [];
  const seenSig = new Set<string>();

  const pushUnique = (items: Record<string, unknown>[], label: string) => {
    let added = 0;
    for (const it of items) {
      let sig = '';
      try { sig = JSON.stringify(it); } catch { /* ignore */ }
      if (sig && seenSig.has(sig)) continue;
      if (sig) seenSig.add(sig);
      results.push(it);
      added += 1;
    }
    if (added > 0) matchedKeys.add(label);
  };

  const scan = (node: Record<string, unknown>, depth: number, prefix: string) => {
    if (!node || typeof node !== 'object' || visited.has(node) || depth > 4) return;
    visited.add(node);
    for (const [k, v] of Object.entries(node)) {
      const nk = normalizeKey(k);
      const path = prefix ? `${prefix}.${k}` : k;
      if (wanted.has(nk)) {
        const parsedVal = tryParseJsonString(v);
        if (Array.isArray(parsedVal)) {
          // Support arrays of plain strings OR note objects
          const objs: Record<string, unknown>[] = [];
          parsedVal.forEach((x, idx) => {
            if (x && typeof x === 'object' && !Array.isArray(x)) {
              objs.push(x as Record<string, unknown>);
            } else if (typeof x === 'string' && x.trim()) {
              objs.push({id: `dry_str_${nk}_${idx}`, title: x.trim().slice(0, 48), body: x.trim()});
            }
          });
          pushUnique(objs, path);
        } else if (parsedVal && typeof parsedVal === 'object') {
          const obj = parsedVal as Record<string, unknown>;
          let found = false;
          for (const [ck, cv] of Object.entries(obj)) {
            if (containerKeys.has(normalizeKey(ck))) {
              const inner = asArray(cv);
              if (inner.length > 0) {
                pushUnique(inner, `${path}.${ck}`);
                found = true;
              }
            }
          }
          if (!found) {
            const mapped = asArray(obj);
            if (mapped.length > 0) pushUnique(mapped, path);
          }
        } else if (typeof parsedVal === 'string' && parsedVal.trim().length > 0 && nk !== 'note' && nk !== 'memo') {
          pushUnique([{id: `dry_txt_${nk}`, title: k, body: parsedVal.trim()}], path);
        }
        continue;
      }
      const decoded = tryParseJsonString(v);
      if (depth < 4 && decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
        const skip = new Set(['products', 'parties', 'invoices', 'purchases', 'ledgerentries', 'expenses', 'roznamcha', 'auditlogs', 'trash', 'settings', 'businesses']);
        if (!skip.has(nk)) scan(decoded as Record<string, unknown>, depth + 1, path);
      }
    }
  };

  scan(root, 0, '');
  if (extraRoot && extraRoot !== root) scan(extraRoot, 0, '');
  return {records: results, matchedKeys: Array.from(matchedKeys)};
}

function buildJsonDiagnostics(
  rawParsed: Record<string, unknown>,
  roznamchaMatchedKeys: string[],
  expenseMatchedKeys: string[],
  diaryMatchedKeys: string[] = [],
): JsonDiagnosticReport {
  const arrays: {key: string; count: number; sampleKeys: string[]}[] = [];
  const visited = new WeakSet<object>();

  const inspect = (obj: Record<string, unknown>, depth: number, prefix: string) => {
    if (!obj || typeof obj !== 'object' || visited.has(obj) || depth > 2) return;
    visited.add(obj);
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      const decoded = tryParseJsonString(v);
      if (Array.isArray(decoded)) {
        const firstObj = decoded.find((x) => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown> | undefined;
        arrays.push({
          key: path,
          count: decoded.length,
          sampleKeys: firstObj ? Object.keys(firstObj).slice(0, 12) : [],
        });
      } else if (decoded && typeof decoded === 'object' && depth < 2) {
        inspect(decoded as Record<string, unknown>, depth + 1, path);
      }
    }
  };

  inspect(rawParsed, 0, '');
  return {
    topLevelKeys: Object.keys(rawParsed).slice(0, 25),
    arrays: arrays.slice(0, 20),
    roznamchaMatchedKeys,
    expenseMatchedKeys,
    diaryMatchedKeys,
  };
}

function extractNestedExpensesFromRoznamcha(
  rozRawRecords: Record<string, unknown>[],
  businessId: string,
): Expense[] {
  const out: Expense[] = [];
  const nestedKeys = new Set([
    'expenses', 'expenselist', 'expenseitems', 'expenseentries', 'dailyexpenses',
    'kharcha', 'kharchay', 'akhrajaat', 'akhrajat', 'masham', 'items', 'entries',
    'detailslist', 'expensesjson', 'kharchajson', 'akhrajatjson',
  ]);
  for (const r of rozRawRecords) {
    const parentDate = extractRoznamchaDate(r);
    for (const [k, v] of Object.entries(r)) {
      if (!nestedKeys.has(normalizeKey(k))) continue;
      const arr = asArray(v);
      for (const item of arr) {
        const amt = pickNum(item, ['amount', 'value', 'cost', 'amt', 'total', 'price', 'rupees', 'rs']) ?? 0;
        if (amt <= 0) continue;
        const normalized = normalizeExpense(
          {
            ...item,
            date: item.date ?? item.entryDate ?? item.dateKey ?? item.dateMillis ?? parentDate,
          },
          businessId,
        );
        out.push(normalized);
      }
    }
  }
  return out;
}

function normalizeExpense(r: Record<string, unknown>, businessId: string): Expense {
  const now = new Date().toISOString();
  const title = pickStr(
    r,
    ['title', 'name', 'item', 'itemName', 'reason', 'particular', 'particulars', 'kharchaName', 'expenseName', 'description', 'desc', 'details', 'label', 'subject', 'memo', 'text', 'category'],
    'Expense',
  );
  const note = pickStr(r, ['note', 'notes', 'remarks', 'remark', 'comment', 'details']);
  const rawCat = pickStr(r, ['category', 'cat', 'group', 'tag', 'expenseCategory'], '').trim();
  const rawScope = pickStr(r, ['scope', 'kind', 'type', 'expenseType'], 'shop').toLowerCase();

  const smart = detectSmartExpenseCategory(`${title} ${note} ${rawCat}`);
  const isGenericCat =
    !rawCat ||
    ['other', 'general', 'expense', 'expenses', 'daily', 'cashbook', 'roznamcha', 'kharcha', 'misc', 'uncategorized'].includes(
      rawCat.toLowerCase(),
    );
  const category = isGenericCat ? smart.category : rawCat;

  const isExtra =
    rawScope.includes('extra') ||
    rawScope.includes('salary') ||
    rawScope.includes('personal') ||
    rawScope.includes('home') ||
    smart.scopeHint === 'extra';

  const dateRaw = pickField(r, ['date', 'dateStr', 'dateKey', 'entryDate', 'recordDate', 'dateMillis', 'timestamp', 'createdAt', '_mapKey']);
  const parsedDate = dateRaw !== undefined ? tryNormalizeDate(dateRaw) ?? todayIso() : todayIso();

  return {
    id: pickStr(r, ['id', '_id', 'expenseId']) || makeId('exp'),
    businessId,
    category,
    scope: isExtra ? 'extra' : 'shop',
    title,
    amount: Math.abs(pickNum(r, ['amount', 'value', 'cost', 'amt', 'total', 'price', 'rupees', 'rs']) ?? 0),
    date: parsedDate,
    accountId: pickStr(r, ['accountId']) || undefined,
    note: note && note !== title ? note : '',
    actor: pickStr(r, ['actor', 'user', 'username', 'createdBy', 'staffName'], 'Imported'),
    deviceName: pickStr(r, ['deviceName', 'device'], 'Backup Import'),
    createdAt: str(r.createdAt, now),
  };
}

const ROZNAMCHA_DATE_KEYS = [
  'date', 'dateStr', 'dateString', 'dateKey', 'dayKey', 'dateIso', 'isoDate',
  'entryDate', 'recordDate', 'businessDate', 'cashDate', 'reportDate',
  'dayDate', 'closingDate', 'rozDate', 'day', '_mapKey',
  'dateMillis', 'timeMillis', 'epochMs', 'timestamp', 'time',
  'createdAt', 'updatedAt', 'savedAt', 'id', '_id',
];

function extractRoznamchaDate(r: Record<string, unknown>): string {
  const map = new Map<string, unknown>();
  for (const [k, v] of Object.entries(r)) {
    map.set(normalizeKey(k), v);
  }
  for (const key of ROZNAMCHA_DATE_KEYS) {
    const raw = map.get(normalizeKey(key));
    if (hasValue(raw)) {
      const parsed = tryNormalizeDate(raw);
      if (parsed) return parsed;
    }
  }
  return todayIso();
}

function rozRichness(d: RoznamchaDay): number {
  let score = 0;
  if (d.openingBalance !== 0) score += 2;
  if (d.endingBalance !== 0) score += 2;
  if (d.calculatedSale !== 0) score += 3;
  if (d.shopExpenses !== 0) score += 1;
  if (d.extraExpenses !== 0) score += 1;
  if (d.cashToBank !== 0) score += 1;
  if (d.otherOutflow !== 0) score += 1;
  if (d.pocketMorning !== 0) score += 1;
  if (d.pocketNight !== 0) score += 1;
  if (d.note) score += 1;
  return score;
}

function normalizeRoznamcha(r: Record<string, unknown>, businessId: string): {day: RoznamchaDay; isTxStyle: boolean} {
  const openingRaw = pickNum(r, [
    'openingBalance', 'starting', 'startingBalance', 'startingCash', 'opening',
    'startBalance', 'startCash', 'openingCash', 'openBalance', 'openCash',
    'prevBalance', 'previousBalance', 'subah', 'morningCash', 'morningBalance',
    'gallaStart', 'gallaMorning', 'initialCash', 'initialBalance', 'carryForward', 'bf', 'broughtForward',
  ]);
  const endingRaw = pickNum(r, [
    'endingBalance', 'ending', 'closing', 'endBalance', 'endCash',
    'closingCash', 'closingBalance', 'finalBalance', 'finalCash',
    'raat', 'nightCash', 'nightBalance', 'gallaEnd', 'gallaNight',
    'currentCash', 'cashInHand', 'handCash', 'drawerCash', 'cf', 'carriedForward',
  ]);
  const pocketMorningRaw = pickNum(r, [
    'pocketMorning', 'pocketAtMorning', 'packetAtMorning', 'packetMorning',
    'morningPocket', 'morningPacket', 'jaibMorning', 'pocketStart', 'pocketIn',
    'ownerPocketMorning', 'personalMorning', 'openingPocket', 'startPocket',
  ]);
  const pocketNightRaw = pickNum(r, [
    'pocketNight', 'pocketAtNight', 'packetAtNight', 'packetNight',
    'nightPocket', 'nightPacket', 'jaibNight', 'pocketEnd', 'pocketOut', 'pocket',
    'ownerPocket', 'ownerPocketNight', 'personalNight', 'homeCash', 'drawing', 'drawings',
    'withdrawal', 'withdrawals', 'cashDrawn', 'cashWithdrawn', 'closingPocket', 'endPocket',
  ]);
  const cashToBankRaw = pickNum(r, [
    'cashToBank', 'bankDeposit', 'deposited', 'toBank', 'bank',
    'depositToBank', 'bankTransfer', 'cashDeposited', 'bankAmount', 'onlineDeposit', 'depositedCash',
  ]);
  const supplierPaidRaw = pickNum(r, [
    'supplierPaid', 'supplier', 'supplierPayment', 'suppliersPaid', 'paidToSupplier',
    'supplierAmount', 'supplier_amount', 'dealerPaid', 'vendorPaid', 'suppliersTotal',
  ]);
  const easypaisaRaw = pickNum(r, [
    'easypaisa', 'easyPaisa', 'easy_paisa', 'ep', 'jazzcash', 'jazzCash',
    'digitalWallet', 'onlinePayment', 'onlineCash', 'wallet', 'mobileWallet',
  ]);
  const otherOutflowRaw = pickNum(r, [
    'otherOutflow', 'outflow', 'cashOut', 'otherPaid', 'paidOut',
    'payments', 'totalOutflow', 'totalCashOut', 'cashPaid', 'otherPayment', 'otherPayments',
    'outgoing', 'outAmount', 'payout', 'payouts',
  ]);
  const shopExpensesRaw = pickNum(r, [
    'shopExpenses', 'shopExpense', 'shopExp', 'expenses', 'expense',
    'dailyExpenses', 'dailyExpense', 'kharcha', 'totalExpense', 'totalExpenses',
    'regularExpenses', 'businessExpenses', 'shopKharcha', 'exp',
  ]);
  const extraExpensesRaw = pickNum(r, [
    'extraExpenses', 'extraExpense', 'extraExp', 'salaryExpenses', 'salaryExpense',
    'salary', 'salaries', 'personalExpense', 'personalExpenses', 'homeExpense', 'homeExpenses',
    'otherExpense', 'otherExpenses', 'staffSalary', 'tankhwah', 'extraKharcha',
  ]);
  const explicitDiffRaw = pickNum(r, [
    'difference', 'defference', 'diff', 'netDiff', 'cashDiff', 'pocketDiff', 'pocketDifference',
  ]);
  const explicitSale = pickNum(r, [
    'calculatedSale', 'calcSale', 'shopSale', 'shopSell', 'shop_sale', 'shop_sell',
    'sale', 'totalSale', 'totalSales', 'dailySale', 'dailySales', 'netSale', 'netSales',
    'sales', 'cashSale', 'cashSales', 'todaySale', 'daySale', 'grossSale', 'grossSales',
    'revenue', 'turnover', 'totalIncome', 'income',
  ]);

  // Extract structured supplier payments list if present
  const rawSupList = pickField(r, ['supplierPayments', 'suppliers', 'supplierList', 'vendorPayments']);
  const supplierPayments: {id: string; name: string; amount: number; note?: string}[] = [];
  if (Array.isArray(rawSupList)) {
    rawSupList.forEach((sp, i) => {
      if (sp && typeof sp === 'object' && !Array.isArray(sp)) {
        const rec = sp as Record<string, unknown>;
        const sName = pickStr(rec, ['name', 'supplierName', 'supplier', 'vendor', 'partyName', 'title']);
        const sAmt = pickNum(rec, ['amount', 'paid', 'value', 'amt']) ?? 0;
        if (sName || sAmt > 0) {
          supplierPayments.push({
            id: pickStr(rec, ['id']) || `sup_${i}_${Date.now()}`,
            name: sName || 'Supplier',
            amount: Math.abs(sAmt),
            note: pickStr(rec, ['note', 'details', 'remarks']) || undefined,
          });
        }
      }
    });
  }
  const supListTotal = supplierPayments.reduce((s, x) => s + x.amount, 0);

  const itemsSummaryRaw = pickStr(r, [
    'itemsSummary', 'itemsSupplier', 'items_supplier', 'itemNames', 'itemsList', 'supplierName', 'supplierNames',
  ]);
  const rawItemsField = pickField(r, ['items', 'expenseItems', 'dailyItems', 'kharchaItems']);
  const itemNamesFromArr = Array.isArray(rawItemsField)
    ? rawItemsField
        .map((it) => {
          if (typeof it === 'string') return it.trim();
          if (it && typeof it === 'object') {
            const rec = it as Record<string, unknown>;
            return pickStr(rec, ['name', 'title', 'item', 'itemName', 'description']);
          }
          return '';
        })
        .filter(Boolean)
    : [];
  const itemsSummary = [
    itemsSummaryRaw,
    itemNamesFromArr.join(', '),
    supplierPayments.map((s) => s.name).filter(Boolean).join(', '),
  ]
    .filter(Boolean)
    .join(' · ');

  const txCashIn = pickNum(r, ['cashIn', 'inflow', 'inAmount', 'received', 'jama', 'credit', 'receipt']);
  const txAmount = pickNum(r, ['amount', 'value', 'amt']);
  const txType = pickStr(r, ['type', 'txType', 'entryType', 'kind', 'direction', 'mode']).toLowerCase();

  const hasSummaryFields =
    openingRaw !== null ||
    endingRaw !== null ||
    explicitSale !== null ||
    pocketMorningRaw !== null ||
    pocketNightRaw !== null ||
    cashToBankRaw !== null ||
    supplierPaidRaw !== null ||
    easypaisaRaw !== null ||
    shopExpensesRaw !== null ||
    extraExpensesRaw !== null ||
    explicitDiffRaw !== null;

  const isTxStyle = !hasSummaryFields && (txCashIn !== null || txAmount !== null || otherOutflowRaw !== null);

  let opening = openingRaw ?? 0;
  let ending = endingRaw ?? 0;
  const pocketMorning = pocketMorningRaw ?? opening;
  const pocketNight = pocketNightRaw ?? ending;
  if (opening === 0 && pocketMorning > 0) opening = pocketMorning;
  if (ending === 0 && pocketNight > 0) ending = pocketNight;

  const cashToBank = cashToBankRaw ?? 0;
  let otherOutflow = otherOutflowRaw ?? 0;
  const shopExpenses = shopExpensesRaw ?? 0;
  const extraExpenses = extraExpensesRaw ?? 0;
  const supplierPaid = supplierPaidRaw !== null ? Math.abs(supplierPaidRaw) : supListTotal;
  const easypaisa = easypaisaRaw ?? 0;
  const difference =
    explicitDiffRaw !== null ? explicitDiffRaw : Math.round((pocketNight - pocketMorning) * 100) / 100;

  let calculatedSale = 0;
  let totalOutflow = 0;
  if (isTxStyle) {
    const isOut =
      txType.includes('out') ||
      txType.includes('exp') ||
      txType.includes('pay') ||
      txType.includes('dr') ||
      txType.includes('debit') ||
      txType.includes('kharch');
    if (txCashIn !== null) calculatedSale += Math.abs(txCashIn);
    if (otherOutflowRaw !== null) otherOutflow = Math.abs(otherOutflowRaw);
    if (txAmount !== null && txCashIn === null && otherOutflowRaw === null) {
      if (isOut || txAmount < 0) otherOutflow += Math.abs(txAmount);
      else calculatedSale += Math.abs(txAmount);
    }
    totalOutflow = Math.round((shopExpenses + supplierPaid + extraExpenses + cashToBank + otherOutflow) * 100) / 100;
    ending = Math.round((opening + calculatedSale - totalOutflow) * 100) / 100;
  } else {
    totalOutflow = Math.round((shopExpenses + supplierPaid + extraExpenses + cashToBank + otherOutflow) * 100) / 100;
    // Always honor the exact sale figure stored in the backup file when present!
    calculatedSale =
      explicitSale !== null
        ? explicitSale
        : Math.round((difference + shopExpenses + supplierPaid + cashToBank + otherOutflow + easypaisa) * 100) / 100;
  }

  const date = extractRoznamchaDate(r);
  const rawNote = pickStr(r, ['note', 'notes', 'remarks', 'remark', 'details', 'detail', 'description', 'desc', 'summary', 'comment', 'comments', 'memo', 'text', 'narration', 'title']);

  // Keep any extra unmapped cash/total numbers visible in the note so nothing from the file disappears
  const extraNotes: string[] = [];
  const rawRecovery = pickNum(r, ['recovery', 'wasooli', 'udharRecovery', 'collection']);
  if (rawRecovery !== null && rawRecovery !== 0) extraNotes.push(`Recovery: ${rawRecovery}`);
  const rawUdhar = pickNum(r, ['udhar', 'creditGiven', 'creditSale']);
  if (rawUdhar !== null && rawUdhar !== 0) extraNotes.push(`Udhar: ${rawUdhar}`);
  const rawPurchase = pickNum(r, ['purchase', 'purchases', 'maal']);
  if (rawPurchase !== null && rawPurchase !== 0) extraNotes.push(`Purchase: ${rawPurchase}`);
  const combinedNote = [rawNote, ...extraNotes].filter(Boolean).join(' · ');

  const rawUpdated = pickField(r, ['updatedAt', 'modifiedAt', 'savedAt', 'createdAt', 'timestamp']);
  const updatedAt = rawUpdated ? str(rawUpdated, new Date().toISOString()) : new Date().toISOString();

  return {
    isTxStyle,
    day: {
      id: date,
      businessId,
      date,
      openingBalance: Number.isFinite(opening) ? opening : 0,
      endingBalance: Number.isFinite(ending) ? ending : 0,
      pocketMorning: Number.isFinite(pocketMorning) ? pocketMorning : 0,
      pocketNight: Number.isFinite(pocketNight) ? pocketNight : 0,
      cashToBank: Number.isFinite(cashToBank) ? cashToBank : 0,
      otherOutflow: Number.isFinite(otherOutflow) ? otherOutflow : 0,
      shopExpenses: Number.isFinite(shopExpenses) ? shopExpenses : 0,
      extraExpenses: Number.isFinite(extraExpenses) ? extraExpenses : 0,
      supplierPaid: Number.isFinite(supplierPaid) ? supplierPaid : 0,
      supplierPayments,
      easypaisa: Number.isFinite(easypaisa) ? easypaisa : 0,
      difference: Number.isFinite(difference) ? difference : 0,
      totalOutflow: Number.isFinite(totalOutflow) ? totalOutflow : 0,
      itemsSummary,
      note: combinedNote,
      calculatedSale: Number.isFinite(calculatedSale) ? calculatedSale : 0,
      actor: pickStr(r, ['actor', 'user', 'username', 'userName', 'createdBy', 'savedBy', 'staffName']) || undefined,
      deviceName: pickStr(r, ['deviceName', 'device']) || undefined,
      updatedAt,
    },
  };
}

function buildRoznamchaList(
  rawRecords: Record<string, unknown>[],
  businessId: string,
): {days: RoznamchaDay[]; aggregatedTxCount: number} {
  const rozMap = new Map<string, RoznamchaDay>();
  const txAggDates = new Set<string>();
  let aggregatedTxCount = 0;

  for (const r of rawRecords) {
    const {day, isTxStyle} = normalizeRoznamcha(r, businessId);
    const existing = rozMap.get(day.date);

    if (!existing) {
      rozMap.set(day.date, day);
      if (isTxStyle) {
        txAggDates.add(day.date);
        aggregatedTxCount += 1;
      }
      continue;
    }

    if (isTxStyle && txAggDates.has(day.date)) {
      // Aggregate multiple transaction-style cashbook entries on the same day
      const mergedNote = [existing.note, day.note].filter(Boolean).join(' | ');
      const nextSale = Math.round((existing.calculatedSale + day.calculatedSale) * 100) / 100;
      const nextOut = Math.round((existing.otherOutflow + day.otherOutflow) * 100) / 100;
      const nextShopExp = Math.round((existing.shopExpenses + day.shopExpenses) * 100) / 100;
      const nextExtraExp = Math.round((existing.extraExpenses + day.extraExpenses) * 100) / 100;
      const nextBank = Math.round((existing.cashToBank + day.cashToBank) * 100) / 100;
      rozMap.set(day.date, {
        ...existing,
        calculatedSale: nextSale,
        otherOutflow: nextOut,
        shopExpenses: nextShopExp,
        extraExpenses: nextExtraExp,
        cashToBank: nextBank,
        endingBalance: Math.round((existing.openingBalance + nextSale - nextOut - nextShopExp - nextExtraExp - nextBank - existing.pocketNight) * 100) / 100,
        note: mergedNote,
        updatedAt: day.updatedAt > existing.updatedAt ? day.updatedAt : existing.updatedAt,
      });
      aggregatedTxCount += 1;
      continue;
    }

    // For daily summary duplicates on the same date, prefer the richer record (or newer when equally rich)
    const existingScore = rozRichness(existing);
    const incomingScore = rozRichness(day);
    if (incomingScore > existingScore || (incomingScore === existingScore && day.updatedAt >= existing.updatedAt)) {
      rozMap.set(day.date, {
        ...day,
        note: day.note || existing.note,
      });
      if (!isTxStyle) txAggDates.delete(day.date);
    }
  }

  const days = Array.from(rozMap.values()).sort((a, b) => b.date.localeCompare(a.date));
  return {days, aggregatedTxCount};
}

function normalizeFullBundle(
  rawBundle: Record<string, unknown>,
  bizId: string,
  extraRoot?: Record<string, unknown>,
  warnings?: string[],
): BusinessDataBundle {
  const base = createEmptyBundle(bizId);
  const next: BusinessDataBundle = {
    ...base,
    ...(rawBundle as Partial<BusinessDataBundle>),
  };

  // Ensure every array key exists and is an array
  const arrayKeys: (keyof BusinessDataBundle)[] = [
    'products', 'stockMovements', 'invoices', 'purchases', 'restockOrders',
    'parties', 'ledgerEntries', 'accounts', 'cashTransactions', 'expenses',
    'roznamcha', 'diary', 'staff', 'auditLogs', 'trash', 'devices',
    'conflicts', 'escrow', 'categories',
  ];
  for (const k of arrayKeys) {
    if (!Array.isArray(next[k])) {
      (next as unknown as Record<string, unknown>)[k] = [];
    }
  }

  // Always scan & normalize Roznamcha (including alternate Kotlin field names)
  const {records: rozRecords, matchedKeys} = collectRoznamchaRecords(rawBundle, extraRoot);
  if (rozRecords.length > 0) {
    const {days, aggregatedTxCount} = buildRoznamchaList(rozRecords, bizId);
    next.roznamcha = days;
    if (warnings && matchedKeys.some((k) => normalizeKey(k) !== 'roznamcha')) {
      warnings.push(`Recovered ${days.length} Roznamcha day(s) from: ${matchedKeys.join(', ')}.`);
    }
    if (warnings && aggregatedTxCount > 0) {
      warnings.push(`Aggregated ${aggregatedTxCount} transaction-style Roznamcha entries by date.`);
    }
  } else if (next.roznamcha.length > 0) {
    const {days} = buildRoznamchaList(next.roznamcha as unknown as Record<string, unknown>[], bizId);
    next.roznamcha = days;
  }

  // Always scan & normalize Diary (including alternate Kotlin field names)
  const {records: diaryRecords, matchedKeys: dKeys} = collectDiaryRecords(rawBundle, extraRoot);
  if (diaryRecords.length > 0) {
    const dMap = new Map<string, DiaryNote>();
    for (const d of next.diary) {
      dMap.set(d.id, normalizeDiary(d as unknown as Record<string, unknown>, bizId));
    }
    for (const r of diaryRecords) {
      const normalized = normalizeDiary(r, bizId);
      dMap.set(normalized.id, normalized);
    }
    next.diary = Array.from(dMap.values()).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    if (warnings && dKeys.some((k) => normalizeKey(k) !== 'diary')) {
      warnings.push(`Recovered ${next.diary.length} Diary note(s) from: ${dKeys.join(', ')}.`);
    }
  } else if (next.diary.length > 0) {
    next.diary = next.diary
      .map((d) => normalizeDiary(d as unknown as Record<string, unknown>, bizId))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }

  return next;
}

const DIARY_DATE_KEYS = [
  'date', 'dateStr', 'dateKey', 'entryDate', 'noteDate', 'diaryDate',
  'day', '_mapKey', 'dateMillis', 'timeMillis', 'timestamp', 'createdAt', 'updatedAt', 'savedAt',
];

function extractDiaryDate(r: Record<string, unknown>): string {
  const map = new Map<string, unknown>();
  for (const [k, v] of Object.entries(r)) {
    map.set(normalizeKey(k), v);
  }
  for (const key of DIARY_DATE_KEYS) {
    const raw = map.get(normalizeKey(key));
    if (hasValue(raw)) {
      const parsed = tryNormalizeDate(raw);
      if (parsed) return parsed;
    }
  }
  return todayIso();
}

function normalizeDiary(r: Record<string, unknown>, businessId: string): DiaryNote {
  const now = new Date().toISOString();
  const date = extractDiaryDate(r);
  const baseBody = pickStr(r, [
    'body', 'text', 'content', 'note', 'notes', 'description', 'desc',
    'details', 'detail', 'memo', 'message', 'entry', 'remarks', 'remark', 'summary', 'yaddasht',
  ]);
  const amt = pickNum(r, ['amount', 'value', 'total', 'amt', 'cash', 'price', 'debit', 'credit']);
  const entryKind = pickStr(r, ['type', 'kind', 'category', 'status']);
  const partyName = pickStr(r, ['partyName', 'customerName', 'supplierName']);
  const extras: string[] = [];
  if (partyName) extras.push(`Party: ${partyName}`);
  if (amt !== null) extras.push(`Amount: ${amt}`);
  if (entryKind && !['note', 'diary', 'reminder'].includes(entryKind.toLowerCase())) {
    extras.push(`Type: ${entryKind}`);
  }
  const fullBody = [baseBody, extras.join(' · ')].filter(Boolean).join('\n');

  const rawReminder = pickField(r, ['reminderDate', 'reminder', 'dueDate', 'remindAt', 'reminderMillis']);
  const parsedReminder = rawReminder !== undefined ? tryNormalizeDate(rawReminder) ?? undefined : undefined;
  const rawCreated = pickField(r, ['createdAt', 'timestamp', 'dateMillis', 'savedAt']);
  const createdAt =
    typeof rawCreated === 'number' && Number.isFinite(rawCreated) && rawCreated >= 100000000
      ? new Date(rawCreated > 1e12 ? rawCreated : rawCreated * 1000).toISOString()
      : str(rawCreated, now);

  return {
    id: pickStr(r, ['id', '_id', 'noteId', 'diaryId']) || makeId('dry'),
    businessId,
    date,
    title: pickStr(r, ['title', 'heading', 'subject', 'partyName', 'name', 'label'], `Note ${date}`),
    body: fullBody,
    voiceTranscript: pickStr(r, ['voiceTranscript', 'transcript', 'voice', 'audioText']) || undefined,
    photoDataUrl: pickStr(r, ['photoDataUrl', 'photo', 'image', 'attachment', 'imageUri']) || undefined,
    reminderDate: parsedReminder,
    completed: Boolean(r.completed || r.done || r.isDone || r.checked),
    createdAt,
  };
}

export function parseAnyBackupJson(
  rawText: string,
  activeBusiness: BusinessProfile,
): ParsedBackupResult {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  const rawParsed = JSON.parse(cleaned) as unknown;
  const warnings: string[] = [];

  if (!rawParsed || typeof rawParsed !== 'object') {
    throw new Error('JSON file must contain an object or array.');
  }

  // Case 0: Top-level JSON array (e.g., exported cashbook/roznamcha table alone)
  if (Array.isArray(rawParsed)) {
    const arr = rawParsed.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[];
    if (arr.length > 0 && arr.some(looksLikeRoznamchaRecord)) {
      const bizId = activeBusiness.id;
      const bundle = createEmptyBundle(bizId);
      const {days, aggregatedTxCount} = buildRoznamchaList(arr, bizId);
      bundle.roznamcha = days;
      if (aggregatedTxCount > 0) {
        warnings.push(`Aggregated ${aggregatedTxCount} transaction-style cashbook entries by date.`);
      }
      return {
        format: 'generic_json',
        businesses: [activeBusiness],
        bundles: {[bizId]: bundle},
        counts: {roznamcha: days.length},
        totalRecords: days.length,
        warnings,
      };
    }
    throw new Error('JSON array did not contain recognizable cashbook/roznamcha records.');
  }

  const parsed = rawParsed as Record<string, unknown>;

  // Case 1: Native IPKbizpro full backup (supports businesses as array or map, AND normalizes Kotlin aliases)
  const rawBiz = parsed.businesses;
  const rawBundles = parsed.allBundles || parsed.bundles;
  if (rawBundles && typeof rawBundles === 'object' && !Array.isArray(rawBundles)) {
    const rawBundleEntries = Object.entries(rawBundles as Record<string, unknown>);
    if (rawBiz || rawBundleEntries.length > 0) {
      let businesses = rawBiz
        ? (Array.isArray(rawBiz) ? rawBiz : Object.values(rawBiz as Record<string, unknown>))
            .filter((b): b is BusinessProfile => Boolean(b && typeof b === 'object' && (b as BusinessProfile).id && (b as BusinessProfile).name))
        : [];
      if (businesses.length === 0) {
        businesses = [activeBusiness];
      }
      const bundles: Record<string, BusinessDataBundle> = {};
      const counts: Record<string, number> = {};
      let total = 0;

      const matchedRozAll: string[] = [];
      const matchedExpAll: string[] = [];
      const matchedDiaryAll: string[] = [];

      // Only avoid pulling sibling top-level arrays when ALL bundles already have their own data
      const isBidirectionalExport = Boolean(parsed.app === 'IPKbizpro' && rawBundles);

      for (const [bId, bVal] of rawBundleEntries) {
        if (!bVal || typeof bVal !== 'object' || Array.isArray(bVal)) continue;
        const rawObj = bVal as Record<string, unknown>;
        const bundleMissingRoz = !Array.isArray(rawObj.roznamcha) || rawObj.roznamcha.length === 0;
        const bundleMissingDiary = !Array.isArray(rawObj.diary) || rawObj.diary.length === 0;
        const bundleMissingExp = !Array.isArray(rawObj.expenses) || rawObj.expenses.length === 0;
        const shouldRescueFromOuter =
          rawBundleEntries.length === 1 && (!isBidirectionalExport || bundleMissingRoz || bundleMissingDiary || bundleMissingExp);
        const extraSrc = shouldRescueFromOuter ? parsed : undefined;

        const {matchedKeys: rKeys, records: rRecs} = collectRoznamchaRecords(rawObj, extraSrc);
        const {matchedKeys: eKeys, records: eRecs} = collectExpenseRecords(rawObj, extraSrc);
        const {matchedKeys: dKeys} = collectDiaryRecords(rawObj, extraSrc);
        matchedRozAll.push(...rKeys);
        matchedExpAll.push(...eKeys);
        matchedDiaryAll.push(...dKeys);

        const normalized = normalizeFullBundle(rawObj, bId, extraSrc, warnings);
        // Enrich/extract expenses from nested Roznamcha arrays & alternate expense keys
        const nestedFromRoz = extractNestedExpensesFromRoznamcha(rRecs, bId);
        const normalizedAltExp = eRecs.map((x) => normalizeExpense(x, bId));
        if (nestedFromRoz.length > 0 || normalizedAltExp.length > 0) {
          const expMap = new Map<string, Expense>();
          for (const ex of normalized.expenses) {
            expMap.set(ex.id, ex);
          }
          for (const ex of normalizedAltExp) {
            expMap.set(ex.id, ex);
          }
          for (const ex of nestedFromRoz) {
            expMap.set(ex.id, ex);
          }
          normalized.expenses = Array.from(expMap.values()).sort((a, b) => b.date.localeCompare(a.date));
        }

        bundles[bId] = normalized;
        for (const [k, v] of Object.entries(normalized)) {
          if (Array.isArray(v)) {
            counts[k] = (counts[k] || 0) + v.length;
            total += v.length;
          }
        }
      }
      return {
        format: 'ipkbizpro_full',
        businesses,
        bundles,
        counts,
        totalRecords: total,
        warnings,
        diagnostics: buildJsonDiagnostics(
          parsed,
          Array.from(new Set(matchedRozAll)),
          Array.from(new Set(matchedExpAll)),
          Array.from(new Set(matchedDiaryAll)),
        ),
      };
    }
  }

  // Case 2: LAN Sync Packet
  if (parsed.business && parsed.bundle && typeof parsed.bundle === 'object') {
    const biz = parsed.business as BusinessProfile;
    const normalized = normalizeFullBundle(
      parsed.bundle as Record<string, unknown>,
      biz.id || activeBusiness.id,
      parsed,
      warnings,
    );
    const counts: Record<string, number> = {};
    let total = 0;
    for (const [k, v] of Object.entries(normalized)) {
      if (Array.isArray(v)) {
        counts[k] = v.length;
        total += v.length;
      }
    }
    return {format: 'lan_packet', businesses: [biz], bundles: {[biz.id || activeBusiness.id]: normalized}, counts, totalRecords: total, warnings};
  }

  // Case 3: Unwrap nested container if present ({ data: {...} }, { backup: {...} }, etc.)
  let root: Record<string, unknown> = parsed;
  const wrapperSet = new Set(
    ['data', 'backup', 'state', 'store', 'db', 'database', 'payload', 'export', 'snapshot', 'collections', 'tables', 'appdata', 'room'].map(normalizeKey),
  );
  for (const [k, v] of Object.entries(parsed)) {
    if (!wrapperSet.has(normalizeKey(k))) continue;
    const candidate = tryParseJsonString(v);
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      root = candidate as Record<string, unknown>;
      warnings.push(`Extracted records from "${k}" wrapper.`);
      break;
    }
  }

  // If the wrapped object is actually a full backup
  if ((root.businesses || root.business) && (root.allBundles || root.bundles || root.bundle)) {
    const inner = parseAnyBackupJson(JSON.stringify(root), activeBusiness);
    // Rescue any sibling roznamcha/cashbook placed outside the wrapper
    const {records: siblingRoz} = collectRoznamchaRecords(parsed);
    if (siblingRoz.length > 0) {
      const targetId = inner.businesses[0]?.id || activeBusiness.id;
      const targetBundle = inner.bundles[targetId];
      if (targetBundle && targetBundle.roznamcha.length === 0) {
        const {days} = buildRoznamchaList(siblingRoz, targetId);
        targetBundle.roznamcha = days;
        inner.counts.roznamcha = days.length;
        inner.totalRecords += days.length;
      }
    }
    return inner;
  }

  const bizId = activeBusiness.id;
  const bundle = createEmptyBundle(bizId);

  // Products / Stock (check wide aliases + nested objects like { stock: { items: [...] } })
  const STOCK_KEYS = [
    'products', 'product', 'items', 'item',
    'stock', 'stocks', 'stockList', 'stockItems', 'stockData', 'stockProducts',
    'inventory', 'inventoryItems', 'inventoryList',
    'productList', 'itemList', 'productsData', 'itemsData',
    'catalog', 'catalogue', 'goods', 'maal', 'articles', 'skus',
    'merchandise', 'shopStock', 'storeItems', 'warehouse', 'godown',
  ];
  let productsRaw = collectMatchingArrays(root, STOCK_KEYS);
  if (productsRaw.length === 0) {
    for (const key of Object.keys(root)) {
      const val = tryParseJsonString(root[key]);
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        const nested = collectMatchingArrays(val as Record<string, unknown>, STOCK_KEYS);
        if (nested.length > 0) {
          productsRaw = nested;
          break;
        }
      }
    }
  }
  const productMap = new Map<string, Product>();
  for (const r of productsRaw) {
    const prod = normalizeProduct(r, bizId);
    productMap.set(prod.id, prod);
  }
  bundle.products = Array.from(productMap.values());

  // Parties + extract any nested ledger entries embedded inside each party!
  const customersRaw = collectMatchingArrays(root, ['customers', 'debtors', 'buyers', 'clients']);
  const suppliersRaw = collectMatchingArrays(root, ['suppliers', 'vendors', 'creditors']);
  const partiesRaw = collectMatchingArrays(root, ['parties', 'khataParties', 'contacts', 'accountsList', 'khataAccounts']);

  const partyBalanceExplicit = new Map<string, boolean>();
  const nestedLedgerRaw: {record: Record<string, unknown>; party: {id: string; name: string; kind: 'customer' | 'supplier'}}[] = [];

  const registerPartyList = (list: Record<string, unknown>[], defaultKind: 'customer' | 'supplier') => {
    for (const r of list) {
      const {party, hasExplicitBalance} = normalizeParty(r, bizId, defaultKind);
      if (!bundle.parties.some((p) => p.id === party.id)) {
        bundle.parties.push(party);
        partyBalanceExplicit.set(party.id, hasExplicitBalance);
      }
      // Pull any nested ledger/transaction arrays inside this party
      const embedded = collectMatchingArrays(r, ['entries', 'transactions', 'ledger', 'ledgerEntries', 'khata', 'history', 'records']);
      for (const e of embedded) {
        nestedLedgerRaw.push({record: e, party: {id: party.id, name: party.name, kind: party.kind}});
      }
    }
  };

  registerPartyList(customersRaw, 'customer');
  registerPartyList(suppliersRaw, 'supplier');
  registerPartyList(partiesRaw, 'customer');

  // Top-level Khata / Ledger entries
  const ledgerRaw = collectMatchingArrays(root, [
    'ledgerEntries',
    'ledger',
    'khata',
    'khataEntries',
    'customerLedger',
    'supplierLedger',
    'udhar',
    'udharEntries',
    'entries',
    'transactions',
    'debitCredit',
  ]);

  const parsedEntries: {entry: LedgerEntry; hasExplicitBalanceAfter: boolean}[] = [
    ...nestedLedgerRaw.map((n) => normalizeLedger(n.record, bizId, n.party)),
    ...ledgerRaw.map((r) => normalizeLedger(r, bizId)),
  ];

  // Link every LedgerEntry to its matching Party (by id -> name -> phone), auto-creating if missing
  const findOrCreateParty = (entry: LedgerEntry): Party => {
    if (entry.partyId) {
      const byId = bundle.parties.find((p) => p.id === entry.partyId);
      if (byId) return byId;
    }
    const nameKey = entry.partyName.trim().toLowerCase();
    if (nameKey && nameKey !== 'party') {
      const byName = bundle.parties.find((p) => p.name.trim().toLowerCase() === nameKey);
      if (byName) return byName;
    }
    const created: Party = {
      id: entry.partyId || makeId('pty'),
      businessId: bizId,
      kind: entry.partyKind,
      name: entry.partyName || 'Party',
      phone: '',
      address: '',
      balance: 0,
      creditLimit: 0,
      note: '',
      createdAt: entry.createdAt,
      updatedAt: entry.createdAt,
    };
    bundle.parties.push(created);
    partyBalanceExplicit.set(created.id, false);
    return created;
  };

  // Deduplicate entries by id while linking partyId
  const entryMap = new Map<string, {entry: LedgerEntry; hasExplicitBalanceAfter: boolean}>();
  for (const item of parsedEntries) {
    const linkedParty = findOrCreateParty(item.entry);
    item.entry.partyId = linkedParty.id;
    item.entry.partyName = linkedParty.name;
    item.entry.partyKind = linkedParty.kind;
    entryMap.set(item.entry.id, item);
  }
  const allLinkedEntries = Array.from(entryMap.values());

  // Compute running balanceAfter ONLY for entries where the file did NOT provide an explicit balanceAfter,
  // and compute party.balance ONLY when the file did NOT provide an explicit party balance.
  for (const party of bundle.parties) {
    const pEntries = allLinkedEntries
      .filter((x) => x.entry.partyId === party.id)
      .sort((a, b) => a.entry.date.localeCompare(b.entry.date) || a.entry.createdAt.localeCompare(b.entry.createdAt));

    let running = 0;
    for (const x of pEntries) {
      running += x.entry.type === 'credit' ? x.entry.amount : -x.entry.amount;
      running = Math.round(running * 100) / 100;
      if (!x.hasExplicitBalanceAfter) {
        x.entry.balanceAfter = running;
      } else {
        running = x.entry.balanceAfter;
      }
    }
    if (!partyBalanceExplicit.get(party.id) && pEntries.length > 0) {
      party.balance = running;
    }
  }

  // Sort newest-first for UI display
  bundle.ledgerEntries = allLinkedEntries
    .map((x) => x.entry)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  // Invoices
  const invoicesRaw = collectMatchingArrays(root, ['invoices', 'sales', 'bills', 'saleInvoices', 'posInvoices']);
  bundle.invoices = invoicesRaw.map((r) => normalizeInvoice(r, bizId));

  // Purchases
  const purchasesRaw = collectMatchingArrays(root, ['purchases', 'purchaseBills', 'purchaseInvoices']);
  bundle.purchases = purchasesRaw.map((r) => {
    const now = new Date().toISOString();
    const total = pickNum(r, ['total', 'grandTotal', 'amount']) ?? 0;
    const paid = pickNum(r, ['paidAmount', 'paid']) ?? 0;
    return {
      id: pickStr(r, ['id', '_id']) || makeId('pur'),
      businessId: bizId,
      number: pickStr(r, ['number', 'billNo']) || `PB-${Math.floor(Math.random() * 9000 + 1000)}`,
      kind: pickStr(r, ['kind', 'type'], 'purchase').toLowerCase().includes('ret') ? 'return' : 'purchase',
      date: normalizeDate(pickField(r, ['date', 'billDate', 'createdAt'])),
      supplierId: pickStr(r, ['supplierId']) || undefined,
      supplierName: pickStr(r, ['supplierName', 'supplier'], 'Supplier'),
      items: asArray(r.items).map((it) => ({
        productId: pickStr(it, ['productId', 'itemId']),
        name: pickStr(it, ['name', 'productName'], 'Item'),
        qty: pickNum(it, ['qty', 'quantity']) ?? 1,
        unitCost: pickNum(it, ['unitCost', 'cost', 'rate']) ?? 0,
        lineTotal: pickNum(it, ['lineTotal', 'total']) ?? 0,
      })),
      total,
      paidAmount: paid,
      payableAmount: pickNum(r, ['payableAmount', 'due']) ?? Math.max(0, total - paid),
      note: pickStr(r, ['note', 'notes', 'remarks']),
      actor: pickStr(r, ['actor', 'createdBy'], 'Imported'),
      deviceName: 'Backup Import',
      createdAt: str(r.createdAt, now),
    } as Purchase;
  });

  // Roznamcha / Cashbook (deep search across root + outer parsed wrapper, all Kotlin/SQLite/Roman Urdu aliases)
  const {records: rozRaw, matchedKeys: rozMatchedKeys} = collectRoznamchaRecords(root, parsed);
  const {days: rozDays, aggregatedTxCount} = buildRoznamchaList(rozRaw, bizId);
  bundle.roznamcha = rozDays;
  if (rozDays.length > 0 && rozMatchedKeys.some((k) => normalizeKey(k) !== 'roznamcha')) {
    warnings.push(`Mapped ${rozDays.length} Cashbook / Roznamcha day(s) from "${rozMatchedKeys.join(', ')}".`);
  }
  if (aggregatedTxCount > 0) {
    warnings.push(`Aggregated ${aggregatedTxCount} transaction-style cashbook entries by date.`);
  }

  // Expenses (deep scan across root + outer parsed wrapper + nested inside Roznamcha days + Smart Categorization)
  const {records: expensesRaw, matchedKeys: expenseMatchedKeys} = collectExpenseRecords(root, parsed);
  const nestedRozExpenses = extractNestedExpensesFromRoznamcha(rozRaw, bizId);
  const expMap = new Map<string, Expense>();
  for (const r of expensesRaw) {
    const ex = normalizeExpense(r, bizId);
    expMap.set(ex.id, ex);
  }
  for (const ex of nestedRozExpenses) {
    expMap.set(ex.id, ex);
  }
  bundle.expenses = Array.from(expMap.values()).sort((a, b) => b.date.localeCompare(a.date));
  if (nestedRozExpenses.length > 0) {
    warnings.push(`Extracted ${nestedRozExpenses.length} daily expense item(s) embedded inside Cashbook / Roznamcha.`);
  }

  // Diary & Reminders (deep scan across root + outer parsed wrapper)
  const {records: diaryRaw, matchedKeys: diaryMatchedKeys} = collectDiaryRecords(root, parsed);
  bundle.diary = diaryRaw
    .map((r) => normalizeDiary(r, bizId))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  if (bundle.diary.length > 0 && diaryMatchedKeys.some((k) => normalizeKey(k) !== 'diary')) {
    warnings.push(`Mapped ${bundle.diary.length} Diary note(s) from "${diaryMatchedKeys.join(', ')}".`);
  }

  // Remaining collections
  bundle.stockMovements = collectMatchingArrays(root, ['stockMovements', 'movements', 'stockLedger']) as unknown as StockMovement[];
  bundle.restockOrders = collectMatchingArrays(root, ['restockOrders', 'purchaseOrders']) as unknown as RestockOrder[];

  const accRaw = collectMatchingArrays(root, ['accounts', 'cashAccounts', 'banks', 'bankAccounts']);
  if (accRaw.length > 0) {
    bundle.accounts = accRaw.map((r) => ({
      id: pickStr(r, ['id', '_id']) || makeId('acc'),
      businessId: bizId,
      name: pickStr(r, ['name', 'accountName'], 'Account'),
      kind: pickStr(r, ['kind', 'type'], 'cash').toLowerCase().includes('bank')
        ? 'bank'
        : pickStr(r, ['kind', 'type']).toLowerCase().includes('wal')
          ? 'wallet'
          : 'cash',
      accountNumber: pickStr(r, ['accountNumber', 'number']),
      balance: pickNum(r, ['balance', 'amount']) ?? 0,
      updatedAt: str(r.updatedAt, new Date().toISOString()),
    })) as CashAccount[];
  }

  bundle.cashTransactions = collectMatchingArrays(root, ['cashTransactions', 'bankTransactions']) as unknown as CashTransaction[];

  const staffRaw = collectMatchingArrays(root, ['staff', 'employees', 'users']);
  if (staffRaw.length > 0) {
    bundle.staff = staffRaw.map((r) => ({
      id: pickStr(r, ['id', '_id']) || makeId('stf'),
      businessId: bizId,
      name: pickStr(r, ['name', 'displayName', 'username'], 'Staff'),
      role: (['Owner', 'Manager', 'Salesperson', 'Stock Manager', 'Accountant'].includes(str(r.role)) ? str(r.role) : 'Salesperson') as StaffMember['role'],
      phone: pickStr(r, ['phone', 'mobile']),
      active: r.active !== false,
      createdAt: str(r.createdAt, new Date().toISOString()),
    }));
  }

  bundle.trash = collectMatchingArrays(root, ['trash', 'recycleBin', 'deleted']) as unknown as TrashItem[];

  if (Array.isArray(root.categories)) {
    bundle.categories = Array.from(new Set(root.categories.map((c) => str(c)).filter(Boolean)));
  } else {
    const derived = new Set(bundle.categories);
    bundle.products.forEach((p) => {if (p.category) derived.add(p.category);});
    bundle.categories = Array.from(derived);
  }

  const counts: Record<string, number> = {
    products: bundle.products.length,
    parties: bundle.parties.length,
    ledgerEntries: bundle.ledgerEntries.length,
    invoices: bundle.invoices.length,
    purchases: bundle.purchases.length,
    expenses: bundle.expenses.length,
    roznamcha: bundle.roznamcha.length,
    diary: bundle.diary.length,
    stockMovements: bundle.stockMovements.length,
    accounts: accRaw.length,
    staff: staffRaw.length,
    trash: bundle.trash.length,
  };
  const totalRecords = Object.values(counts).reduce((a, b) => a + b, 0);

  if (totalRecords === 0) {
    const keysFound = Object.keys(root).slice(0, 12).join(', ');
    throw new Error(
      `No recognizable records found in this JSON file. Top-level keys seen: ${keysFound || '(empty)'}. Please paste or share a sample of your backup file so we can map every field.`,
    );
  }

  // Silence unused helper warning cleanly (kept for phone-based matching extension)
  void normalizePhone;

  const maybeBizName = pickStr(root, ['businessName', 'shopName', 'storeName']);
  const updatedBiz = maybeBizName
    ? createDefaultBusiness({...activeBusiness, name: maybeBizName})
    : activeBusiness;

  return {
    format: 'generic_json',
    businesses: [updatedBiz],
    bundles: {[updatedBiz.id]: bundle},
    counts,
    totalRecords,
    warnings,
    diagnostics: buildJsonDiagnostics(parsed, rozMatchedKeys, expenseMatchedKeys, diaryMatchedKeys),
  };
}

export function mergeBundles(target: BusinessDataBundle, incoming: BusinessDataBundle): BusinessDataBundle {
  const mergeById = <T extends {id: string}>(a: T[], b: T[]): T[] => {
    const map = new Map<string, T>();
    a.forEach((x) => map.set(x.id, x));
    b.forEach((x) => map.set(x.id, x));
    return Array.from(map.values());
  };

  return {
    products: mergeById(target.products, incoming.products),
    stockMovements: mergeById(target.stockMovements, incoming.stockMovements),
    invoices: mergeById(target.invoices, incoming.invoices),
    purchases: mergeById(target.purchases, incoming.purchases),
    restockOrders: mergeById(target.restockOrders, incoming.restockOrders),
    parties: mergeById(target.parties, incoming.parties),
    ledgerEntries: mergeById(target.ledgerEntries, incoming.ledgerEntries),
    accounts: mergeById(target.accounts, incoming.accounts),
    cashTransactions: mergeById(target.cashTransactions, incoming.cashTransactions),
    expenses: mergeById(target.expenses, incoming.expenses),
    roznamcha: mergeById(target.roznamcha, incoming.roznamcha),
    diary: mergeById(target.diary, incoming.diary),
    staff: mergeById(target.staff, incoming.staff),
    auditLogs: mergeById(target.auditLogs, incoming.auditLogs),
    trash: mergeById(target.trash, incoming.trash),
    devices: mergeById(target.devices, incoming.devices),
    conflicts: mergeById(target.conflicts, incoming.conflicts),
    escrow: mergeById(target.escrow, incoming.escrow),
    categories: Array.from(new Set([...target.categories, ...incoming.categories])),
  };
}
