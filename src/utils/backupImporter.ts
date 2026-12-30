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

function asArray(val: unknown): Record<string, unknown>[] {
  if (Array.isArray(val)) return val.filter((x) => x && typeof x === 'object') as Record<string, unknown>[];
  if (val && typeof val === 'object') {
    const vals = Object.values(val as Record<string, unknown>);
    if (vals.length > 0 && vals.every((v) => v && typeof v === 'object' && !Array.isArray(v))) {
      return vals as Record<string, unknown>[];
    }
  }
  return [];
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return fallback;
}

function pickFirstArray(obj: Record<string, unknown>, keys: string[]): Record<string, unknown>[] {
  for (const k of keys) {
    if (obj[k] !== undefined) {
      const arr = asArray(obj[k]);
      if (arr.length > 0) return arr;
    }
  }
  return [];
}

function normalizeProduct(r: Record<string, unknown>, businessId: string): Product {
  const now = new Date().toISOString();
  return {
    id: str(r.id || r._id || r.sku) || makeId('prd'),
    businessId,
    name: str(r.name || r.title || r.productName || r.itemName, 'Unnamed Item'),
    sku: str(r.sku || r.code || r.itemCode || makeId('sku')),
    barcode: str(r.barcode || r.ean || r.ean13 || r.barCode || ''),
    category: str(r.category || r.group || r.cat, 'General'),
    brand: str(r.brand || r.company || ''),
    listName: str(r.listName || r.list || r.warehouse || 'Main List'),
    unit: str(r.unit || r.uom || 'pcs'),
    costPrice: num(r.costPrice ?? r.cost ?? r.purchasePrice ?? r.buyPrice ?? r.rate, 0),
    salePrice: num(r.salePrice ?? r.price ?? r.sellPrice ?? r.retailPrice ?? r.mrp, 0),
    stockQty: num(r.stockQty ?? r.qty ?? r.quantity ?? r.stock ?? r.count, 0),
    minStock: num(r.minStock ?? r.lowStock ?? r.reorderLevel, 5),
    expiryDate: r.expiryDate ? str(r.expiryDate) : undefined,
    damagedQty: num(r.damagedQty ?? r.damage ?? 0),
    parentProductId: r.parentProductId ? str(r.parentProductId) : undefined,
    parentDeductRatio: r.parentDeductRatio ? num(r.parentDeductRatio, 1) : undefined,
    autoAddTradeStock: Boolean(r.autoAddTradeStock),
    archived: Boolean(r.archived),
    updatedAt: str(r.updatedAt, now),
    createdAt: str(r.createdAt, now),
  };
}

function normalizeParty(r: Record<string, unknown>, businessId: string, defaultKind: 'customer' | 'supplier'): Party {
  const now = new Date().toISOString();
  const rawKind = str(r.kind || r.type || r.partyType, defaultKind).toLowerCase();
  const kind: 'customer' | 'supplier' = rawKind.includes('sup') || rawKind.includes('vend') ? 'supplier' : 'customer';
  return {
    id: str(r.id || r._id) || makeId('pty'),
    businessId,
    kind,
    name: str(r.name || r.partyName || r.title || r.customerName || r.supplierName, 'Unnamed Party'),
    phone: str(r.phone || r.mobile || r.contact || ''),
    address: str(r.address || r.city || ''),
    balance: num(r.balance ?? r.due ?? r.udhar ?? r.openingBalance ?? 0),
    creditLimit: num(r.creditLimit ?? r.limit ?? 0),
    dueDate: r.dueDate ? str(r.dueDate) : undefined,
    note: str(r.note || r.notes || r.remarks || ''),
    updatedAt: str(r.updatedAt, now),
    createdAt: str(r.createdAt, now),
  };
}

