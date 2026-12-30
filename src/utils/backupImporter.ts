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

export interface ParsedBackupResult {
  format: 'ipkbizpro_full' | 'lan_packet' | 'generic_json';
  businesses: BusinessProfile[];
  bundles: Record<string, BusinessDataBundle>;
  counts: Record<string, number>;
  totalRecords: number;
  warnings: string[];
}

function normalizeKey(k: string): string {
  return k.toLowerCase().replace(/[^a-z0-9]/g, '');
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
    if (entries.length > 0 && entries.every(([, v]) => v && typeof v === 'object' && !Array.isArray(v))) {
      return entries.map(([k, v]) => {
        const obj = v as Record<string, unknown>;
        return obj.id !== undefined || obj._id !== undefined ? obj : {id: k, ...obj};
      });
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

function normalizeDate(raw: unknown, fallback = todayIso()): string {
  if (!hasValue(raw)) return fallback;

  // Firestore Timestamp objects
  if (typeof raw === 'object' && raw !== null) {
    const ts = raw as {seconds?: number; _seconds?: number};
    const sec = ts.seconds ?? ts._seconds;
    if (typeof sec === 'number' && Number.isFinite(sec)) {
      return new Date(sec * 1000).toISOString().slice(0, 10);
    }
    return fallback;
  }

  // Numeric Unix timestamps (seconds or milliseconds)
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    return fallback;
  }

  const s = String(raw).trim();
  if (!s) return fallback;

  // Pure numeric timestamp string
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s);
    const ms = n > 1e12 ? n : n * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }

  // Already YYYY-MM-DD (or ISO string starting with YYYY-MM-DD)
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY (common in Pakistan/South Asia backups)
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const a = Number(dmyMatch[1]);
    const b = Number(dmyMatch[2]);
    const yr = dmyMatch[3];
    // If second part > 12, it must be MM/DD/YYYY
    const day = b > 12 ? b : a;
    const month = b > 12 ? a : b;
    return `${yr}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return fallback;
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

function normalizeExpense(r: Record<string, unknown>, businessId: string): Expense {
  const now = new Date().toISOString();
  const rawScope = pickStr(r, ['scope', 'kind', 'type', 'category'], 'shop').toLowerCase();
  const isExtra =
    rawScope.includes('extra') ||
    rawScope.includes('salary') ||
    rawScope.includes('personal') ||
    rawScope.includes('home');
  return {
    id: pickStr(r, ['id', '_id']) || makeId('exp'),
    businessId,
    category: pickStr(r, ['category', 'cat'], 'Other'),
    scope: isExtra ? 'extra' : 'shop',
    title: pickStr(r, ['title', 'name', 'description', 'details', 'category'], 'Expense'),
    amount: pickNum(r, ['amount', 'value', 'cost', 'amt', 'total']) ?? 0,
    date: normalizeDate(pickField(r, ['date', 'entryDate', 'createdAt'])),
    accountId: pickStr(r, ['accountId']) || undefined,
    note: pickStr(r, ['note', 'notes', 'remarks']),
    actor: pickStr(r, ['actor', 'createdBy'], 'Imported'),
    deviceName: pickStr(r, ['deviceName', 'device'], 'Backup Import'),
    createdAt: str(r.createdAt, now),
  };
}

function normalizeRoznamcha(r: Record<string, unknown>, businessId: string): RoznamchaDay {
  const opening =
    pickNum(r, ['openingBalance', 'starting', 'opening', 'startBalance', 'startCash', 'openingCash', 'prevBalance', 'subah', 'morningCash', 'gallaStart']) ?? 0;
  const ending =
    pickNum(r, ['endingBalance', 'ending', 'closing', 'endBalance', 'endCash', 'closingCash', 'closingBalance', 'raat', 'nightCash', 'gallaEnd']) ?? 0;
  const pocketMorning =
    pickNum(r, ['pocketMorning', 'morningPocket', 'jaibMorning', 'pocketStart', 'pocketIn']) ?? 0;
  const pocketNight =
    pickNum(r, ['pocketNight', 'nightPocket', 'jaibNight', 'pocketEnd', 'pocketOut', 'pocket']) ?? 0;
  const cashToBank =
    pickNum(r, ['cashToBank', 'bankDeposit', 'deposited', 'toBank', 'bank']) ?? 0;
  const otherOutflow =
    pickNum(r, ['otherOutflow', 'outflow', 'cashOut', 'supplierPaid', 'otherPaid', 'paidOut', 'payments', 'totalOutflow']) ?? 0;
  const shopExpenses =
    pickNum(r, ['shopExpenses', 'shopExpense', 'shopExp', 'expenses', 'dailyExpenses', 'kharcha']) ?? 0;
  const extraExpenses =
    pickNum(r, ['extraExpenses', 'extraExpense', 'extraExp', 'salaryExpenses', 'salary', 'salaries', 'personalExpense', 'homeExpense']) ?? 0;

  const explicitSale = pickNum(r, ['calculatedSale', 'sale', 'totalSale', 'dailySale', 'netSale', 'sales']);
  const totalOutflow = cashToBank + otherOutflow + shopExpenses + extraExpenses + pocketNight;
  // Always honor the exact sale figure stored in the backup file when present!
  const calculatedSale =
    explicitSale !== null
      ? explicitSale
      : Math.round((ending - opening + totalOutflow - extraExpenses) * 100) / 100;

  const date = normalizeDate(pickField(r, ['date', 'day', 'entryDate', 'id', 'createdAt']));
  const rawNote = pickStr(r, ['note', 'notes', 'remarks', 'details', 'description', 'summary']);

  // Keep any extra unmapped cash/total numbers visible in the note so nothing from the file disappears
  const extraNotes: string[] = [];
  const rawRecovery = pickNum(r, ['recovery', 'wasooli', 'udharRecovery', 'collection']);
  if (rawRecovery !== null && rawRecovery !== 0) extraNotes.push(`Recovery: ${rawRecovery}`);
  const rawUdhar = pickNum(r, ['udhar', 'creditGiven', 'creditSale']);
  if (rawUdhar !== null && rawUdhar !== 0) extraNotes.push(`Udhar: ${rawUdhar}`);
  const rawPurchase = pickNum(r, ['purchase', 'purchases', 'maal']);
  if (rawPurchase !== null && rawPurchase !== 0) extraNotes.push(`Purchase: ${rawPurchase}`);
  const combinedNote = [rawNote, ...extraNotes].filter(Boolean).join(' · ');

  return {
    id: date,
    businessId,
    date,
    openingBalance: opening,
    endingBalance: ending,
    pocketMorning,
    pocketNight,
    cashToBank,
    otherOutflow,
    shopExpenses,
    extraExpenses,
    note: combinedNote,
    calculatedSale,
    updatedAt: str(r.updatedAt, new Date().toISOString()),
  };
}

function normalizeDiary(r: Record<string, unknown>, businessId: string): DiaryNote {
  const now = new Date().toISOString();
  const date = normalizeDate(pickField(r, ['date', 'entryDate', 'day', 'createdAt', 'timestamp']));
  const baseBody = pickStr(r, ['body', 'text', 'content', 'note', 'notes', 'description', 'details', 'memo', 'message', 'entry', 'remarks']);
  const amt = pickNum(r, ['amount', 'value', 'total', 'amt', 'cash', 'price', 'debit', 'credit']);
  const entryKind = pickStr(r, ['type', 'kind', 'category', 'status']);
  const extras: string[] = [];
  if (amt !== null) extras.push(`Amount: ${amt}`);
  if (entryKind && !['note', 'diary', 'reminder'].includes(entryKind.toLowerCase())) {
    extras.push(`Type: ${entryKind}`);
  }
  const fullBody = [baseBody, extras.join(' · ')].filter(Boolean).join('\n');

  const rawReminder = pickField(r, ['reminderDate', 'reminder', 'dueDate', 'remindAt']);
  return {
    id: pickStr(r, ['id', '_id', 'noteId']) || makeId('dry'),
    businessId,
    date,
    title: pickStr(r, ['title', 'heading', 'subject', 'partyName', 'name'], `Note ${date}`),
    body: fullBody,
    voiceTranscript: pickStr(r, ['voiceTranscript', 'transcript', 'voice']) || undefined,
    photoDataUrl: pickStr(r, ['photoDataUrl', 'photo', 'image', 'attachment']) || undefined,
    reminderDate: rawReminder ? normalizeDate(rawReminder, '') || undefined : undefined,
    completed: Boolean(r.completed || r.done || r.isDone),
    createdAt: str(r.createdAt, now),
  };
}

export function parseAnyBackupJson(
  rawText: string,
  activeBusiness: BusinessProfile,
): ParsedBackupResult {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  const warnings: string[] = [];

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('JSON file must contain an object.');
  }

  // Case 1: Native IPKbizpro full backup (supports businesses as array or map)
  const rawBiz = parsed.businesses;
  const rawBundles = parsed.allBundles || parsed.bundles;
  if (rawBiz && rawBundles && typeof rawBundles === 'object' && !Array.isArray(rawBundles)) {
    const businesses = (Array.isArray(rawBiz) ? rawBiz : Object.values(rawBiz as Record<string, unknown>))
      .filter((b): b is BusinessProfile => Boolean(b && typeof b === 'object' && (b as BusinessProfile).id && (b as BusinessProfile).name));
    const bundles = rawBundles as Record<string, BusinessDataBundle>;
    const counts: Record<string, number> = {};
    let total = 0;
    for (const bundle of Object.values(bundles)) {
      if (!bundle || typeof bundle !== 'object') continue;
      for (const [k, v] of Object.entries(bundle)) {
        if (Array.isArray(v)) {
          counts[k] = (counts[k] || 0) + v.length;
          total += v.length;
        }
      }
    }
    return {format: 'ipkbizpro_full', businesses, bundles, counts, totalRecords: total, warnings};
  }

  // Case 2: LAN Sync Packet
  if (parsed.business && parsed.bundle && typeof parsed.bundle === 'object') {
    const biz = parsed.business as BusinessProfile;
    const bundle = parsed.bundle as BusinessDataBundle;
    const counts: Record<string, number> = {};
    let total = 0;
    for (const [k, v] of Object.entries(bundle)) {
      if (Array.isArray(v)) {
        counts[k] = v.length;
        total += v.length;
      }
    }
    return {format: 'lan_packet', businesses: [biz], bundles: {[biz.id]: bundle}, counts, totalRecords: total, warnings};
  }

  // Case 3: Unwrap nested container if present ({ data: {...} }, { backup: {...} }, etc.)
  let root: Record<string, unknown> = parsed;
  for (const wrapperKey of ['data', 'backup', 'state', 'store', 'db', 'payload', 'export', 'snapshot', 'collections', 'tables']) {
    const candidate = tryParseJsonString(parsed[wrapperKey]);
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      root = candidate as Record<string, unknown>;
      warnings.push(`Extracted records from "${wrapperKey}" wrapper.`);
      break;
    }
  }

  // If the wrapped object is actually a full backup
  if ((root.businesses || root.business) && (root.allBundles || root.bundles || root.bundle)) {
    return parseAnyBackupJson(JSON.stringify(root), activeBusiness);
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

  // Expenses
  const expensesRaw = collectMatchingArrays(root, ['expenses', 'expenseList', 'kharcha', 'dailyExpenses', 'expenseEntries']);
  bundle.expenses = expensesRaw.map((r) => normalizeExpense(r, bizId));

  // Roznamcha (merge duplicate dates cleanly if present, newest-first)
  const rozRaw = collectMatchingArrays(root, [
    'roznamcha',
    'roznamchaEntries',
    'dailyRoznamcha',
    'cashbook',
    'dailyBook',
    'dailyCash',
    'cashbookEntries',
    'dailyReports',
  ]);
  const rozMap = new Map<string, RoznamchaDay>();
  for (const r of rozRaw) {
    const normalized = normalizeRoznamcha(r, bizId);
    rozMap.set(normalized.date, normalized);
  }
  bundle.roznamcha = Array.from(rozMap.values()).sort((a, b) => b.date.localeCompare(a.date));

  // Diary & Reminders
  const diaryRaw = collectMatchingArrays(root, [
    'diary',
    'diaryNotes',
    'diaryEntries',
    'dailyDiary',
    'personalDiary',
    'notes',
    'reminders',
    'memos',
  ]);
  bundle.diary = diaryRaw
    .map((r) => normalizeDiary(r, bizId))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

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
