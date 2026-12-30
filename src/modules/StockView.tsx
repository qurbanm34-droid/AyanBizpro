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
} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import {BarcodeSvg} from '../components/BarcodeSvg';
import type {Product} from '../types/erp';
import {generateEan13} from '../utils/ean13';
import {exportToExcel, makeId, todayIso} from '../utils/export';
import {formatMoney} from '../utils/mathEval';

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
    businesses,
    upsertProduct,
    adjustProductStock,
    transferStockBetweenBusinesses,
    mergeCategories,
    createRestockOrder,
    receiveRestockOrder,
    softDelete,
    notify,
  } = useERP();
  const cur = activeBusiness.currencySymbol;

  const [subTab, setSubTab] = useState<'all' | 'low' | 'pools' | 'damaged' | 'archived' | 'restock' | 'ledger'>('all');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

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
  const [density, setDensity] = useState<number>(6);
  const [useExactStockQty, setUseExactStockQty] = useState(true);
  const [stickerCopies, setStickerCopies] = useState<Record<string, number>>({});
  const [showPrice, setShowPrice] = useState(true);
  const [showShopName, setShowShopName] = useState(true);
  const [showCutLines, setShowCutLines] = useState(true);

  const [restockSupplier, setRestockSupplier] = useState('');

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.products.filter((p) => {
      if (subTab === 'archived') return p.archived;
      if (p.archived) return false;
      if (subTab === 'low' && p.stockQty > p.minStock) return false;
      if (subTab === 'pools' && !p.parentProductId && !data.products.some((c) => c.parentProductId === p.id)) return false;
      if (subTab === 'damaged' && p.damagedQty <= 0) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (q && !`${p.name} ${p.sku} ${p.barcode} ${p.brand} ${p.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data.products, subTab, categoryFilter, search]);

  const openNewProduct = () => {
    setAiTip('');
    setEditing({
      id: makeId('prd'),
      name: '',
      sku: `SKU-${String(data.products.length + 101)}`,
      barcode: generateEan13(),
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

  // Build flat sticker array for A4 printing
  const stickersToPrint = useMemo(() => {
    const out: {prod: Product; key: string}[] = [];
    for (const p of data.products.filter((x) => !x.archived)) {
      const copies = useExactStockQty
        ? Math.max(0, Math.round(p.stockQty))
        : Math.max(0, stickerCopies[p.id] ?? 0);
      for (let i = 0; i < Math.min(copies, 300); i++) {
        out.push({prod: p, key: `${p.id}-${i}`});
      }
    }
    return out;
  }, [data.products, useExactStockQty, stickerCopies]);

  const gridCfg = DENSITY_GRID[density] || DENSITY_GRID[6];
  const lowItems = data.products.filter((p) => !p.archived && p.stockQty <= p.minStock);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          {[
            ['all', 'All Stock'],
            ['low', `Low (${lowItems.length})`],
            ['pools', 'Shared Pools'],
            ['damaged', 'Damaged'],
            ['archived', 'Archived'],
            ['restock', 'Restock Orders'],
            ['ledger', 'Movement Ledger'],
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
          <button type="button" onClick={() => setShowStickers(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
            <Printer className="w-3.5 h-3.5" /> Stickers
          </button>
          <button type="button" onClick={() => setShowMerge(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
            <GitMerge className="w-3.5 h-3.5" /> Merge Cat.
          </button>
          <button type="button" onClick={handleExportStockExcel} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
          <button type="button" onClick={openNewProduct} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3.5 py-2 text-xs font-medium text-white">
            <Plus className="w-3.5 h-3.5" /> Add Product
          </button>
        </div>
      </div>

      {/* Filters */}
      {subTab !== 'restock' && subTab !== 'ledger' && (
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, SKU, barcode, brand..."
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
          >
            <option value="all">All Categories</option>
            {data.categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      )}

      {/* Main Content */}
      {subTab === 'ledger' ? (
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
              {data.stockMovements.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Immutable stock movement ledger is empty.</td></tr>
              ) : (
                data.stockMovements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2 font-mono text-slate-500">{m.createdAt.slice(0, 16).replace('T', ' ')}</td>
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
      ) : subTab === 'restock' ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="text-sm font-semibold">Restock Order Builder (Low Stock Items: {lowItems.length})</h3>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={restockSupplier}
                onChange={(e) => setRestockSupplier(e.target.value)}
                placeholder="Supplier Name"
                className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={lowItems.length === 0}
                onClick={() => {
                  const items = lowItems.map((p) => ({
                    productId: p.id,
                    name: p.name,
                    sku: p.sku,
                    currentQty: p.stockQty,
                    orderQty: Math.max(10, p.minStock * 2 - p.stockQty),
                    unitCost: p.costPrice,
                  }));
                  const totalEstimated = items.reduce((s, i) => s + i.orderQty * i.unitCost, 0);
                  createRestockOrder({
                    supplierName: restockSupplier.trim() || 'General Supplier',
                    status: 'ordered',
                    items,
                    totalEstimated,
                  });
                  setRestockSupplier('');
                }}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white disabled:opacity-40"
              >
                Create Restock PO
              </button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium">
                <Printer className="w-3.5 h-3.5" /> Print PO
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {data.restockOrders.length === 0 ? (
              <p className="text-center text-sm text-slate-400 py-8">No restock orders created yet.</p>
            ) : (
              data.restockOrders.map((order) => (
                <div key={order.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm">{order.number} · {order.supplierName}</p>
                      <p className="text-xs text-slate-500">{order.createdAt.slice(0, 10)} · {order.items.length} items · Est. {formatMoney(order.totalEstimated, cur)} · {order.status}</p>
                    </div>
                    {order.status !== 'received' && (
                      <button
                        type="button"
                        onClick={() => receiveRestockOrder(order.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white"
                      >
                        <PackageCheck className="w-3.5 h-3.5" /> Receive into Stock
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                <th className="px-4 py-3 text-start font-medium">Product</th>
                <th className="px-4 py-3 text-start font-medium">Category / List</th>
                <th className="px-4 py-3 text-end font-medium">Cost</th>
                <th className="px-4 py-3 text-end font-medium">Sale</th>
                <th className="px-4 py-3 text-end font-medium">Stock</th>
                <th className="px-4 py-3 text-end font-medium">Actions</th>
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
                    <td className="px-4 py-2.5 text-end whitespace-nowrap space-x-2 text-xs">
                      <button type="button" onClick={() => {setEditing(p); setAiTip('');}} className="text-teal-700 dark:text-teal-400 hover:underline">Edit</button>
                      <button type="button" onClick={() => {setAdjustTarget(p); setAdjustQty(1); setAdjustNote('');}} className="text-sky-700 dark:text-sky-400 hover:underline">Adjust</button>
                      {businesses.length > 1 && (
                        <button type="button" onClick={() => {setTransferTarget(p); setTransferBizId(businesses.find((b) => b.id !== activeBusiness.id)?.id || '');}} className="text-indigo-700 dark:text-indigo-400 hover:underline">
                          <ArrowLeftRight className="w-3 h-3 inline" /> Transfer
                        </button>
                      )}
                      <button type="button" onClick={() => upsertProduct({...p, archived: !p.archived}, p.archived ? 'UNARCHIVE_PRODUCT' : 'ARCHIVE_PRODUCT')} className="text-slate-500 hover:underline">
                        {p.archived ? 'Unarchive' : 'Archive'}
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
        <div className="fixed inset-0 z-50 bg-slate-950/70 p-3 md:p-6 overflow-y-auto">
          <div className="print-sheet mx-auto max-w-5xl rounded-2xl bg-white text-slate-900 p-5 shadow-2xl space-y-4">
            <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold">A4 Barcode Sticker Printing & PDF Share</h3>
                <p className="text-xs text-slate-500">Grid {gridCfg.cols}×{gridCfg.rows} = {gridCfg.perPage} stickers/page · Total ready: {stickersToPrint.length}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white">
                  <Printer className="w-4 h-4" /> Print / Save PDF
                </button>
                <button type="button" onClick={() => setShowStickers(false)} className="p-2 rounded-lg hover:bg-slate-100">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="no-print flex flex-wrap items-center gap-4 text-xs">
              <div className="flex items-center gap-1">
                <span className="font-medium text-slate-600 me-1">Density:</span>
                {[4, 5, 6, 7, 8, 9].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDensity(d)}
                    className={`px-2.5 py-1 rounded font-mono font-semibold ${density === d ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}
                  >
                    {d}×
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={useExactStockQty} onChange={(e) => setUseExactStockQty(e.target.checked)} /> Exact copies = stock qty</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={showShopName} onChange={(e) => setShowShopName(e.target.checked)} /> Shop Name</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} /> Price</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={showCutLines} onChange={(e) => setShowCutLines(e.target.checked)} /> Cut Lines</label>
            </div>

            {!useExactStockQty && (
              <div className="no-print grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-40 overflow-y-auto border border-slate-200 rounded-lg p-2">
                {data.products.filter((p) => !p.archived).map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate">{p.name}</span>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={stickerCopies[p.id] ?? 0}
                      onChange={(e) => setStickerCopies((s) => ({...s, [p.id]: Number(e.target.value) || 0}))}
                      className="w-14 rounded border border-slate-300 px-1.5 py-0.5 text-center font-mono"
                    />
                  </div>
                ))}
              </div>
            )}

            <div
              className="grid gap-1"
              style={{gridTemplateColumns: `repeat(${gridCfg.cols}, minmax(0, 1fr))`}}
            >
              {stickersToPrint.length === 0 ? (
                <p className="col-span-full py-10 text-center text-sm text-slate-400">
                  No stickers queued. Add products with stock quantity &gt; 0 or switch off "Exact copies = stock qty" to choose custom counts.
                </p>
              ) : (
                stickersToPrint.map(({prod, key}) => (
                  <div
                    key={key}
                    className={`sticker-cell flex flex-col items-center justify-center p-1 text-center bg-white ${
                      showCutLines ? 'border border-dashed border-slate-400' : ''
                    }`}
                  >
                    {showShopName && <p className="text-[7px] font-bold truncate max-w-full leading-tight">{activeBusiness.name}</p>}
                    <p className="text-[7px] font-medium truncate max-w-full leading-tight">{prod.name}</p>
                    <BarcodeSvg value={prod.barcode || prod.sku} height={density >= 8 ? 16 : 24} width={density >= 8 ? 0.9 : 1.1} fontSize={density >= 8 ? 6 : 8} />
                    {showPrice && <p className="text-[8px] font-mono font-bold leading-tight">{formatMoney(prod.salePrice, cur)}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