function normalizeLedger(r: Record<string, unknown>, businessId: string): LedgerEntry {
  const now = new Date().toISOString();
  const rawType = str(r.type || r.entryType || r.kind, 'credit').toLowerCase();
  const isPay = rawType.includes('pay') || rawType.includes('rcv') || rawType.includes('receiv') || rawType.includes('jama') || rawType.includes('in');
  return {
    id: str(r.id || r._id) || makeId('ldg'),
    businessId,
    partyId: str(r.partyId || r.customerId || r.supplierId || r.accountId || ''),
    partyName: str(r.partyName || r.customerName || r.supplierName || r.name || 'Party'),
    partyKind: str(r.partyKind, '').toLowerCase().includes('sup') ? 'supplier' : 'customer',
    type: isPay ? 'payment' : 'credit',
    amount: Math.abs(num(r.amount ?? r.value ?? r.credit ?? r.debit ?? 0)),
    balanceAfter: num(r.balanceAfter ?? r.balance ?? 0),
    date: str(r.date || r.entryDate || todayIso()).slice(0, 10),
    collector: str(r.collector || r.actor || r.user || r.createdBy || 'Imported'),
    deviceName: str(r.deviceName || r.device || 'Backup Import'),
    billRef: str(r.billRef || r.ref || r.invoiceNumber || ''),
    note: str(r.note || r.notes || r.details || r.description || ''),
    billNotes: str(r.billNotes || r.itemsSummary || ''),
    createdAt: str(r.createdAt || now),
  };
}

function normalizeInvoice(r: Record<string, unknown>, businessId: string): Invoice {
  const now = new Date().toISOString();
  const rawItems = asArray(r.items || r.cart || r.lineItems);
  const total = num(r.total ?? r.grandTotal ?? r.netTotal ?? r.amount ?? 0);
  const paidCash = num(r.paidCash ?? r.cashPaid ?? r.paid ?? (r.paymentMethod === 'cash' ? total : 0));
  const paidBank = num(r.paidBank ?? r.bankPaid ?? 0);
  const udharAmount = num(r.udharAmount ?? r.creditAmount ?? r.due ?? Math.max(0, total - paidCash - paidBank));
  return {
    id: str(r.id || r._id) || makeId('inv'),
    businessId,
    number: str(r.number || r.invoiceNumber || r.billNo || `IMP-${Math.floor(Math.random() * 9000 + 1000)}`),
    kind: str(r.kind || r.type, 'sale').toLowerCase().includes('ret') ? 'return' : 'sale',
    date: str(r.date || r.invoiceDate || todayIso()).slice(0, 10),
    partyId: r.partyId ? str(r.partyId) : undefined,
    partyName: str(r.partyName || r.customerName || r.customer || 'Walk-in Customer'),
    items: rawItems.map((it) => {
      const qty = num(it.qty ?? it.quantity, 1);
      const price = num(it.unitPrice ?? it.price ?? it.rate, 0);
      const cost = num(it.unitCost ?? it.cost ?? 0);
      const disc = num(it.discount ?? 0);
      return {
        productId: str(it.productId || it.itemId || it.id || ''),
        name: str(it.name || it.productName || it.title, 'Item'),
        sku: str(it.sku || ''),
        barcode: str(it.barcode || ''),
        qty,
        unitPrice: price,
        unitCost: cost,
        discount: disc,
        lineTotal: num(it.lineTotal ?? it.total ?? qty * price - disc),
      };
    }),
    subtotal: num(r.subtotal ?? total),
    discount: num(r.discount ?? 0),
    taxEnabled: Boolean(r.taxEnabled || num(r.taxAmount) > 0),
    taxRate: num(r.taxRate ?? 0),
    taxAmount: num(r.taxAmount ?? r.tax ?? 0),
    total,
    paidCash,
    paidBank,
    udharAmount,
    profit: num(r.profit ?? 0),
    note: str(r.note || r.notes || ''),
    actor: str(r.actor || r.createdBy || 'Imported'),
    deviceName: str(r.deviceName || r.device || 'Backup Import'),
    createdAt: str(r.createdAt || now),
  };
}

function normalizeExpense(r: Record<string, unknown>, businessId: string): Expense {
  const now = new Date().toISOString();
  const rawScope = str(r.scope || r.kind || r.type, 'shop').toLowerCase();
  const isExtra = rawScope.includes('extra') || rawScope.includes('salary') || rawScope.includes('personal');
  return {
    id: str(r.id || r._id) || makeId('exp'),
    businessId,
    category: str(r.category || r.cat || 'Other'),
    scope: isExtra ? 'extra' : 'shop',
    title: str(r.title || r.name || r.description || r.category || 'Expense'),
    amount: num(r.amount ?? r.value ?? 0),
    date: str(r.date || todayIso()).slice(0, 10),
    accountId: r.accountId ? str(r.accountId) : undefined,
    note: str(r.note || r.notes || ''),
    actor: str(r.actor || r.createdBy || 'Imported'),
    deviceName: str(r.deviceName || 'Backup Import'),
    createdAt: str(r.createdAt || now),
  };
}

