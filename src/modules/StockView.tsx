import React, {useMemo, useState} from 'react';
import {
  Plus,
  Printer,
  Download,
  Bot,
  ArrowLeftRight,
  GitMerge,
  Trash2,
  PackageCheck,
  X,
  ScanBarcode,
  Barcode,
  Minus,
  AlertTriangle,
  FileDown,
  Share2,
} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {APP_BRAND} from '../config/branding';
import {MathInput} from '../components/MathInput';
import {BarcodeSvg} from '../components/BarcodeSvg';
import {BarcodeModal} from '../components/BarcodeModal';
import {PrintBrandHeader, PrintBrandFooter} from '../components/PrintBrandHeader';
import {SortBar, sortItems, type SortOption} from '../components/SortBar';
import type {Product, RestockOrder, RestockOrderItem} from '../types/erp';
import {generateEan13, parsePriceEncodedEan13} from '../utils/ean13';
import {downloadHtmlPagesAsPdf, exportToExcel, makeId, todayIso, triggerPrint} from '../utils/export';
import {buildRestockOrderPadPages} from '../utils/officialPad';
import {formatMoney} from '../utils/mathEval';

interface DraftRestockItem {
  selected: boolean;
  productId: string;
  name: string;
  sku: string;
  currentQty: number;
  orderQty: number;
  unitCost: number;
}

interface ReceiveDraftItem {
  productId: string;
  name: string;
  sku: string;
  orderQty: number;
  received: boolean;
  receivedQty: number;
  unitCost: number;
}

const DENSITY_GRID: Record<number, {cols: number; rows: number; perPage: number}> = {
  4: {cols: 4, rows: 10, perPage: 40},
  5: {cols: 5, rows: 12, perPage: 60},
  6: {cols: 6, rows: 14, perPage: 84},
  7: {cols: 7, rows: 16, perPage: 112},
  8: {cols: 8, rows: 19, perPage: 152},
  9: {cols: 9, rows: 21, perPage: 189},
};

