import React, {useMemo, useRef, useState} from 'react';
import {
  Barcode,
  ScanBarcode,
  Plus,
  Minus,
  Trash2,
  Printer,
  RotateCcw,
  CheckCircle2,
  X,
  Download,
  Share2,
} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {APP_BRAND} from '../config/branding';
import {MathInput} from '../components/MathInput';
import {BarcodeSvg} from '../components/BarcodeSvg';
import {BarcodeModal} from '../components/BarcodeModal';
import {PrintBrandHeader, PrintBrandFooter} from '../components/PrintBrandHeader';
import type {Invoice, InvoiceItem} from '../types/erp';
import {parsePriceEncodedEan13} from '../utils/ean13';
import {formatMoney} from '../utils/mathEval';
import {downloadElementAsPdf, exportToExcel, todayIso, triggerPrint} from '../utils/export';

export const POSView: React.FC = () => {
  const {data, activeBusiness, activeStaff, recordInvoice, upsertParty, softDelete, notify, settings, permissions} = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;

  const [tab, setTab] = useState<'bill' | 'history'>('bill');
  const [kind, setKind] = useState<'sale' | 'return'>('sale');
  const [scanInput, setScanInput] = useState('');
  const [cart, setCart] = useState<InvoiceItem[]>([]);
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [walkInName, setWalkInName] = useState('Walk-in Customer');
  const [billDiscount, setBillDiscount] = useState(0);
  const [taxEnabled, setTaxEnabled] = useState(activeBusiness.taxEnabled);
  const [taxRate, setTaxRate] = useState(activeBusiness.taxRate);
  const [paidCash, setPaidCash] = useState(0);
  const [paidBank, setPaidBank] = useState(0);
  const [note, setNote] = useState('');
  const [receiptInvoice, setReceiptInvoice] = useState<Invoice | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const receiptRef = useRef<HTMLDivElement | null>(null);
  const [quickCustName, setQuickCustName] = useState('');
  const [showScanner, setShowScanner] = useState(false);

  const activeProducts = useMemo(() => data.products.filter((p) => !p.archived), [data.products]);
  const customers = useMemo(() => data.parties.filter((p) => p.kind === 'customer'), [data.parties]);

  const filteredProducts = useMemo(() => {
    const q = scanInput.trim().toLowerCase();
    if (!q) return activeProducts.slice(0, 24);
    return activeProducts
      .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode.includes(q))
      .slice(0, 24);
  }, [activeProducts, scanInput]);

  const addToCart = (productId: string, overridePrice?: number) => {
    const prod = activeProducts.find((p) => p.id === productId);
    if (!prod) return;
    const unitPrice = overridePrice && overridePrice > 0 ? overridePrice : prod.salePrice;
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === prod.id && i.unitPrice === unitPrice);
      if (idx >= 0) {
        const copy = [...prev];
        const qty = copy[idx].qty + 1;
        copy[idx] = {...copy[idx], qty, lineTotal: Math.max(0, qty * unitPrice - copy[idx].discount)};
        return copy;
      }
      return [
        ...prev,
        {
          productId: prod.id,
          name: prod.name,
          sku: prod.sku,
          barcode: prod.barcode,
          qty: 1,
          unitPrice,
          unitCost: prod.costPrice,
          discount: 0,
          lineTotal: unitPrice,
        },
      ];
    });
  };

  const processBarcode = (input: string) => {
    const raw = input.trim();
    if (!raw) return false;

    // 1. Price-encoded EAN-13 support (e.g. 20XXXXXPPPPPC)
    const parsed = parsePriceEncodedEan13(raw);
    if (parsed?.isPriceEncoded) {
      const match = activeProducts.find(
        (p) => p.barcode.includes(parsed.itemCode) || p.sku.toLowerCase().includes(parsed.itemCode.toLowerCase()),
      );
      if (match) {
        addToCart(match.id, parsed.price);
        notify(
          lang === 'ur'
            ? `شامل ہو گیا: ${match.name} @ ${formatMoney(parsed.price, cur)}`
            : `Scanned price-encoded: ${match.name} @ ${formatMoney(parsed.price, cur)}`,
          'success',
        );
        setScanInput('');
        return true;
      }
    }

    // 2. Exact barcode / SKU match
    const exact = activeProducts.find((p) => p.barcode === raw || p.sku.toLowerCase() === raw.toLowerCase());
    if (exact) {
      addToCart(exact.id);
      notify(
        lang === 'ur' ? `شامل ہو گیا: ${exact.name}` : `Added: ${exact.name}`,
        'success',
      );
      setScanInput('');
      return true;
    }

    // 3. Single fuzzy match
    const q = raw.toLowerCase();
    const matches = activeProducts.filter(
      (p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode.includes(raw),
    );
    if (matches.length === 1) {
      addToCart(matches[0].id);
      notify(
        lang === 'ur' ? `شامل ہو گیا: ${matches[0].name}` : `Added: ${matches[0].name}`,
        'success',
      );
      setScanInput('');
      return true;
    }

    notify(
      lang === 'ur' ? `اس بارکوڈ (${raw}) کی کوئی چیز نہیں ملی` : `No product found for barcode: ${raw}`,
      'error',
    );
    return false;
  };

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    processBarcode(scanInput);
  };

  const updateCartItem = (index: number, patch: Partial<InvoiceItem>) => {
    setCart((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const next = {...item, ...patch};
        next.lineTotal = Math.max(0, next.qty * next.unitPrice - next.discount);
        return next;
      }),
    );
  };

  const subtotal = useMemo(() => cart.reduce((s, i) => s + i.lineTotal, 0), [cart]);
  const taxable = Math.max(0, subtotal - billDiscount);
  const taxAmount = taxEnabled ? Math.round((taxable * taxRate) / 100 * 100) / 100 : 0;
  const total = Math.max(0, Math.round((taxable + taxAmount) * 100) / 100);
  const udharAmount = Math.max(0, Math.round((total - paidCash - paidBank) * 100) / 100);
  const profit = useMemo(
    () => cart.reduce((s, i) => s + (i.lineTotal - i.unitCost * i.qty), 0) - billDiscount,
    [cart, billDiscount],
  );

  const handleCheckout = () => {
    if (cart.length === 0) {
      notify('Add at least one item to cart', 'error');
      return;
    }
    const party = customers.find((c) => c.id === selectedPartyId);
    if (udharAmount > 0 && !party) {
      notify('Select a customer for Udhar / Credit split', 'error');
      return;
    }
    const inv = recordInvoice({
      kind,
      date: todayIso(),
      partyId: party?.id,
      partyName: party?.name || walkInName || 'Walk-in Customer',
      items: cart,
      subtotal,
      discount: billDiscount,
      taxEnabled,
      taxRate,
      taxAmount,
      total,
      paidCash,
      paidBank,
      udharAmount,
      profit,
      note,
    });
    setReceiptInvoice(inv);
    setCart([]);
    setBillDiscount(0);
    setPaidCash(0);
    setPaidBank(0);
    setNote('');
  };

  return (
    <div className="space-y-4">
      <div className="no-print sticky top-14 z-10 -mx-4 md:-mx-6 px-4 md:px-6 py-2 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          <button
            type="button"
            onClick={() => setTab('bill')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${tab === 'bill' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}
          >
            {lang === 'ur' ? 'نیا بل' : 'POS Billing'}
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${tab === 'history' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}
          >
            {lang === 'ur' ? 'پرانے بل' : 'Invoices'} ({data.invoices.length})
          </button>
        </div>

        {tab === 'bill' && (
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => setKind('sale')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${kind === 'sale' ? 'bg-teal-700 text-white' : 'text-slate-600 dark:text-slate-300'}`}
            >
              Sale Bill
            </button>
            <button
              type="button"
              onClick={() => setKind('return')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md ${kind === 'return' ? 'bg-amber-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
            >
              <RotateCcw className="w-3 h-3" />
              Sale Return
            </button>
          </div>
        )}
      </div>

      {tab === 'bill' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Product Catalog & Barcode Scanner */}
          <div className="lg:col-span-7 space-y-3">
            <form onSubmit={handleScanSubmit} className="flex gap-2">
              <div className="relative flex-1">
                <Barcode className="pointer-events-none absolute inset-y-0 start-3 my-auto w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  placeholder={
                    lang === 'ur'
                      ? 'بارکوڈ اسکین کریں یا نام / کوڈ لکھیں...'
                      : 'Scan EAN-13 (incl. price-encoded 20XXXXXPPPPPC) or search SKU / name...'
                  }
                  className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 ps-10 pe-3 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowScanner(true)}
                className="erp-btn inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium px-3.5 whitespace-nowrap"
              >
                <ScanBarcode className="w-4 h-4" />
                {lang === 'ur' ? 'اسکین' : 'Scan'}
              </button>
              <button
                type="submit"
                className="erp-btn rounded-xl bg-slate-900 dark:bg-teal-700 text-white text-sm font-medium px-4 whitespace-nowrap"
              >
                {lang === 'ur' ? 'شامل کریں' : 'Add'}
              </button>
            </form>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {filteredProducts.length === 0 ? (
                <div className="col-span-full rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                  No matching stock items. Add products in the Stock module first.
                </div>
              ) : (
                filteredProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addToCart(p.id)}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-start hover:border-teal-600 transition-colors"
                  >
                    <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">{p.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">{p.sku} · Qty: {p.stockQty}</p>
                    <p className="mt-2 text-sm font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                      {formatMoney(p.salePrice, cur)}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Right: Cart & Split Payment */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                {kind === 'return' ? 'Return Cart' : 'Current Bill'} ({cart.length})
              </h3>
              {cart.length > 0 && (
                <button type="button" onClick={() => setCart([])} className="text-xs text-rose-600 hover:underline">
                  Clear
                </button>
              )}
            </div>

            {/* Customer picker + quick add */}
            <div className="space-y-2">
              <select
                value={selectedPartyId}
                onChange={(e) => setSelectedPartyId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Walk-in Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.balance > 0 ? `(Udhar: ${formatMoney(c.balance, cur)})` : ''}
                  </option>
                ))}
              </select>
              {!selectedPartyId && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={walkInName}
                    onChange={(e) => setWalkInName(e.target.value)}
                    placeholder="Customer name"
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={quickCustName}
                    onChange={(e) => setQuickCustName(e.target.value)}
                    placeholder="Quick save Khata"
                    className="w-32 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                  />
                  {quickCustName.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        const created = upsertParty({kind: 'customer', name: quickCustName.trim(), phone: '', address: '', balance: 0, creditLimit: 0, note: ''});
                        setSelectedPartyId(created.id);
                        setQuickCustName('');
                      }}
                      className="rounded-lg bg-teal-700 px-2.5 text-xs text-white"
                    >
                      Save
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Cart items */}
            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border-y border-slate-100 dark:border-slate-800">
              {cart.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">Tap a product or scan a barcode to add items.</p>
              ) : (
                cart.map((item, idx) => (
                  <div key={`${item.productId}-${idx}`} className="py-2.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{item.name}</p>
                        <p className="text-xs font-mono text-slate-500">{item.sku}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => updateCartItem(idx, {qty: Math.max(1, item.qty - 1)})} className="h-8 w-8 flex items-center justify-center rounded border border-slate-300 dark:border-slate-700">
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-8 text-center font-mono text-sm font-semibold">{item.qty}</span>
                      <button type="button" onClick={() => updateCartItem(idx, {qty: item.qty + 1})} className="h-8 w-8 flex items-center justify-center rounded border border-slate-300 dark:border-slate-700">
                        <Plus className="w-3 h-3" />
                      </button>
                      <div className="flex-1">
                        <MathInput value={item.unitPrice} onChange={(v) => updateCartItem(idx, {unitPrice: v})} prefix={cur} inputClassName="py-1 text-xs" />
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums">{formatMoney(item.lineTotal, cur)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Discount & Tax */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <MathInput label="Bill Discount" value={billDiscount} onChange={setBillDiscount} prefix={cur} />
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Tax (%)</label>
                  <input type="checkbox" checked={taxEnabled} onChange={(e) => setTaxEnabled(e.target.checked)} className="accent-teal-700" />
                </div>
                <MathInput value={taxRate} onChange={setTaxRate} disabled={!taxEnabled} placeholder="17" />
              </div>
            </div>

            {/* Totals */}
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950 p-3 space-y-1 text-sm">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatMoney(subtotal, cur)}</span>
              </div>
              {billDiscount > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">-{formatMoney(billDiscount, cur)}</span>
                </div>
              )}
              {taxEnabled && (
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Tax ({taxRate}%)</span>
                  <span className="font-mono tabular-nums">{formatMoney(taxAmount, cur)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-base font-bold text-slate-900 dark:text-slate-100">
                <span>Total</span>
                <span className="font-mono tabular-nums">{formatMoney(total, cur)}</span>
              </div>
            </div>

            {/* Cash / Bank / Udhar Split */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Payment Split</span>
                <button
                  type="button"
                  onClick={() => {
                    setPaidCash(total);
                    setPaidBank(0);
                  }}
                  className="text-xs text-teal-700 dark:text-teal-400 font-medium hover:underline"
                >
                  Full Cash
                </button>
              </div>
              <MathInput label="Cash Paid" value={paidCash} onChange={setPaidCash} prefix={cur} />
              <MathInput label="Bank / Online Paid" value={paidBank} onChange={setPaidBank} prefix={cur} />
              <div className="flex justify-between items-center text-sm px-1">
                <span className="text-slate-600 dark:text-slate-400">Remaining Udhar (Khata)</span>
                <span className={`font-mono font-bold tabular-nums ${udharAmount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                  {formatMoney(udharAmount, cur)}
                </span>
              </div>
            </div>

            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Bill note (saved untruncated in Khata)..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />

            <button
              type="button"
              onClick={handleCheckout}
              className="erp-btn w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{kind === 'return' ? 'Complete Return' : 'Save & Print Receipt'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {permissions.canExportData && (
            <div className="no-print flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  exportToExcel(`${activeBusiness.name}_Sales_${todayIso()}.xlsx`, [
                    {
                      name: 'Invoices',
                      rows: data.invoices.map((inv) => ({
                        Number: inv.number,
                        Type: inv.kind,
                        Date: inv.date,
                        Customer: inv.partyName,
                        Total: inv.total,
                        PaidCash: inv.paidCash,
                        PaidBank: inv.paidBank,
                        Udhar: inv.udharAmount,
                        User: inv.actor,
                        Device: inv.deviceName,
                        Note: inv.note || '',
                      })),
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" /> {lang === 'ur' ? 'ایکسل' : 'Excel'}
              </button>
              <button
                type="button"
                onClick={() => triggerPrint(`${activeBusiness.name}_Sales_${todayIso()}`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
              >
                <Printer className="w-3.5 h-3.5" /> {lang === 'ur' ? 'پرنٹ / پی ڈی ایف' : 'Print / PDF'}
              </button>
            </div>
          )}
          <div className="print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <div className="px-4 pt-3">
              <PrintBrandHeader
                business={activeBusiness}
                title={lang === 'ur' ? 'فروخت اور رسیدوں کی رپورٹ' : 'Sales & Invoices Report'}
                subtitle={`${data.invoices.length} ${lang === 'ur' ? 'رسیدیں' : 'invoices'}`}
                lang={lang}
              />
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                  <th className="px-4 py-3 text-start font-medium">Number</th>
                  <th className="px-4 py-3 text-start font-medium">Date</th>
                  <th className="px-4 py-3 text-start font-medium">Customer</th>
                  <th className="px-4 py-3 text-end font-medium">Total</th>
                  <th className="px-4 py-3 text-end font-medium">Cash / Bank</th>
                  <th className="px-4 py-3 text-end font-medium">Udhar</th>
                  <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'صارف / آلہ' : 'User / Device'}</th>
                  <th className="no-print px-4 py-3 text-end font-medium">{lang === 'ur' ? 'عمل' : 'Actions'}</th>
                </tr>
              </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.invoices.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">{lang === 'ur' ? 'ابھی کوئی رسید موجود نہیں۔' : 'No invoices yet.'}</td></tr>
              ) : (
                data.invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono text-xs font-medium">{inv.number} · {inv.kind}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{inv.date}</td>
                    <td className="px-4 py-2.5">{inv.partyName}</td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums font-medium">{formatMoney(inv.total, cur)}</td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums text-xs">{formatMoney(inv.paidCash + inv.paidBank, cur)}</td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums text-amber-600 dark:text-amber-400">{inv.udharAmount > 0 ? formatMoney(inv.udharAmount, cur) : '—'}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                      <span className="font-medium text-slate-700 dark:text-slate-300">{inv.actor || '—'}</span>
                      {inv.deviceName ? ` · ${inv.deviceName}` : ''}
                    </td>
                    <td className="no-print px-4 py-2.5 text-end space-x-2 whitespace-nowrap">
                      <button type="button" onClick={() => setReceiptInvoice(inv)} className="text-xs text-teal-700 dark:text-teal-400 hover:underline">{lang === 'ur' ? 'رسید' : 'Receipt'}</button>
                      <button type="button" onClick={() => softDelete('invoice', inv.id)} className="text-xs text-rose-600 hover:underline">{lang === 'ur' ? 'حذف' : 'Trash'}</button>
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
        </div>
      )}

      {/* Printable Receipt Modal — Official Shop Bill Pad with Download, Share & Print */}
      {receiptInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-md rounded-2xl bg-slate-100 text-slate-900 p-4 shadow-2xl space-y-3 my-auto">
            <div className="no-print flex flex-wrap justify-between items-center gap-2 border-b border-slate-200 pb-2.5">
              <span className="text-xs font-bold text-slate-800">
                {lang === 'ur' ? 'آفیشل بل رسید' : 'Official Bill Receipt'}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={downloadingPdf || sharingPdf}
                  onClick={async () => {
                    if (!receiptRef.current) return;
                    setDownloadingPdf(true);
                    try {
                      await downloadElementAsPdf(
                        receiptRef.current,
                        `${activeBusiness.name}_Receipt_${receiptInvoice.number}`,
                        {mode: 'thermal80'},
                      );
                      notify(
                        lang === 'ur'
                          ? 'رسید PDF ڈاؤنلوڈ ہو گئی — اب آپ پرنٹ کر سکتے ہیں'
                          : 'Receipt PDF downloaded — ready to print',
                        'success',
                      );
                    } catch (err) {
                      notify(
                        err instanceof Error ? err.message : (lang === 'ur' ? 'PDF بنانے میں مسئلہ آیا' : 'Failed to generate PDF'),
                        'error',
                      );
                    } finally {
                      setDownloadingPdf(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-2.5 py-1.5 text-xs font-semibold text-white"
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloadingPdf
                    ? (lang === 'ur' ? 'بن رہی ہے...' : 'Saving...')
                    : (lang === 'ur' ? 'PDF' : 'PDF')}
                </button>
                <button
                  type="button"
                  disabled={downloadingPdf || sharingPdf}
                  onClick={async () => {
                    if (!receiptRef.current) return;
                    setSharingPdf(true);
                    try {
                      await downloadElementAsPdf(
                        receiptRef.current,
                        `${activeBusiness.name}_Receipt_${receiptInvoice.number}`,
                        {
                          mode: 'thermal80',
                          share: true,
                          shareTitle: `${activeBusiness.name} - ${receiptInvoice.number}`,
                        },
                      );
                    } catch (err) {
                      notify(
                        err instanceof Error ? err.message : (lang === 'ur' ? 'شیئر کرنے میں مسئلہ آیا' : 'Failed to share PDF'),
                        'error',
                      );
                    } finally {
                      setSharingPdf(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 px-2.5 py-1.5 text-xs font-semibold text-white"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  {sharingPdf
                    ? (lang === 'ur' ? 'شیئر...' : 'Sharing...')
                    : (lang === 'ur' ? 'شیئر' : 'Share')}
                </button>
                <button
                  type="button"
                  onClick={() => triggerPrint(`${activeBusiness.name}_Receipt_${receiptInvoice.number}`)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  <Printer className="w-3.5 h-3.5" /> {lang === 'ur' ? 'پرنٹ' : 'Print'}
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptInvoice(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600"
                  aria-label="Close receipt"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Official Shop Bill Pad Preview */}
            <div
              ref={receiptRef}
              dir={lang === 'ur' ? 'rtl' : 'ltr'}
              className="print-sheet mx-auto w-full bg-white text-slate-900 shadow-md"
              style={{
                backgroundColor: '#ffffff',
                color: '#0f172a',
                border: '2px solid #0f172a',
                borderRadius: '4px',
                overflow: 'hidden',
              }}
            >
              {/* Dark Top Banner */}
              <div
                style={{
                  backgroundColor: '#0f172a',
                  color: '#ffffff',
                  padding: '6px 12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '10px',
                  fontWeight: 700,
                  letterSpacing: '0.4px',
                }}
              >
                <span>
                  {receiptInvoice.kind === 'return'
                    ? (lang === 'ur' ? 'سیل ریٹرن سلپ' : 'SALE RETURN BILL')
                    : (lang === 'ur' ? 'آفیشل کیش میمو / بل' : 'OFFICIAL CASH MEMO / BILL')}
                </span>
                <span style={{fontFamily: 'monospace'}}>{receiptInvoice.number}</span>
              </div>

              {/* Letterhead Body */}
              <div style={{padding: '12px 12px 10px'}}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    paddingBottom: '10px',
                    borderBottom: '3px double #0f766e',
                  }}
                >
                  {activeBusiness.logoDataUrl ? (
                    <img
                      src={activeBusiness.logoDataUrl}
                      alt={activeBusiness.name}
                      style={{
                        width: '58px',
                        height: '58px',
                        borderRadius: '6px',
                        objectFit: 'contain',
                        border: '1.5px solid #0f766e',
                        backgroundColor: '#ffffff',
                        padding: '2px',
                        flexShrink: 0,
                        imageRendering: 'auto',
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '44px',
                        height: '44px',
                        borderRadius: '6px',
                        backgroundColor: '#0f766e',
                        color: '#ffffff',
                        fontWeight: 800,
                        fontSize: '20px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {activeBusiness.name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div style={{minWidth: 0, flex: 1}}>
                    <h3 style={{fontSize: '17px', fontWeight: 800, lineHeight: 1.15, margin: 0, color: '#0f172a'}}>
                      {activeBusiness.name}
                    </h3>
                    {activeBusiness.ownerName && (
                      <p style={{fontSize: '10px', margin: '2px 0 0', color: '#334155', fontWeight: 600}}>
                        {lang === 'ur' ? 'مالک:' : 'Prop:'} {activeBusiness.ownerName}
                      </p>
                    )}
                    {(activeBusiness.address || activeBusiness.phone) && (
                      <p style={{fontSize: '10px', margin: '1px 0 0', color: '#475569'}}>
                        {[activeBusiness.address, activeBusiness.phone].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                </div>

                {/* Party & Date Meta Box */}
                <div
                  style={{
                    marginTop: '8px',
                    padding: '6px 8px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#f8fafc',
                    borderRadius: '4px',
                    fontSize: '11px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '8px',
                  }}
                >
                  <div>
                    <div style={{fontSize: '9px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase'}}>
                      {lang === 'ur' ? 'گاہک کا نام' : 'Billed To'}
                    </div>
                    <div style={{fontWeight: 800, color: '#0f172a'}}>{receiptInvoice.partyName}</div>
                    <div style={{fontSize: '9.5px', color: '#475569'}}>
                      {lang === 'ur' ? 'وصول کنندہ:' : 'By:'} {receiptInvoice.actor || '—'}
                      {receiptInvoice.deviceName ? ` · ${receiptInvoice.deviceName}` : ''}
                    </div>
                  </div>
                  <div style={{textAlign: lang === 'ur' ? 'left' : 'right', fontFamily: 'monospace'}}>
                    <div style={{fontSize: '9px', color: '#64748b', fontWeight: 700}}>
                      {lang === 'ur' ? 'تاریخ' : 'DATE'}
                    </div>
                    <div style={{fontWeight: 700, color: '#0f172a'}}>{receiptInvoice.date}</div>
                  </div>
                </div>

                {/* Sharp Bordered Items Grid */}
                <table style={{width: '100%', borderCollapse: 'collapse', marginTop: '10px', fontSize: '11px', color: '#0f172a'}}>
                  <thead>
                    <tr style={{backgroundColor: '#0f172a', color: '#ffffff'}}>
                      <th style={{padding: '5px 6px', border: '1px solid #0f172a', textAlign: lang === 'ur' ? 'right' : 'left'}}>
                        {lang === 'ur' ? 'آئٹم / تفصیل' : 'Item'}
                      </th>
                      <th style={{padding: '5px 4px', border: '1px solid #0f172a', textAlign: 'center', width: '42px'}}>
                        {lang === 'ur' ? 'تعداد' : 'Qty'}
                      </th>
                      <th style={{padding: '5px 6px', border: '1px solid #0f172a', textAlign: lang === 'ur' ? 'left' : 'right', width: '78px'}}>
                        {lang === 'ur' ? 'رقم' : 'Amount'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {receiptInvoice.items.map((it, idx) => (
                      <tr key={idx} style={{backgroundColor: idx % 2 === 0 ? '#ffffff' : '#f8fafc'}}>
                        <td style={{padding: '5px 6px', border: '1px solid #cbd5e1', fontWeight: 600}}>
                          {it.name}
                          <div style={{fontSize: '9px', color: '#64748b', fontWeight: 400, fontFamily: 'monospace'}}>
                            @ {formatMoney(it.unitPrice, cur)}
                          </div>
                        </td>
                        <td style={{padding: '5px 4px', border: '1px solid #cbd5e1', textAlign: 'center', fontFamily: 'monospace', fontWeight: 700}}>
                          {it.qty}
                        </td>
                        <td style={{padding: '5px 6px', border: '1px solid #cbd5e1', textAlign: lang === 'ur' ? 'left' : 'right', fontFamily: 'monospace', fontWeight: 700}}>
                          {formatMoney(it.lineTotal, cur)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Totals / Payment Summary Box */}
                <div
                  style={{
                    marginTop: '8px',
                    border: '1.5px solid #0f172a',
                    borderRadius: '4px',
                    overflow: 'hidden',
                    fontSize: '11px',
                  }}
                >
                  {receiptInvoice.discount > 0 && (
                    <div style={{display: 'flex', justifyContent: 'space-between', padding: '4px 8px', borderBottom: '1px solid #e2e8f0'}}>
                      <span>{lang === 'ur' ? 'رعایت' : 'Discount'}</span>
                      <span style={{fontFamily: 'monospace'}}>-{formatMoney(receiptInvoice.discount, cur)}</span>
                    </div>
                  )}
                  {receiptInvoice.taxEnabled && receiptInvoice.taxAmount > 0 && (
                    <div style={{display: 'flex', justifyContent: 'space-between', padding: '4px 8px', borderBottom: '1px solid #e2e8f0'}}>
                      <span>{lang === 'ur' ? `ٹیکس (${receiptInvoice.taxRate}%)` : `Tax (${receiptInvoice.taxRate}%)`}</span>
                      <span style={{fontFamily: 'monospace'}}>{formatMoney(receiptInvoice.taxAmount, cur)}</span>
                    </div>
                  )}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '6px 8px',
                      backgroundColor: '#0f766e',
                      color: '#ffffff',
                      fontWeight: 800,
                      fontSize: '13px',
                    }}
                  >
                    <span>{lang === 'ur' ? 'کل قابل ادائیگی' : 'TOTAL AMOUNT'}</span>
                    <span style={{fontFamily: 'monospace'}}>{formatMoney(receiptInvoice.total, cur)}</span>
                  </div>
                  <div style={{display: 'flex', justifyContent: 'space-between', padding: '4px 8px', borderBottom: '1px solid #e2e8f0', backgroundColor: '#ffffff'}}>
                    <span>{lang === 'ur' ? 'نقد ادائیگی' : 'Cash Paid'}</span>
                    <span style={{fontFamily: 'monospace', fontWeight: 700, color: '#047857'}}>{formatMoney(receiptInvoice.paidCash, cur)}</span>
                  </div>
                  <div style={{display: 'flex', justifyContent: 'space-between', padding: '4px 8px', borderBottom: '1px solid #e2e8f0', backgroundColor: '#ffffff'}}>
                    <span>{lang === 'ur' ? 'بینک ادائیگی' : 'Bank Paid'}</span>
                    <span style={{fontFamily: 'monospace', fontWeight: 700, color: '#047857'}}>{formatMoney(receiptInvoice.paidBank, cur)}</span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '5px 8px',
                      backgroundColor: receiptInvoice.udharAmount > 0 ? '#fff1f2' : '#f8fafc',
                      color: receiptInvoice.udharAmount > 0 ? '#be123c' : '#334155',
                      fontWeight: 800,
                    }}
                  >
                    <span>{lang === 'ur' ? 'بقایا ادھار' : 'Udhar Balance'}</span>
                    <span style={{fontFamily: 'monospace'}}>{formatMoney(receiptInvoice.udharAmount, cur)}</span>
                  </div>
                </div>

                {receiptInvoice.note && (
                  <p style={{marginTop: '8px', padding: '5px 8px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', fontSize: '10px', color: '#334155'}}>
                    <strong>{lang === 'ur' ? 'نوٹ:' : 'Note:'}</strong> {receiptInvoice.note}
                  </p>
                )}

                {/* Signatures */}
                {(() => {
                  const sigStaff = data.staff.find((s) => s.name === receiptInvoice.actor) || activeStaff;
                  const hasSig = sigStaff?.signatureDataUrl?.startsWith('data:image/');
                  return (
                    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '16px', marginTop: '14px', fontSize: '9.5px', color: '#475569'}}>
                      <div style={{flex: 1, textAlign: 'center'}}>
                        <div style={{height: '24px'}} />
                        <div style={{borderTop: '1px solid #334155', paddingTop: '3px'}}>
                          {lang === 'ur' ? 'دستخط گاہک' : 'Customer Sign'}
                        </div>
                      </div>
                      <div style={{flex: 1, textAlign: 'center'}}>
                        <div style={{minHeight: '32px', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: '2px'}}>
                          {hasSig && (
                            <img
                              src={sigStaff.signatureDataUrl}
                              alt={sigStaff.name}
                              style={{maxHeight: '54px', maxWidth: '175px', objectFit: 'contain', display: 'block', imageRendering: 'auto'}}
                            />
                          )}
                        </div>
                        <div style={{borderTop: '1px solid #0f172a', paddingTop: '3px', fontWeight: 700, color: '#0f172a'}}>
                          {lang === 'ur' ? 'دستخط و مہر دکان' : 'Authorized Sign'}
                        </div>
                        {sigStaff?.name && (
                          <div style={{fontSize: '8.5px', color: '#475569', marginTop: '1px'}}>{sigStaff.name}</div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Barcode */}
                <div style={{display: 'flex', justifyContent: 'center', marginTop: '10px'}}>
                  <BarcodeSvg value={receiptInvoice.number} height={26} fontSize={9} />
                </div>

                {activeBusiness.invoiceFooter && (
                  <p style={{textAlign: 'center', fontSize: '10px', marginTop: '6px', color: '#334155', fontWeight: 600}}>
                    {activeBusiness.invoiceFooter}
                  </p>
                )}
              </div>

              {/* Permanent IPKbizpro Footer Bar */}
              <div
                style={{
                  backgroundColor: '#f1f5f9',
                  borderTop: '1.5px solid #0f172a',
                  padding: '5px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '9px',
                  color: '#475569',
                }}
              >
                <div style={{display: 'flex', alignItems: 'center', gap: '5px'}}>
                  <img
                    src={APP_BRAND.logoUrl}
                    alt={APP_BRAND.name}
                    style={{width: '15px', height: '15px', borderRadius: '3px', objectFit: 'contain'}}
                  />
                  <span>
                    {lang === 'ur' ? 'تیار کردہ:' : 'Powered by'}{' '}
                    <strong style={{color: '#0f172a'}}>{APP_BRAND.name}</strong>
                  </span>
                </div>
                <span style={{fontFamily: 'monospace'}}>{receiptInvoice.date}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {showScanner && (
        <BarcodeModal
          initialTab="scan"
          products={activeProducts}
          currencySymbol={cur}
          shopName={activeBusiness.name}
          lang={lang}
          onClose={() => setShowScanner(false)}
          onScanCode={(code) => {
            processBarcode(code);
            setShowScanner(false);
          }}
        />
      )}
    </div>
  );
};