function normalizeRoznamcha(r: Record<string, unknown>, businessId: string): RoznamchaDay {
  const opening = num(r.openingBalance ?? r.starting ?? r.opening ?? 0);
  const ending = num(r.endingBalance ?? r.ending ?? r.closing ?? 0);
  const pocketMorning = num(r.pocketMorning ?? 0);
  const pocketNight = num(r.pocketNight ?? 0);
  const cashToBank = num(r.cashToBank ?? 0);
  const otherOutflow = num(r.otherOutflow ?? 0);
  const shopExpenses = num(r.shopExpenses ?? r.expenses ?? 0);
  const extraExpenses = num(r.extraExpenses ?? r.salaryExpenses ?? 0);
  const outflow = cashToBank + otherOutflow + shopExpenses + extraExpenses + pocketNight;
  const date = str(r.date || r.id || todayIso()).slice(0, 10);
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
    note: str(r.note || r.notes || ''),
    calculatedSale: num(r.calculatedSale ?? r.sale ?? (ending - opening + outflow - extraExpenses)),
    updatedAt: str(r.updatedAt, new Date().toISOString()),
  };
}

function normalizeDiary(r: Record<string, unknown>, businessId: string): DiaryNote {
  const now = new Date().toISOString();
  return {
    id: str(r.id || r._id) || makeId('dry'),
    businessId,
    date: str(r.date || todayIso()).slice(0, 10),
    title: str(r.title || r.heading || 'Note'),
    body: str(r.body || r.text || r.content || r.note || ''),
    voiceTranscript: r.voiceTranscript ? str(r.voiceTranscript) : undefined,
    photoDataUrl: r.photoDataUrl ? str(r.photoDataUrl) : undefined,
    reminderDate: r.reminderDate ? str(r.reminderDate) : undefined,
    completed: Boolean(r.completed || r.done),
    createdAt: str(r.createdAt || now),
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

  // Case 1: Native IPKbizpro full backup
  if (Array.isArray(parsed.businesses) && parsed.allBundles && typeof parsed.allBundles === 'object') {
    const businesses = (parsed.businesses as BusinessProfile[]).filter((b) => b && b.id && b.name);
    const bundles = parsed.allBundles as Record<string, BusinessDataBundle>;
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

  // Case 3: Unwrap nested container if present ({ data: {...} }, { backup: {...} }, { state: {...} })
  let root: Record<string, unknown> = parsed;
  for (const wrapperKey of ['data', 'backup', 'state', 'store', 'db', 'payload', 'export']) {
    const candidate = parsed[wrapperKey];
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      root = candidate as Record<string, unknown>;
      warnings.push(`Extracted records from "${wrapperKey}" wrapper.`);
      break;
    }
  }

  // If the wrapped object is actually a full backup
  if (Array.isArray(root.businesses) && root.allBundles && typeof root.allBundles === 'object') {
    return parseAnyBackupJson(JSON.stringify(root), activeBusiness);
  }

  const bizId = activeBusiness.id;
  const bundle = createEmptyBundle(bizId);

  const productsRaw = pickFirstArray(root, ['products', 'items', 'stock', 'inventory', 'stockItems']);
  bundle.products = productsRaw.map((r) => normalizeProduct(r, bizId));

  const customersRaw = pickFirstArray(root, ['customers', 'debtors']);
  const suppliersRaw = pickFirstArray(root, ['suppliers', 'vendors', 'creditors']);
  const partiesRaw = pickFirstArray(root, ['parties', 'khataParties', 'contacts']);
  bundle.parties = [
    ...customersRaw.map((r) => normalizeParty(r, bizId, 'customer')),
    ...suppliersRaw.map((r) => normalizeParty(r, bizId, 'supplier')),
    ...partiesRaw.map((r) => normalizeParty(r, bizId, 'customer')),
  ];

  const ledgerRaw = pickFirstArray(root, ['ledgerEntries', 'ledger', 'khata', 'khataEntries', 'entries', 'transactions']);
  bundle.ledgerEntries = ledgerRaw.map((r) => normalizeLedger(r, bizId));

  const invoicesRaw = pickFirstArray(root, ['invoices', 'sales', 'bills', 'saleInvoices']);
  bundle.invoices = invoicesRaw.map((r) => normalizeInvoice(r, bizId));

  const purchasesRaw = pickFirstArray(root, ['purchases', 'purchaseBills', 'purchaseInvoices']);
  bundle.purchases = purchasesRaw.map((r) => {
    const now = new Date().toISOString();
    const total = num(r.total ?? r.amount ?? 0);
    const paid = num(r.paidAmount ?? r.paid ?? 0);
    return {
      id: str(r.id || r._id) || makeId('pur'),
      businessId: bizId,
      number: str(r.number || r.billNo || `PB-${Math.floor(Math.random() * 9000 + 1000)}`),
      kind: str(r.kind, 'purchase').toLowerCase().includes('ret') ? 'return' : 'purchase',
      date: str(r.date || todayIso()).slice(0, 10),
      supplierId: r.supplierId ? str(r.supplierId) : undefined,
      supplierName: str(r.supplierName || r.supplier || 'Supplier'),
      items: asArray(r.items).map((it) => ({
        productId: str(it.productId || ''),
        name: str(it.name || 'Item'),
        qty: num(it.qty ?? it.quantity, 1),
        unitCost: num(it.unitCost ?? it.cost, 0),
        lineTotal: num(it.lineTotal ?? it.total, 0),
      })),
      total,
      paidAmount: paid,
      payableAmount: num(r.payableAmount ?? Math.max(0, total - paid)),
      note: str(r.note || r.notes || ''),
      actor: str(r.actor || 'Imported'),
      deviceName: 'Backup Import',
      createdAt: str(r.createdAt || now),
    } as Purchase;
  });

  const expensesRaw = pickFirstArray(root, ['expenses', 'expenseList', 'kharcha']);
  bundle.expenses = expensesRaw.map((r) => normalizeExpense(r, bizId));

  const rozRaw = pickFirstArray(root, ['roznamcha', 'cashbook', 'dailyBook', 'dailyCash']);
  bundle.roznamcha = rozRaw.map((r) => normalizeRoznamcha(r, bizId));

  const diaryRaw = pickFirstArray(root, ['diary', 'notes', 'reminders', 'diaryNotes']);
  bundle.diary = diaryRaw.map((r) => normalizeDiary(r, bizId));

  const movRaw = pickFirstArray(root, ['stockMovements', 'movements', 'stockLedger']);
  bundle.stockMovements = movRaw as unknown as StockMovement[];

  const restockRaw = pickFirstArray(root, ['restockOrders', 'purchaseOrders']);
  bundle.restockOrders = restockRaw as unknown as RestockOrder[];

  const accRaw = pickFirstArray(root, ['accounts', 'cashAccounts', 'banks', 'bankAccounts']);
  if (accRaw.length > 0) {
    bundle.accounts = accRaw.map((r) => ({
      id: str(r.id || r._id) || makeId('acc'),
      businessId: bizId,
      name: str(r.name || 'Account'),
      kind: str(r.kind || r.type, 'cash').toLowerCase().includes('bank') ? 'bank' : str(r.kind, '').toLowerCase().includes('wal') ? 'wallet' : 'cash',
      accountNumber: str(r.accountNumber || ''),
      balance: num(r.balance ?? 0),
      updatedAt: str(r.updatedAt, new Date().toISOString()),
    })) as CashAccount[];
  }

  const cashTxRaw = pickFirstArray(root, ['cashTransactions', 'bankTransactions']);
  bundle.cashTransactions = cashTxRaw as unknown as CashTransaction[];

  const staffRaw = pickFirstArray(root, ['staff', 'employees', 'users']);
  if (staffRaw.length > 0) {
    bundle.staff = staffRaw.map((r) => ({
      id: str(r.id) || makeId('stf'),
      businessId: bizId,
      name: str(r.name || r.displayName || r.username || 'Staff'),
      role: (['Owner', 'Manager', 'Salesperson', 'Stock Manager', 'Accountant'].includes(str(r.role)) ? str(r.role) : 'Salesperson') as StaffMember['role'],
      phone: str(r.phone || ''),
      active: r.active !== false,
      createdAt: str(r.createdAt, new Date().toISOString()),
    }));
  }

  const trashRaw = pickFirstArray(root, ['trash', 'recycleBin', 'deleted']);
  bundle.trash = trashRaw as unknown as TrashItem[];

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

  const maybeBizName = str(root.businessName || root.shopName || '');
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