export const StockView: React.FC = () => {
  const {
    data,
    activeBusiness,
    activeStaff,
    businesses,
    upsertProduct,
    adjustProductStock,
    transferStockBetweenBusinesses,
    mergeCategories,
    createRestockOrder,
    receiveRestockOrder,
    softDelete,
    notify,
    settings,
    permissions,
  } = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;
  const isUr = lang === 'ur';

  const [subTab, setSubTab] = useState<'all' | 'low' | 'pools' | 'damaged' | 'archived' | 'restock' | 'ledger'>('all');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [productSort, setProductSort] = useState<SortOption>('name_asc');
  const [ledgerSort, setLedgerSort] = useState<SortOption>('date_desc');
  const [ledgerSearch, setLedgerSearch] = useState('');

  // Product editor modal
  const [editing, setEditing] = useState<Partial<Product> | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiTip, setAiTip] = useState('');

  // Adjust / Damage / Transfer / Merge / Stickers modals
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustQty, setAdjustQty] = useState(1);
  const [adjustType, setAdjustType] = useState<'adjustment' | 'damage' | 'expiry' | 'auto_trade'>('adjustment');
  const [adjustNote, setAdjustNote] = useState('');

  const [transferTarget, setTransferTarget] = useState<Product | null>(null);
  const [transferBizId, setTransferBizId] = useState('');
  const [transferQty, setTransferQty] = useState(1);
  const [transferNote, setTransferNote] = useState('');

  const [showMerge, setShowMerge] = useState(false);
  const [mergeSource, setMergeSource] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');

  const [showStickers, setShowStickers] = useState(false);
  const [barcodeModal, setBarcodeModal] = useState<'scan' | 'generate' | null>(null);
  const [barcodeInitialProductId, setBarcodeInitialProductId] = useState<string | undefined>(undefined);
  const [density, setDensity] = useState<number>(8);
  const [stickerCategories, setStickerCategories] = useState<string[]>([]);
  const [stickerSearch, setStickerSearch] = useState('');
  const [excludedStickerIds, setExcludedStickerIds] = useState<Record<string, boolean>>({});
  const [stickerOverrides, setStickerOverrides] = useState<Record<string, number>>({});
  const [showPrice, setShowPrice] = useState(true);
  const [showShopName, setShowShopName] = useState(true);
  const [showProductName, setShowProductName] = useState(true);
  const [showBarcodeText, setShowBarcodeText] = useState(true);
  const [showBorder, setShowBorder] = useState(true);

  const [restockSupplier, setRestockSupplier] = useState('');
  const [restockNote, setRestockNote] = useState('');
  const [draftItems, setDraftItems] = useState<DraftRestockItem[]>([]);
  const [draftInitialized, setDraftInitialized] = useState(false);
  const [extraProductId, setExtraProductId] = useState('');
  const [poPdfBusy, setPoPdfBusy] = useState(false);
  const [receiveOrder, setReceiveOrder] = useState<RestockOrder | null>(null);
  const [receiveDraft, setReceiveDraft] = useState<ReceiveDraftItem[]>([]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data.products.filter((p) => {
      if (subTab === 'archived') return p.archived;
      if (p.archived) return false;
      if (subTab === 'low' && p.stockQty > p.minStock) return false;
      if (subTab === 'pools' && !p.parentProductId && !data.products.some((c) => c.parentProductId === p.id)) return false;
      if (subTab === 'damaged' && p.damagedQty <= 0) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (q && !`${p.name} ${p.sku} ${p.barcode} ${p.brand} ${p.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return sortItems(list, productSort, {
      amount: (p) => p.stockQty * p.salePrice,
      date: (p) => p.updatedAt || p.createdAt || '',
      name: (p) => p.name,
    });
  }, [data.products, subTab, categoryFilter, search, productSort]);

  const filteredMovements = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    const list = q
      ? data.stockMovements.filter((m) => `${m.productName} ${m.type} ${m.reference || ''} ${m.note} ${m.createdAt}`.toLowerCase().includes(q))
      : data.stockMovements;
    return sortItems(list, ledgerSort, {
      amount: (m) => Math.abs(m.qtyDelta),
      date: (m) => m.createdAt,
      name: (m) => m.productName,
    });
  }, [data.stockMovements, ledgerSearch, ledgerSort]);

  const openNewProduct = (prefillBarcode?: string) => {
    setAiTip('');
    setEditing({
      id: makeId('prd'),
      name: '',
      sku: `SKU-${String(data.products.length + 101)}`,
      barcode: prefillBarcode || generateEan13(),
      category: data.categories[0] || 'General',
      brand: '',
      listName: 'Main List',
      unit: 'pcs',
      costPrice: 0,
      salePrice: 0,
      stockQty: 0,
      minStock: 5,
      damagedQty: 0,
      archived: false,
      autoAddTradeStock: false,
    });
  };

  const handleSaveProduct = () => {
    if (!editing?.name?.trim()) {
      notify('Product name is required', 'error');
      return;
    }
    const now = new Date().toISOString();
    const product: Product = {
      id: editing.id || makeId('prd'),
      businessId: activeBusiness.id,
      name: editing.name.trim(),
      sku: (editing.sku || makeId('sku')).trim(),
      barcode: (editing.barcode || generateEan13()).trim(),
      category: editing.category || 'General',
      brand: editing.brand || '',
      listName: editing.listName || 'Main List',
      unit: editing.unit || 'pcs',
      costPrice: Number(editing.costPrice) || 0,
      salePrice: Number(editing.salePrice) || 0,
      stockQty: Number(editing.stockQty) || 0,
      minStock: Number(editing.minStock) || 0,
      expiryDate: editing.expiryDate || undefined,
      damagedQty: Number(editing.damagedQty) || 0,
      parentProductId: editing.parentProductId || undefined,
      parentDeductRatio: editing.parentProductId ? Number(editing.parentDeductRatio) || 1 : undefined,
      autoAddTradeStock: Boolean(editing.autoAddTradeStock),
      archived: Boolean(editing.archived),
      createdAt: editing.createdAt || now,
      updatedAt: now,
    };
    upsertProduct(product);
    setEditing(null);
    notify(`Saved "${product.name}"`, 'success');
  };

  const runAiStockHelper = async () => {
    if (!editing?.name?.trim()) {
      notify('Enter a product name first', 'error');
      return;
    }
    setAiBusy(true);
    setAiTip('');
    try {
      const resp = await fetch('/api/ai/stock-helper', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          productName: editing.name,
          costPrice: editing.costPrice || 0,
          currency: cur,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'AI helper failed');
      setEditing((prev) => ({
        ...prev,
        category: json.category || prev?.category,
        brand: json.brand || prev?.brand,
        sku: json.sku || prev?.sku,
        unit: json.unit || prev?.unit,
        salePrice: json.suggestedSalePrice || prev?.salePrice,
        minStock: json.suggestedMinStock || prev?.minStock,
      }));
      setAiTip(json.tip || 'Suggestions applied.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI helper unavailable', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleExportStockExcel = () => {
    exportToExcel(`${activeBusiness.name}_Stock_${todayIso()}.xlsx`, [
      {
        name: 'Inventory',
        rows: data.products.map((p) => ({
          Name: p.name,
          SKU: p.sku,
          Barcode: p.barcode,
          Category: p.category,
          Brand: p.brand,
          List: p.listName,
          Unit: p.unit,
          Qty: p.stockQty,
          MinStock: p.minStock,
          CostPrice: p.costPrice,
          SalePrice: p.salePrice,
          StockValue: p.stockQty * p.costPrice,
          Damaged: p.damagedQty,
          Expiry: p.expiryDate || '',
          Archived: p.archived ? 'Yes' : 'No',
        })),
      },
      {
        name: 'MovementLedger',
        rows: data.stockMovements.map((m) => ({
          Date: m.createdAt,
          Product: m.productName,
          Type: m.type,
          Delta: m.qtyDelta,
          BalanceAfter: m.balanceAfter,
          UnitCost: m.unitCost,
          Reference: m.reference,
          Note: m.note,
          Actor: m.actor,
          Device: m.deviceName,
        })),
      },
    ]);
  };

  const activeStickerCategories = useMemo(() => {
    const set = new Set<string>(data.categories);
    data.products.filter((p) => !p.archived).forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data.categories, data.products]);

  const stickerCandidateProducts = useMemo(() => {
    const q = stickerSearch.trim().toLowerCase();
    return data.products.filter((p) => {
      if (p.archived) return false;
      if (stickerCategories.length > 0 && !stickerCategories.includes(p.category)) return false;
      if (q && !`${p.name} ${p.sku} ${p.barcode} ${p.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data.products, stickerCategories, stickerSearch]);

  const getProductStickerCount = (p: Product) => {
    if (excludedStickerIds[p.id]) return 0;
    if (stickerOverrides[p.id] !== undefined) return Math.max(0, Math.round(stickerOverrides[p.id]));
    return Math.max(0, Math.round(p.stockQty));
  };

  // Build flat sticker array for A4 printing
  const stickersToPrint = useMemo(() => {
    const out: {prod: Product; key: string}[] = [];
    for (const p of stickerCandidateProducts) {
      const copies = getProductStickerCount(p);
      for (let i = 0; i < Math.min(copies, 300); i++) {
        out.push({prod: p, key: `${p.id}-${i}`});
      }
    }
    return out;
  }, [stickerCandidateProducts, excludedStickerIds, stickerOverrides]);

  const toggleStickerCategory = (cat: string) => {
    setStickerCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  };

  const adjustStickerQty = (p: Product, delta: number) => {
    setExcludedStickerIds((prev) => {
      if (!prev[p.id]) return prev;
      const next = {...prev};
      delete next[p.id];
      return next;
    });
    setStickerOverrides((prev) => {
      const curVal =
        prev[p.id] !== undefined ? prev[p.id] : Math.max(0, Math.round(p.stockQty));
      return {...prev, [p.id]: Math.max(0, Math.min(300, curVal + delta))};
    });
  };

  const setStickerQtyExact = (p: Product, value: number) => {
    const clean = Math.max(0, Math.min(300, Math.round(value) || 0));
    setExcludedStickerIds((prev) => {
      if (clean === 0) return {...prev, [p.id]: true};
      if (!prev[p.id]) return prev;
      const next = {...prev};
      delete next[p.id];
      return next;
    });
    setStickerOverrides((prev) => ({...prev, [p.id]: clean}));
  };

  const openStickerModalForProduct = (p?: Product) => {
    if (p) {
      const nextExcluded: Record<string, boolean> = {};
      data.products.filter((x) => !x.archived).forEach((x) => {
        if (x.id !== p.id) nextExcluded[x.id] = true;
      });
      setStickerCategories(p.category ? [p.category] : []);
      setExcludedStickerIds(nextExcluded);
      setStickerOverrides((prev) =>
        prev[p.id] !== undefined
          ? prev
          : {...prev, [p.id]: Math.max(1, Math.round(p.stockQty || 1))},
      );
      setStickerSearch('');
    }
    setShowStickers(true);
  };

  const gridCfg = DENSITY_GRID[density] || DENSITY_GRID[8];
  const lowItems = useMemo(
    () => data.products.filter((p) => !p.archived && p.stockQty <= p.minStock),
    [data.products],
  );
  const supplierNames = useMemo(
    () => data.parties.filter((p) => p.kind === 'supplier').map((p) => p.name),
    [data.parties],
  );
  const totalPages = Math.max(1, Math.ceil(stickersToPrint.length / gridCfg.perPage));
  const selectedStickerProductCount = stickerCandidateProducts.filter((p) => !excludedStickerIds[p.id]).length;

  const loadLowItemsIntoDraft = () => {
    setDraftItems(
      lowItems.map((p) => ({
        selected: true,
        productId: p.id,
        name: p.name,
        sku: p.sku,
        currentQty: p.stockQty,
        orderQty: Math.max(10, p.minStock * 2 - p.stockQty),
        unitCost: p.costPrice,
      })),
    );
    setDraftInitialized(true);
  };

  const openRestockBuilder = () => {
    if (!draftInitialized || draftItems.length === 0) {
      loadLowItemsIntoDraft();
    }
    setSubTab('restock');
  };

  const selectedDraftItems = draftItems.filter((d) => d.selected && d.orderQty > 0);
  const draftTotalEstimated = selectedDraftItems.reduce((s, d) => s + d.orderQty * d.unitCost, 0);

  const buildOrderFromDraft = (): RestockOrder => ({
    id: 'draft',
    businessId: activeBusiness.id,
    number: `PO-${todayIso().replace(/-/g, '')}-PREVIEW`,
    supplierName: restockSupplier.trim() || (isUr ? 'عام سپلائر' : 'General Supplier'),
    status: 'ordered',
    note: restockNote.trim() || undefined,
    items: selectedDraftItems.map<RestockOrderItem>((d) => ({
      productId: d.productId,
      name: d.name,
      sku: d.sku,
      currentQty: d.currentQty,
      orderQty: d.orderQty,
      unitCost: d.unitCost,
    })),
    totalEstimated: Math.round(draftTotalEstimated * 100) / 100,
    createdAt: new Date().toISOString(),
  });

  const exportRestockOrderPdf = async (order: RestockOrder, share: boolean) => {
    if (order.items.length === 0) {
      notify(isUr ? 'کم از کم ایک آئٹم منتخب کریں' : 'Select at least one item', 'error');
      return;
    }
    setPoPdfBusy(true);
    try {
      const pages = buildRestockOrderPadPages({
        business: activeBusiness,
        order,
        currency: cur,
        isUr,
        signatureDataUrl: activeStaff?.signatureDataUrl,
        signerName: activeStaff?.name,
      });
      await downloadHtmlPagesAsPdf(pages, `${activeBusiness.name}_${order.number}_${todayIso()}`, {
        orientation: 'portrait',
        share,
        shareTitle: `${activeBusiness.name} - ${order.number}`,
      });
      if (!share) {
        notify(isUr ? 'ریسٹاک PDF ڈاؤنلوڈ ہو گئی' : 'Restock order PDF downloaded', 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : (isUr ? 'PDF بنانے میں مسئلہ آیا' : 'Failed to generate PDF'), 'error');
    } finally {
      setPoPdfBusy(false);
    }
  };

  const openReceiveModal = (order: RestockOrder) => {
    setReceiveOrder(order);
    setReceiveDraft(
      order.items.map((it) => ({
        productId: it.productId,
        name: it.name,
        sku: it.sku,
        orderQty: it.orderQty,
        received: it.received !== false,
        receivedQty: typeof it.receivedQty === 'number' ? it.receivedQty : it.orderQty,
        unitCost: it.unitCost,
      })),
    );
  };

  const receiveDraftTotal = receiveDraft.reduce(
    (s, it) => s + (it.received ? Math.max(0, it.receivedQty) * Math.max(0, it.unitCost) : 0),
    0,
  );

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="no-print sticky top-14 z-10 -mx-4 md:-mx-6 px-4 md:px-6 py-2 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          {[
            ['all', lang === 'ur' ? 'تمام اسٹاک' : 'All Stock'],
            ['low', lang === 'ur' ? `کم اسٹاک (${lowItems.length})` : `Low (${lowItems.length})`],
            ['pools', lang === 'ur' ? 'مشترکہ اسٹاک' : 'Shared Pools'],
            ['damaged', lang === 'ur' ? 'خراب مال' : 'Damaged'],
            ['archived', lang === 'ur' ? 'محفوظ شدہ' : 'Archived'],
            ['restock', lang === 'ur' ? 'دوبارہ خریداری' : 'Restock Orders'],
            ['ledger', lang === 'ur' ? 'اسٹاک کھاتہ' : 'Movement Ledger'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id as typeof subTab)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                subTab === id ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setBarcodeInitialProductId(undefined);
              setBarcodeModal('scan');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 py-2 text-xs font-medium text-white shadow-sm"
          >
            <ScanBarcode className="w-3.5 h-3.5" />
            {lang === 'ur' ? 'بارکوڈ اسکین' : 'Scan Barcode'}
          </button>
          <button
            type="button"
            onClick={() => {
              setBarcodeInitialProductId(undefined);
              setBarcodeModal('generate');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600/40 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-900/60 px-3 py-2 text-xs font-medium"
          >
            <Barcode className="w-3.5 h-3.5" />
            {lang === 'ur' ? 'بارکوڈ بنائیں' : 'Generate Barcode'}
          </button>
          <button type="button" onClick={() => openStickerModalForProduct()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
            <Printer className="w-3.5 h-3.5" /> {lang === 'ur' ? 'اسٹیکرز' : 'Stickers'}
          </button>
          <button type="button" onClick={() => setShowMerge(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
            <GitMerge className="w-3.5 h-3.5" /> {lang === 'ur' ? 'زمرے ملائیں' : 'Merge Cat.'}
          </button>
          <button type="button" onClick={handleExportStockExcel} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
            <Download className="w-3.5 h-3.5" /> {lang === 'ur' ? 'ایکسل' : 'Excel'}
          </button>
          <button type="button" onClick={() => triggerPrint(`${activeBusiness.name}_Stock_${todayIso()}`)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
            <Printer className="w-3.5 h-3.5" /> {lang === 'ur' ? 'پرنٹ / پی ڈی ایف' : 'Print / PDF'}
          </button>
          <button type="button" onClick={() => openNewProduct()} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3.5 py-2 text-xs font-medium text-white">
            <Plus className="w-3.5 h-3.5" /> {lang === 'ur' ? 'نئی چیز' : 'Add Product'}
          </button>
        </div>
      </div>

      {/* Low Stock Notification Banner */}
      {lowItems.length > 0 && subTab !== 'restock' && (
        <div className="no-print rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
                {isUr
                  ? `کم اسٹاک الرٹ: ${lowItems.length} اشیاء ختم ہونے والی ہیں`
                  : `Low Stock Alert: ${lowItems.length} ${lowItems.length === 1 ? 'item needs' : 'items need'} restocking`}
              </p>
              <p className="text-xs text-amber-800/90 dark:text-amber-300/90 truncate">
                {lowItems.slice(0, 5).map((p) => `${p.name} (${p.stockQty})`).join(' · ')}
                {lowItems.length > 5 ? ` +${lowItems.length - 5}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSubTab('low')}
              className="rounded-lg border border-amber-400 dark:border-amber-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200"
            >
              {isUr ? 'کم اسٹاک دیکھیں' : 'View Low'}
            </button>
            <button
              type="button"
              onClick={openRestockBuilder}
              className="rounded-lg bg-amber-600 hover:bg-amber-700 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm"
            >
              {isUr ? 'ایڈجسٹ کریں اور آرڈر PDF بنائیں' : 'Adjust & Restock PO'}
            </button>
          </div>
        </div>
      )}

      {/* Filters */}
      {subTab !== 'restock' && subTab !== 'ledger' && (
        <div className="no-print flex flex-wrap gap-2 items-center">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, SKU, barcode, brand..."
            className="flex-1 min-w-[180px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
          >
            <option value="all">All Categories</option>
            {data.categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <SortBar
            value={productSort}
            onChange={setProductSort}
            lang={lang}
            labels={{
              amountDesc: lang === 'ur' ? 'زیادہ مالیت پہلے' : 'Highest Value',
              amountAsc: lang === 'ur' ? 'کم مالیت پہلے' : 'Lowest Value',
            }}
          />
        </div>
      )}

      {/* Main Content */}
      {subTab === 'ledger' ? (
        <div className="space-y-2">
          <SortBar
            value={ledgerSort}
            onChange={setLedgerSort}
            search={ledgerSearch}
            onSearchChange={setLedgerSearch}
            searchPlaceholder={lang === 'ur' ? 'آئٹم، حوالہ یا نوٹ تلاش کریں...' : 'Search product, ref, note...'}
            lang={lang}
            labels={{
              amountDesc: lang === 'ur' ? 'زیادہ تعداد پہلے' : 'Highest Qty',
              amountAsc: lang === 'ur' ? 'کم تعداد پہلے' : 'Lowest Qty',
            }}
          />
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                  <th className="px-3 py-2.5 text-start font-medium">Time</th>
                  <th className="px-3 py-2.5 text-start font-medium">Product</th>
                  <th className="px-3 py-2.5 text-start font-medium">Type</th>
                  <th className="px-3 py-2.5 text-end font-medium">Delta</th>
                  <th className="px-3 py-2.5 text-end font-medium">Balance</th>
                  <th className="px-3 py-2.5 text-start font-medium">Reference / Note</th>
                  <th className="px-3 py-2.5 text-start font-medium">Actor / Device</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredMovements.length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No stock movements found.</td></tr>
                ) : (
                  filteredMovements.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-2 font-mono text-slate-500">{String(m.createdAt || '').slice(0, 16).replace('T', ' ')}</td>
                      <td className="px-3 py-2 font-medium">{m.productName}</td>
                      <td className="px-3 py-2 font-mono">{m.type}</td>
                      <td className={`px-3 py-2 text-end font-mono font-semibold ${m.qtyDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {m.qtyDelta >= 0 ? `+${m.qtyDelta}` : m.qtyDelta}
                      </td>
                      <td className="px-3 py-2 text-end font-mono tabular-nums">{m.balanceAfter}</td>
                      <td className="px-3 py-2">{m.reference ? `${m.reference} · ` : ''}{m.note}</td>
                      <td className="px-3 py-2 text-slate-500">{m.actor} · {m.deviceName}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'restock' ? (
        <div className="space-y-4">
          {/* Pre-PDF Restock Order Adjustment Builder */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {isUr
                    ? `ریسٹاک آرڈر ایڈجسٹمنٹ بلڈر (${selectedDraftItems.length}/${draftItems.length} منتخب)`
                    : `Restock Order Adjustment Builder (${selectedDraftItems.length}/${draftItems.length} selected)`}
                </h3>
                <p className="text-xs text-slate-500">
                  {isUr
                    ? 'PDF بنانے سے پہلے اشیاء منتخب کریں اور مقدار / ریٹ ایڈجسٹ کریں۔'
                    : 'Check/uncheck items and adjust quantities & unit costs before creating or downloading the PO PDF.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={loadLowItemsIntoDraft}
                  className="rounded-lg border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200"
                >
                  {isUr ? `کم اسٹاک لوڈ کریں (${lowItems.length})` : `Load Low Stock (${lowItems.length})`}
                </button>
                {draftItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const allSelected = draftItems.every((d) => d.selected);
                      setDraftItems((prev) => prev.map((d) => ({...d, selected: !allSelected})));
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                  >
                    {draftItems.every((d) => d.selected)
                      ? (isUr ? 'سب غیر منتخب' : 'Deselect All')
                      : (isUr ? 'سب منتخب' : 'Select All')}
                  </button>
                )}
              </div>
            </div>

            {/* Supplier & Note + Add Extra Product */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <input
                  type="text"
                  list="restock-suppliers"
                  value={restockSupplier}
                  onChange={(e) => setRestockSupplier(e.target.value)}
                  placeholder={isUr ? 'سپلائر کا نام' : 'Supplier Name'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <datalist id="restock-suppliers">
                  {supplierNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
              <input
                type="text"
                value={restockNote}
                onChange={(e) => setRestockNote(e.target.value)}
                placeholder={isUr ? 'آرڈر نوٹ (اختیاری)' : 'Order note (optional)'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <div className="flex gap-1.5">
                <select
                  value={extraProductId}
                  onChange={(e) => setExtraProductId(e.target.value)}
                  className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs"
                >
                  <option value="">{isUr ? '+ مزید چیز شامل کریں...' : '+ Add extra product...'}</option>
                  {data.products
                    .filter((p) => !p.archived && !draftItems.some((d) => d.productId === p.id))
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.stockQty})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!extraProductId}
                  onClick={() => {
                    const p = data.products.find((x) => x.id === extraProductId);
                    if (!p) return;
                    setDraftItems((prev) => [
                      ...prev,
                      {
                        selected: true,
                        productId: p.id,
                        name: p.name,
                        sku: p.sku,
                        currentQty: p.stockQty,
                        orderQty: Math.max(10, p.minStock * 2 - p.stockQty || 10),
                        unitCost: p.costPrice,
                      },
                    ]);
                    setExtraProductId('');
                  }}
                  className="rounded-lg bg-slate-900 dark:bg-slate-700 px-3 py-2 text-xs font-medium text-white disabled:opacity-40"
                >
                  {isUr ? 'شامل' : 'Add'}
                </button>
              </div>
            </div>

            {/* Editable Items Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <th className="px-3 py-2 w-10 text-center">✓</th>
                    <th className="px-3 py-2 text-start font-semibold">{isUr ? 'آئٹم / کوڈ' : 'Product / SKU'}</th>
                    <th className="px-3 py-2 text-center font-semibold">{isUr ? 'موجودہ' : 'Stock'}</th>
                    <th className="px-3 py-2 text-center font-semibold">{isUr ? 'آرڈر مقدار' : 'Order Qty'}</th>
                    <th className="px-3 py-2 text-end font-semibold">{isUr ? 'ریٹ' : 'Unit Cost'}</th>
                    <th className="px-3 py-2 text-end font-semibold">{isUr ? 'کل رقم' : 'Line Total'}</th>
                    <th className="px-2 py-2 w-9" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {draftItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        {lowItems.length > 0
                          ? (isUr ? 'اوپر "کم اسٹاک لوڈ کریں" پر کلک کریں۔' : 'Click "Load Low Stock" above to start adjusting items.')
                          : (isUr ? 'کوئی کم اسٹاک چیز نہیں ہے۔ اوپر سے کوئی چیز شامل کریں۔' : 'No low-stock items right now. Add any product above.')}
                      </td>
                    </tr>
                  ) : (
                    draftItems.map((it, idx) => (
                      <tr key={it.productId} className={it.selected ? '' : 'opacity-45 bg-slate-50/50 dark:bg-slate-900/50'}>
                        <td className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={it.selected}
                            onChange={(e) =>
                              setDraftItems((prev) =>
                                prev.map((x, i) => (i === idx ? {...x, selected: e.target.checked} : x)),
                              )
                            }
                            className="accent-teal-700 w-4 h-4 cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{it.name}</p>
                          <p className="font-mono text-[10px] text-slate-500">{it.sku}</p>
                        </td>
                        <td className="px-3 py-2 text-center font-mono font-bold text-amber-600 dark:text-amber-400">
                          {it.currentQty}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setDraftItems((prev) =>
                                  prev.map((x, i) => (i === idx ? {...x, orderQty: Math.max(1, x.orderQty - 1)} : x)),
                                )
                              }
                              className="h-7 w-7 rounded border border-slate-300 dark:border-slate-700 flex items-center justify-center"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              type="number"
                              min={0}
                              value={it.orderQty}
                              onChange={(e) =>
                                setDraftItems((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? {...x, orderQty: Math.max(0, Number(e.target.value) || 0)} : x,
                                  ),
                                )
                              }
                              className="w-16 text-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 py-1 font-mono font-bold"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setDraftItems((prev) =>
                                  prev.map((x, i) => (i === idx ? {...x, orderQty: x.orderQty + 1} : x)),
                                )
                              }
                              className="h-7 w-7 rounded border border-slate-300 dark:border-slate-700 flex items-center justify-center"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-end">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={it.unitCost}
                            onChange={(e) =>
                              setDraftItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? {...x, unitCost: Math.max(0, Number(e.target.value) || 0)} : x,
                                ),
                              )
                            }
                            className="w-24 text-end rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono"
                          />
                        </td>
                        <td className="px-3 py-2 text-end font-mono font-bold whitespace-nowrap">
                          {formatMoney(it.orderQty * it.unitCost, cur)}
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => setDraftItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-rose-600 p-1"
                            aria-label="Remove"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Summary & Actions (Save PO / PDF / Share / Print) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isUr ? 'کل تخمینہ:' : 'Estimated Total:'}{' '}
                <span className="font-mono text-teal-700 dark:text-teal-400">
                  {formatMoney(draftTotalEstimated, cur)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={selectedDraftItems.length === 0}
                  onClick={() => {
                    createRestockOrder({
                      supplierName: restockSupplier.trim() || (isUr ? 'عام سپلائر' : 'General Supplier'),
                      status: 'ordered',
                      note: restockNote.trim() || undefined,
                      items: selectedDraftItems.map((d) => ({
                        productId: d.productId,
                        name: d.name,
                        sku: d.sku,
                        currentQty: d.currentQty,
                        orderQty: d.orderQty,
                        unitCost: d.unitCost,
                      })),
                      totalEstimated: Math.round(draftTotalEstimated * 100) / 100,
                    });
                    setRestockSupplier('');
                    setRestockNote('');
                  }}
                  className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
                >
                  {isUr ? 'ریسٹاک PO محفوظ کریں' : 'Save Restock PO'}
                </button>
                {permissions.canExportData && (
                  <>
                    <button
                      type="button"
                      disabled={selectedDraftItems.length === 0 || poPdfBusy}
                      onClick={() => exportRestockOrderPdf(buildOrderFromDraft(), false)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      <FileDown className="w-3.5 h-3.5" /> {isUr ? 'PO PDF ڈاؤنلوڈ' : 'Download PO PDF'}
                    </button>
                    <button
                      type="button"
                      disabled={selectedDraftItems.length === 0 || poPdfBusy}
                      onClick={() => exportRestockOrderPdf(buildOrderFromDraft(), true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium disabled:opacity-40"
                    >
                      <Share2 className="w-3.5 h-3.5" /> {isUr ? 'شیئر' : 'Share'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Saved Restock Orders History */}
          <div className="space-y-3">
            {data.restockOrders.length === 0 ? (
              <p className="text-center text-sm text-slate-400 py-8">
                {isUr ? 'ابھی کوئی ریسٹاک آرڈر محفوظ نہیں۔' : 'No restock orders created yet.'}
              </p>
            ) : (
              data.restockOrders.map((order) => {
                const isReceived = order.status === 'received';
                const receivedItemsCount = order.items.filter((i) => i.received !== false && (i.receivedQty ?? i.orderQty) > 0).length;
                return (
                  <div key={order.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm flex flex-wrap items-center gap-2">
                          <span>{order.number} · {order.supplierName}</span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                              isReceived
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            }`}
                          >
                            {isReceived ? (isUr ? 'موصول شدہ' : 'RECEIVED') : (isUr ? 'زیرِ التواء' : 'ORDERED')}
                          </span>
                        </p>
                        <p className="text-xs text-slate-500 font-mono mt-0.5">
                          {String(order.createdAt || '').slice(0, 10)} ·{' '}
                          {isReceived
                            ? `${receivedItemsCount}/${order.items.length} ${isUr ? 'موصول' : 'received'}`
                            : `${order.items.length} ${isUr ? 'اشیاء' : 'items'}`}{' '}
                          · {formatMoney(order.totalEstimated, cur)}
                        </p>
                        {order.note && <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{order.note}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {permissions.canExportData && (
                          <>
                            <button
                              type="button"
                              disabled={poPdfBusy}
                              onClick={() => exportRestockOrderPdf(order, false)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium disabled:opacity-40"
                            >
                              <FileDown className="w-3.5 h-3.5" /> PDF
                            </button>
                            <button
                              type="button"
                              disabled={poPdfBusy}
                              onClick={() => exportRestockOrderPdf(order, true)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium disabled:opacity-40"
                            >
                              <Share2 className="w-3.5 h-3.5" /> {isUr ? 'شیئر' : 'Share'}
                            </button>
                          </>
                        )}
                        {!isReceived && (
                          <button
                            type="button"
                            onClick={() => openReceiveModal(order)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            {isUr ? 'وصول اور ایڈجسٹ کریں' : 'Receive & Adjust Stock'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Compact Ordered / Received summary */}
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                      {order.items.map((it) => {
                        const got = it.received !== false ? (it.receivedQty ?? it.orderQty) : 0;
                        return (
                          <span key={it.productId} className={isReceived && got === 0 ? 'line-through text-rose-500' : ''}>
                            <strong>{it.name}</strong>: {isReceived ? `${got}/${it.orderQty}` : `×${it.orderQty}`}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <div className="px-4 pt-3">
            <PrintBrandHeader
              business={activeBusiness}
              title={lang === 'ur' ? 'اسٹاک اور مال کی فہرست' : 'Stock Inventory Report'}
              subtitle={`${filteredProducts.length} ${lang === 'ur' ? 'آئٹمز' : 'items'}`}
              lang={lang}
            />
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                <th className="px-4 py-3 text-start font-medium">Product</th>
                <th className="px-4 py-3 text-start font-medium">Category / List</th>
                <th className="px-4 py-3 text-end font-medium">Cost</th>
                <th className="px-4 py-3 text-end font-medium">Sale</th>
                <th className="px-4 py-3 text-end font-medium">Stock</th>
                <th className="no-print px-4 py-3 text-end font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredProducts.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No products in this view. Click "Add Product" to start.</td></tr>
              ) : (
                filteredProducts.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</p>
                      <p className="text-xs font-mono text-slate-500">
                        {p.sku} · {p.barcode}
                        {p.parentProductId ? ' · Linked Pool' : ''}
                        {p.damagedQty > 0 ? ` · Dmg: ${p.damagedQty}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400">{p.category} · {p.listName}</td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums text-xs">{formatMoney(p.costPrice, cur)}</td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums font-medium">{formatMoney(p.salePrice, cur)}</td>
                    <td className={`px-4 py-2.5 text-end font-mono tabular-nums font-bold ${p.stockQty <= p.minStock ? 'text-amber-600 dark:text-amber-400' : ''}`}>
                      {p.stockQty} {p.unit}
                    </td>
                    <td className="no-print px-4 py-2.5 text-end whitespace-nowrap space-x-2 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setBarcodeInitialProductId(p.id);
                          setBarcodeModal('generate');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-teal-600/30 bg-teal-50 dark:bg-teal-950/40 px-2 py-1 text-[11px] font-medium text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-900/60"
                        title={lang === 'ur' ? 'بارکوڈ بنائیں' : 'Generate Barcode'}
                      >
                        <Barcode className="w-3 h-3" />
                        {lang === 'ur' ? 'بارکوڈ' : 'Barcode'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openStickerModalForProduct(p)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        title={lang === 'ur' ? 'اسٹیکر پرنٹ کریں' : 'Print Stickers'}
                      >
                        <Printer className="w-3 h-3" />
                      </button>
                      <button type="button" onClick={() => {setEditing(p); setAiTip('');}} className="text-teal-700 dark:text-teal-400 hover:underline">
                        {lang === 'ur' ? 'ترمیم' : 'Edit'}
                      </button>
                      <button type="button" onClick={() => {setAdjustTarget(p); setAdjustQty(1); setAdjustNote('');}} className="text-sky-700 dark:text-sky-400 hover:underline">
                        {lang === 'ur' ? 'تبدیل' : 'Adjust'}
                      </button>
                      {businesses.length > 1 && (
                        <button type="button" onClick={() => {setTransferTarget(p); setTransferBizId(businesses.find((b) => b.id !== activeBusiness.id)?.id || '');}} className="text-indigo-700 dark:text-indigo-400 hover:underline">
                          <ArrowLeftRight className="w-3 h-3 inline" /> {lang === 'ur' ? 'منتقلی' : 'Transfer'}
                        </button>
                      )}
                      <button type="button" onClick={() => upsertProduct({...p, archived: !p.archived}, p.archived ? 'UNARCHIVE_PRODUCT' : 'ARCHIVE_PRODUCT')} className="text-slate-500 hover:underline">
                        {p.archived ? (lang === 'ur' ? 'بحال' : 'Unarchive') : (lang === 'ur' ? 'محفوظ' : 'Archive')}
                      </button>
                      <button type="button" onClick={() => softDelete('product', p.id)} className="text-rose-600 hover:underline">
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <div className="px-4 pb-3">
            <PrintBrandFooter business={activeBusiness} lang={lang} />
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-xl space-y-4 my-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Product Details</h3>
              <button type="button" onClick={() => setEditing(null)} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2 flex gap-2">
                <input
                  type="text"
                  value={editing.name || ''}
                  onChange={(e) => setEditing((prev) => ({...prev, name: e.target.value}))}
                  placeholder="Product Name"
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={runAiStockHelper}
                  disabled={aiBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700/40 bg-teal-50 dark:bg-teal-950 px-3 py-2 text-xs font-medium text-teal-800 dark:text-teal-300 whitespace-nowrap"
                >
                  <Bot className="w-3.5 h-3.5" /> {aiBusy ? 'Thinking...' : 'AI Helper'}
                </button>
              </div>
              {aiTip && <p className="sm:col-span-2 text-xs text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 p-2 rounded-lg">{aiTip}</p>}

              <input type="text" value={editing.sku || ''} onChange={(e) => setEditing((p) => ({...p, sku: e.target.value}))} placeholder="SKU" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
              <div className="flex gap-2">
                <input type="text" value={editing.barcode || ''} onChange={(e) => setEditing((p) => ({...p, barcode: e.target.value}))} placeholder="EAN-13 Barcode" className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
                <button type="button" onClick={() => setEditing((p) => ({...p, barcode: generateEan13()}))} className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 text-xs">Gen</button>
              </div>
              <input type="text" value={editing.category || ''} onChange={(e) => setEditing((p) => ({...p, category: e.target.value}))} placeholder="Category" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              <input type="text" value={editing.brand || ''} onChange={(e) => setEditing((p) => ({...p, brand: e.target.value}))} placeholder="Brand" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              <input type="text" value={editing.listName || ''} onChange={(e) => setEditing((p) => ({...p, listName: e.target.value}))} placeholder="Stock List (e.g. Main / Godown)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              <input type="text" value={editing.unit || ''} onChange={(e) => setEditing((p) => ({...p, unit: e.target.value}))} placeholder="Unit (pcs, kg, pack)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />

              <MathInput label="Cost Price" value={Number(editing.costPrice) || 0} onChange={(v) => setEditing((p) => ({...p, costPrice: v}))} prefix={cur} />
              <MathInput label="Sale Price" value={Number(editing.salePrice) || 0} onChange={(v) => setEditing((p) => ({...p, salePrice: v}))} prefix={cur} />
              <MathInput label="Stock Quantity" value={Number(editing.stockQty) || 0} onChange={(v) => setEditing((p) => ({...p, stockQty: v}))} />
              <MathInput label="Low Stock Alert" value={Number(editing.minStock) || 0} onChange={(v) => setEditing((p) => ({...p, minStock: v}))} />

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Expiry Date (Optional)</label>
                <input type="date" value={editing.expiryDate || ''} onChange={(e) => setEditing((p) => ({...p, expiryDate: e.target.value}))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Linked Parent Pool (optional)</label>
                <select
                  value={editing.parentProductId || ''}
                  onChange={(e) => setEditing((p) => ({...p, parentProductId: e.target.value || undefined}))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="">None (Standalone)</option>
                  {data.products.filter((x) => x.id !== editing.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </div>
              {editing.parentProductId && (
                <MathInput label="Parent Deduct Ratio per 1 sale" value={Number(editing.parentDeductRatio) || 1} onChange={(v) => setEditing((p) => ({...p, parentDeductRatio: v}))} />
              )}
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 sm:col-span-2">
                <input type="checkbox" checked={Boolean(editing.autoAddTradeStock)} onChange={(e) => setEditing((p) => ({...p, autoAddTradeStock: e.target.checked}))} className="accent-teal-700" />
                Auto-Add Trade Stock enabled for this item
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
              <button type="button" onClick={handleSaveProduct} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white">Save Product</button>
            </div>
          </div>
        </div>
      )}

      {/* Adjust / Damage / Expiry Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="font-semibold text-sm">Adjust Stock · {adjustTarget.name}</h3>
            <select value={adjustType} onChange={(e) => setAdjustType(e.target.value as typeof adjustType)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="adjustment">Manual Adjustment (+/-)</option>
              <option value="damage">Damage Deduction (-)</option>
              <option value="expiry">Expiry Deduction (-)</option>
              <option value="auto_trade">Auto-Add Trade Stock (+)</option>
            </select>
            <MathInput label="Quantity" value={adjustQty} onChange={setAdjustQty} allowNegative={adjustType === 'adjustment'} />
            <input type="text" value={adjustNote} onChange={(e) => setAdjustNote(e.target.value)} placeholder="Reason / note" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAdjustTarget(null)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button>
              <button
                type="button"
                onClick={() => {
                  const delta = adjustType === 'damage' || adjustType === 'expiry' ? -Math.abs(adjustQty) : adjustType === 'auto_trade' ? Math.abs(adjustQty) : adjustQty;
                  adjustProductStock(adjustTarget.id, delta, adjustType, adjustNote || adjustType);
                  setAdjustTarget(null);
                  notify('Stock ledger updated', 'success');
                }}
                className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inter-Business Stock Transfer Modal */}
      {transferTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="font-semibold text-sm">Transfer · {transferTarget.name}</h3>
            <select value={transferBizId} onChange={(e) => setTransferBizId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {businesses.filter((b) => b.id !== activeBusiness.id).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <MathInput label="Quantity to transfer" value={transferQty} onChange={setTransferQty} />
            <input type="text" value={transferNote} onChange={(e) => setTransferNote(e.target.value)} placeholder="Transfer note" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setTransferTarget(null)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button>
              <button type="button" onClick={() => {transferStockBetweenBusinesses(transferTarget.id, transferBizId, transferQty, transferNote); setTransferTarget(null);}} className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white">Transfer</button>
            </div>
          </div>
        </div>
      )}

      {/* Merge Categories Modal */}
      {showMerge && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="font-semibold text-sm">Merge Categories</h3>
            <select value={mergeSource} onChange={(e) => setMergeSource(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="">Source Category...</option>
              {data.categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={mergeTarget} onChange={(e) => setMergeTarget(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="">Target Category...</option>
              {data.categories.filter((c) => c !== mergeSource).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowMerge(false)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button>
              <button type="button" onClick={() => {mergeCategories(mergeSource, mergeTarget); setShowMerge(false);}} className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white">Merge</button>
            </div>
          </div>
        </div>
      )}

      {/* A4 Barcode Sticker Printing & PDF Share Modal (4x to 9x — up to 189/page!) */}
      {showStickers && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 p-2 md:p-5 overflow-y-auto">
          <div className="print-sheet mx-auto max-w-6xl rounded-2xl bg-white text-slate-900 p-4 md:p-5 shadow-2xl space-y-3">
            {/* Header */}
            <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold">
                  {lang === 'ur' ? 'A4 بارکوڈ اسٹیکر پرنٹ اور PDF' : 'A4 Barcode Sticker Printing & PDF Share'}
                </h3>
                <p className="text-xs text-slate-500">
                  {lang === 'ur'
                    ? `گرڈ ${gridCfg.cols}×${gridCfg.rows} = ${gridCfg.perPage} فی صفحہ · منتخب اشیاء: ${selectedStickerProductCount} · کل اسٹیکر: ${stickersToPrint.length} · صفحات: ${totalPages}`
                    : `Grid ${gridCfg.cols}×${gridCfg.rows} = ${gridCfg.perPage}/page · Selected: ${selectedStickerProductCount} · Total Stickers: ${stickersToPrint.length} · Pages: ${totalPages}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  disabled={stickersToPrint.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white"
                >
                  <Printer className="w-4 h-4" />
                  {lang === 'ur' ? 'A4 پرنٹ / PDF محفوظ کریں' : 'Print A4 / Save PDF'}
                </button>
                <button type="button" onClick={() => setShowStickers(false)} className="p-2 rounded-lg hover:bg-slate-100">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Step 1: Categories Selector (Top!) */}
            <div className="no-print rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  {lang === 'ur' ? '۱۔ زمرے منتخب کریں:' : '1. Select Categories:'}
                </span>
                {stickerCategories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStickerCategories([])}
                    className="text-[11px] text-teal-700 hover:underline font-medium"
                  >
                    {lang === 'ur' ? 'تمام زمرے دکھائیں' : 'Show All Categories'}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setStickerCategories([])}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                    stickerCategories.length === 0
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {lang === 'ur' ? 'سب' : 'All'} ({data.products.filter((p) => !p.archived).length})
                </button>
                {activeStickerCategories.map((cat) => {
                  const count = data.products.filter((p) => !p.archived && p.category === cat).length;
                  const active = stickerCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleStickerCategory(cat)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {cat} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Product Selection & Auto Stock Qty Adjuster */}
            <div className="no-print rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  {lang === 'ur'
                    ? '۲۔ اشیاء منتخب کریں اور تعداد کم یا زیادہ کریں (خودکار = اسٹاک تعداد):'
                    : '2. Select Products & Adjust Quantity (Auto = Stock Qty):'}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = {...excludedStickerIds};
                      stickerCandidateProducts.forEach((p) => delete next[p.id]);
                      setExcludedStickerIds(next);
                    }}
                    className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-medium"
                  >
                    {lang === 'ur' ? 'سب منتخب' : 'Select All'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = {...excludedStickerIds};
                      stickerCandidateProducts.forEach((p) => {
                        next[p.id] = true;
                      });
                      setExcludedStickerIds(next);
                    }}
                    className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-medium"
                  >
                    {lang === 'ur' ? 'سب ہٹائیں' : 'Clear All'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextOverrides = {...stickerOverrides};
                      stickerCandidateProducts.forEach((p) => delete nextOverrides[p.id]);
                      setStickerOverrides(nextOverrides);
                    }}
                    className="px-2 py-1 rounded bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-[11px] font-medium"
                  >
                    {lang === 'ur' ? 'اسٹاک کے مطابق ری سیٹ' : 'Reset = Stock Qty'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextOverrides = {...stickerOverrides};
                      const nextExcluded = {...excludedStickerIds};
                      stickerCandidateProducts.forEach((p) => {
                        nextOverrides[p.id] = 1;
                        delete nextExcluded[p.id];
                      });
                      setStickerOverrides(nextOverrides);
                      setExcludedStickerIds(nextExcluded);
                    }}
                    className="px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-medium"
                  >
                    {lang === 'ur' ? 'ہر ایک کا 1' : '1 Each'}
                  </button>
                </div>
              </div>

              <input
                type="search"
                value={stickerSearch}
                onChange={(e) => setStickerSearch(e.target.value)}
                placeholder={
                  lang === 'ur' ? 'منتخب زمروں میں چیز تلاش کریں...' : 'Search products in selected categories...'
                }
                className="w-full sm:max-w-xs rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto pr-1">
                {stickerCandidateProducts.length === 0 ? (
                  <p className="col-span-full py-4 text-center text-xs text-slate-400">
                    {lang === 'ur' ? 'کوئی چیز نہیں ملی۔' : 'No matching products.'}
                  </p>
                ) : (
                  stickerCandidateProducts.map((p) => {
                    const checked = !excludedStickerIds[p.id];
                    const count = getProductStickerCount(p);
                    const isOverridden = stickerOverrides[p.id] !== undefined;
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-xs transition-colors ${
                          checked ? 'border-teal-300 bg-teal-50/40' : 'border-slate-200 bg-slate-50 opacity-65'
                        }`}
                      >
                        <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const on = e.target.checked;
                              setExcludedStickerIds((prev) => {
                                if (on) {
                                  const next = {...prev};
                                  delete next[p.id];
                                  return next;
                                }
                                return {...prev, [p.id]: true};
                              });
                            }}
                          />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-800">{p.name}</p>
                            <p className="truncate text-[10px] text-slate-500 font-mono">
                              {lang === 'ur' ? 'اسٹاک' : 'Stock'}: {p.stockQty} · {formatMoney(p.salePrice, cur)}
                              {isOverridden ? (lang === 'ur' ? ' · تبدیل شدہ' : ' · adjusted') : ''}
                            </p>
                          </div>
                        </label>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => adjustStickerQty(p, -1)}
                            className="w-6 h-6 rounded border border-slate-300 bg-white hover:bg-slate-100 flex items-center justify-center"
                            aria-label="Decrease"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min={0}
                            max={300}
                            value={checked ? count : 0}
                            onChange={(e) => setStickerQtyExact(p, Number(e.target.value))}
                            className="w-11 h-6 rounded border border-slate-300 bg-white text-center font-mono text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => adjustStickerQty(p, 1)}
                            className="w-6 h-6 rounded border border-slate-300 bg-white hover:bg-slate-100 flex items-center justify-center"
                            aria-label="Increase"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Step 3: A4 Density (7x / 8x / 9x highlighted) + Hide/Show Toggles */}
            <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-slate-700 me-1">
                  {lang === 'ur' ? '۳۔ A4 سائز:' : '3. A4 Size:'}
                </span>
                {[4, 5, 6, 7, 8, 9].map((d) => {
                  const cfg = DENSITY_GRID[d];
                  const isRecommended = d >= 7;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDensity(d)}
                      title={`${cfg.cols}×${cfg.rows} = ${cfg.perPage}/page`}
                      className={`px-2.5 py-1 rounded font-mono font-semibold border transition-colors ${
                        density === d
                          ? 'bg-slate-900 text-white border-slate-900'
                          : isRecommended
                            ? 'bg-white text-teal-800 border-teal-400 hover:bg-teal-50'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {d}×
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                  <input type="checkbox" checked={showShopName} onChange={(e) => setShowShopName(e.target.checked)} />
                  {lang === 'ur' ? 'دکان کا نام' : 'Shop Name'}
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                  <input type="checkbox" checked={showProductName} onChange={(e) => setShowProductName(e.target.checked)} />
                  {lang === 'ur' ? 'چیز کا نام' : 'Product Name'}
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                  <input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />
                  {lang === 'ur' ? 'قیمت' : 'Price'}
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                  <input type="checkbox" checked={showBarcodeText} onChange={(e) => setShowBarcodeText(e.target.checked)} />
                  {lang === 'ur' ? 'بارکوڈ نمبر' : 'Barcode No.'}
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                  <input type="checkbox" checked={showBorder} onChange={(e) => setShowBorder(e.target.checked)} />
                  {lang === 'ur' ? 'بارڈر' : 'Border'}
                </label>
              </div>
            </div>

            {/* Compact A4 Sticker Sheet Grid */}
            <div
              className={`grid ${density >= 7 ? 'gap-[2px]' : 'gap-1'}`}
              style={{gridTemplateColumns: `repeat(${gridCfg.cols}, minmax(0, 1fr))`}}
            >
              {stickersToPrint.length === 0 ? (
                <p className="col-span-full py-10 text-center text-sm text-slate-400">
                  {lang === 'ur'
                    ? 'کوئی اسٹیکر منتخب نہیں۔ اوپر سے زمرہ یا چیز منتخب کریں یا + بٹن سے تعداد بڑھائیں۔'
                    : 'No stickers queued. Select categories/products above or use + to set sticker quantities.'}
                </p>
              ) : (
                stickersToPrint.map(({prod, key}) => {
                  const barHeight = density >= 9 ? 14 : density === 8 ? 16 : density === 7 ? 18 : 24;
                  const barWidth = density >= 9 ? 0.8 : density === 8 ? 0.9 : density === 7 ? 1.0 : 1.15;
                  const barFont = density >= 9 ? 6 : density === 8 ? 6.5 : density === 7 ? 7 : 8;
                  return (
                    <div
                      key={key}
                      className={`sticker-cell flex flex-col items-center justify-center text-center bg-white overflow-hidden ${
                        density >= 8 ? 'px-[2px] py-[2px]' : density === 7 ? 'px-0.5 py-[2px]' : 'p-1'
                      } ${showBorder ? 'border border-slate-500' : ''}`}
                    >
                      {showShopName && (
                        <p className={`${density >= 8 ? 'text-[6px]' : 'text-[7px]'} font-bold truncate max-w-full leading-[1.05] mb-0`}>
                          {activeBusiness.name}
                        </p>
                      )}
                      {showProductName && (
                        <p className={`${density >= 8 ? 'text-[6px]' : 'text-[7px]'} font-medium truncate max-w-full leading-[1.05] mb-0`}>
                          {prod.name}
                        </p>
                      )}
                      <BarcodeSvg
                        value={prod.barcode || prod.sku}
                        height={barHeight}
                        width={barWidth}
                        displayValue={showBarcodeText}
                        fontSize={barFont}
                        textMargin={0}
                        margin={0}
                        className="w-full"
                      />
                      {showPrice && (
                        <p className={`${density >= 8 ? 'text-[6.5px]' : 'text-[8px]'} font-mono font-bold leading-[1.05] mt-0`}>
                          {formatMoney(prod.salePrice, cur)}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <div className="print-only mt-2 pt-1.5 border-t border-slate-300 flex items-center justify-center gap-1.5 text-[9px] text-slate-500">
              <img
                src={APP_BRAND.logoUrl}
                alt={APP_BRAND.name}
                className="w-4 h-4 rounded object-contain"
              />
              <span>
                {activeBusiness.name} · {lang === 'ur' ? 'تیار کردہ:' : 'Generated by:'}{' '}
                <strong className="text-slate-700">{APP_BRAND.name}</strong>
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Barcode Scan & Generate Modal */}
      {barcodeModal && (
        <BarcodeModal
          initialTab={barcodeModal}
          initialProductId={barcodeInitialProductId}
          products={data.products}
          currencySymbol={cur}
          shopName={activeBusiness.name}
          lang={lang}
          onClose={() => {
            setBarcodeModal(null);
            setBarcodeInitialProductId(undefined);
          }}
          onScanCode={(raw) => {
            const code = raw.trim();
            if (!code) return;
            const parsed = parsePriceEncodedEan13(code);
            let match = data.products.find(
              (p) => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase(),
            );
            if (!match && parsed?.isPriceEncoded) {
              match = data.products.find(
                (p) =>
                  p.barcode.includes(parsed.itemCode) ||
                  p.sku.toLowerCase().includes(parsed.itemCode.toLowerCase()),
              );
            }
            setBarcodeModal(null);
            if (match) {
              setEditing({...match});
              notify(
                lang === 'ur' ? `موجودہ چیز ملی: ${match.name}` : `Found product: ${match.name}`,
                'success',
              );
            } else {
              openNewProduct(code);
              notify(
                lang === 'ur'
                  ? `نیا بارکوڈ (${code}) — تفصیل درج کر کے محفوظ کریں`
                  : `New barcode (${code}) — fill details to save`,
                'info',
              );
            }
          }}
          onSaveGenerated={(productId, barcode) => {
            const target = data.products.find((p) => p.id === productId);
            if (!target) return;
            upsertProduct({...target, barcode, updatedAt: new Date().toISOString()});
            notify(
              lang === 'ur'
                ? `${target.name} کا بارکوڈ محفوظ ہو گیا`
                : `Saved barcode for ${target.name}`,
              'success',
            );
          }}
        />
      )}

      {/* Receive Stock Adjustment Modal — verify which supplier items arrived & adjust quantities before adding to stock */}
      {receiveOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-4 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden my-auto">
            <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {isUr ? 'اسٹاک وصولی ایڈجسٹمنٹ' : 'Receive Stock Adjustment'} · {receiveOrder.number}
                </h3>
                <p className="text-xs text-slate-500">
                  {receiveOrder.supplierName} —{' '}
                  {isUr
                    ? 'جو چیز سپلائر نے دی ہے اس پر ٹک کریں اور اصل تعداد درست کریں۔'
                    : 'Check items that actually arrived and adjust received quantities & unit costs.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiveOrder(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <th className="px-2.5 py-2 text-center w-12">{isUr ? 'ملا؟' : 'Got?'}</th>
                    <th className="px-2.5 py-2 text-start font-semibold">{isUr ? 'آئٹم' : 'Item'}</th>
                    <th className="px-2.5 py-2 text-center font-semibold">{isUr ? 'آرڈر' : 'Ordered'}</th>
                    <th className="px-2.5 py-2 text-center font-semibold">{isUr ? 'وصول مقدار' : 'Received Qty'}</th>
                    <th className="px-2.5 py-2 text-end font-semibold">{isUr ? 'ریٹ' : 'Unit Cost'}</th>
                    <th className="px-2.5 py-2 text-end font-semibold">{isUr ? 'کل' : 'Total'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {receiveDraft.map((it, idx) => (
                    <tr key={it.productId} className={it.received ? '' : 'opacity-45 bg-rose-50/40 dark:bg-rose-950/20'}>
                      <td className="px-2.5 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={it.received}
                          onChange={(e) =>
                            setReceiveDraft((prev) =>
                              prev.map((x, i) => (i === idx ? {...x, received: e.target.checked} : x)),
                            )
                          }
                          className="accent-emerald-700 w-4 h-4 cursor-pointer"
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{it.name}</p>
                        <p className="font-mono text-[10px] text-slate-500">{it.sku}</p>
                      </td>
                      <td className="px-2.5 py-2 text-center font-mono text-slate-500">{it.orderQty}</td>
                      <td className="px-2.5 py-2">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            disabled={!it.received}
                            onClick={() =>
                              setReceiveDraft((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? {...x, receivedQty: Math.max(0, x.receivedQty - 1)} : x,
                                ),
                              )
                            }
                            className="h-7 w-7 rounded border border-slate-300 dark:border-slate-700 flex items-center justify-center disabled:opacity-40"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min={0}
                            disabled={!it.received}
                            value={it.received ? it.receivedQty : 0}
                            onChange={(e) =>
                              setReceiveDraft((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? {...x, receivedQty: Math.max(0, Number(e.target.value) || 0)} : x,
                                ),
                              )
                            }
                            className="w-16 text-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 py-1 font-mono font-bold disabled:opacity-40"
                          />
                          <button
                            type="button"
                            disabled={!it.received}
                            onClick={() =>
                              setReceiveDraft((prev) =>
                                prev.map((x, i) => (i === idx ? {...x, receivedQty: x.receivedQty + 1} : x)),
                              )
                            }
                            className="h-7 w-7 rounded border border-slate-300 dark:border-slate-700 flex items-center justify-center disabled:opacity-40"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-end">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          disabled={!it.received}
                          value={it.unitCost}
                          onChange={(e) =>
                            setReceiveDraft((prev) =>
                              prev.map((x, i) =>
                                i === idx ? {...x, unitCost: Math.max(0, Number(e.target.value) || 0)} : x,
                              ),
                            )
                          }
                          className="w-24 text-end rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono disabled:opacity-40"
                        />
                      </td>
                      <td className="px-2.5 py-2 text-end font-mono font-bold whitespace-nowrap">
                        {formatMoney(it.received ? it.receivedQty * it.unitCost : 0, cur)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isUr ? 'موصول شدہ کل:' : 'Adjusted Total:'}{' '}
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  {formatMoney(receiveDraftTotal, cur)}
                </span>{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({receiveDraft.filter((x) => x.received && x.receivedQty > 0).length}/{receiveDraft.length})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setReceiveOrder(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium"
                >
                  {isUr ? 'منسوخ' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    receiveRestockOrder(
                      receiveOrder.id,
                      receiveDraft.map((d) => ({
                        productId: d.productId,
                        received: d.received,
                        receivedQty: d.received ? Math.max(0, d.receivedQty) : 0,
                        unitCost: Math.max(0, d.unitCost),
                      })),
                    );
                    setReceiveOrder(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-bold text-white"
                >
                  <PackageCheck className="w-4 h-4" />
                  {isUr ? 'تصدیق کریں اور اسٹاک میں شامل کریں' : 'Confirm & Add to Stock'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
