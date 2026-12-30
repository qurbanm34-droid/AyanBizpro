import React, {useMemo, useState} from 'react';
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
import {exportToExcel, todayIso, triggerPrint} from '../utils/export';

export const POSView: React.FC = () => {
  const {data, activeBusiness, recordInvoice, upsertParty, softDelete, notify, settings, permissions} = useERP();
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
      <div className="flex flex-wrap items-center justify-between gap-2">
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

      {/* Printable Receipt Modal */}
      {receiptInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="print-sheet w-full max-w-sm rounded-2xl bg-white text-slate-900 p-6 shadow-xl space-y-4">
            <div className="no-print flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-500">Printable Receipt</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => triggerPrint(`${activeBusiness.name}_Receipt_${receiptInvoice.number}`)} className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white">
                  <Printer className="w-3.5 h-3.5" /> {lang === 'ur' ? 'پرنٹ / پی ڈی ایف' : 'Print / PDF'}
                </button>
                <button type="button" onClick={() => setReceiptInvoice(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="text-center border-b border-dashed border-slate-300 pb-3">
              {activeBusiness.logoDataUrl && (
                <img
                  src={activeBusiness.logoDataUrl}
                  alt={activeBusiness.name}
                  className="mx-auto mb-2 h-12 w-12 rounded-lg object-contain border border-slate-200 bg-white p-0.5"
                />
              )}
              <h3 className="text-lg font-bold">{activeBusiness.name}</h3>
              {activeBusiness.address && <p className="text-xs text-slate-600">{activeBusiness.address}</p>}
              {activeBusiness.phone && <p className="text-xs font-mono text-slate-600">{activeBusiness.phone}</p>}
              <p className="mt-1 text-xs font-mono">{receiptInvoice.number} · {receiptInvoice.date}</p>
              <p className="text-xs">{lang === 'ur' ? 'گاہک' : 'Party'}: {receiptInvoice.partyName}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {lang === 'ur' ? 'رسید بنانے والا' : 'Created by'}: <strong className="text-slate-700">{receiptInvoice.actor || '—'}</strong>
                {receiptInvoice.deviceName ? ` · ${receiptInvoice.deviceName}` : ''}
              </p>
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="py-1 text-start">Item</th>
                  <th className="py-1 text-center">Qty</th>
                  <th className="py-1 text-end">Amt</th>
                </tr>
              </thead>
              <tbody>
                {receiptInvoice.items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="py-1">{it.name}</td>
                    <td className="py-1 text-center font-mono">{it.qty}</td>
                    <td className="py-1 text-end font-mono tabular-nums">{formatMoney(it.lineTotal, cur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="border-t border-dashed border-slate-300 pt-2 text-xs space-y-1">
              <div className="flex justify-between font-bold text-sm">
                <span>Total</span>
                <span className="font-mono">{formatMoney(receiptInvoice.total, cur)}</span>
              </div>
              <div className="flex justify-between"><span>Cash Paid</span><span className="font-mono">{formatMoney(receiptInvoice.paidCash, cur)}</span></div>
              <div className="flex justify-between"><span>Bank Paid</span><span className="font-mono">{formatMoney(receiptInvoice.paidBank, cur)}</span></div>
              <div className="flex justify-between"><span>Udhar Balance</span><span className="font-mono">{formatMoney(receiptInvoice.udharAmount, cur)}</span></div>
            </div>
            {receiptInvoice.note && <p className="text-[11px] text-slate-600 border-t border-slate-100 pt-2">Note: {receiptInvoice.note}</p>}
            <div className="flex justify-center pt-1">
              <BarcodeSvg value={receiptInvoice.number} height={28} fontSize={9} />
            </div>
            <p className="text-center text-[10px] text-slate-500">{activeBusiness.invoiceFooter}</p>
            <div className="flex items-center justify-center gap-1.5 border-t border-slate-100 pt-2 text-[10px] text-slate-500">
              <img
                src={APP_BRAND.logoUrl}
                alt={APP_BRAND.name}
                className="h-4 w-4 rounded object-contain"
              />
              <span>
                {lang === 'ur' ? 'تیار کردہ:' : 'Powered by'}{' '}
                <strong className="text-slate-700">{APP_BRAND.name}</strong>
              </span>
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
