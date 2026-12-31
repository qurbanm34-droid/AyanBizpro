import React, {useEffect, useMemo, useState} from 'react';
import {Download, Plus, Printer, RotateCcw, Trash2, Link2} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import {SortBar, sortItems, type SortOption} from '../components/SortBar';
import {PrintBrandHeader, PrintBrandFooter} from '../components/PrintBrandHeader';
import type {PurchaseItem} from '../types/erp';
import {formatMoney} from '../utils/mathEval';
import {exportToExcel, todayIso, triggerPrint} from '../utils/export';

export const PurchasesView: React.FC = () => {
  const {data, activeBusiness, recordPurchase, upsertParty, softDelete, notify, settings, permissions, navFocus, navigateTo, clearNavFocus} = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;

  const [kind, setKind] = useState<'purchase' | 'return'>('purchase');
  const [supplierId, setSupplierId] = useState('');
  const [newSupplierName, setNewSupplierName] = useState('');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [itemQty, setItemQty] = useState(1);
  const [itemCost, setItemCost] = useState(0);
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [paidAmount, setPaidAmount] = useState(0);
  const [note, setNote] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!navFocus) return;
    if (navFocus.partyId) {
      setSupplierId(navFocus.partyId);
    }
    if (navFocus.billRef) setSearch(navFocus.billRef);
    else if (navFocus.date) setSearch(navFocus.date);
    else if (navFocus.search) setSearch(navFocus.search);
    clearNavFocus();
  }, [navFocus, clearNavFocus]);

  const suppliers = useMemo(() => data.parties.filter((p) => p.kind === 'supplier'), [data.parties]);
  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? data.purchases.filter((p) => `${p.number} ${p.date} ${p.supplierName} ${p.note || ''} ${p.total}`.toLowerCase().includes(q))
      : data.purchases;
    return sortItems(list, sortBy, {
      amount: (p) => p.total,
      date: (p) => p.date,
      name: (p) => p.supplierName || p.number,
    });
  }, [data.purchases, search, sortBy]);
  const total = useMemo(() => items.reduce((s, i) => s + i.lineTotal, 0), [items]);
  const payable = Math.max(0, total - paidAmount);

  const addItem = () => {
    const prod = data.products.find((p) => p.id === selectedProdId);
    if (!prod || itemQty <= 0) return;
    const cost = itemCost > 0 ? itemCost : prod.costPrice;
    setItems((prev) => [...prev, {productId: prod.id, name: prod.name, qty: itemQty, unitCost: cost, lineTotal: itemQty * cost}]);
    setSelectedProdId('');
    setItemQty(1);
    setItemCost(0);
  };

  const handleSave = () => {
    if (items.length === 0) return notify('Add at least one item', 'error');
    const sup = suppliers.find((s) => s.id === supplierId);
    recordPurchase({
      kind,
      date: todayIso(),
      supplierId: sup?.id,
      supplierName: sup?.name || 'Cash Supplier',
      items,
      total,
      paidAmount,
      payableAmount: payable,
      note,
    });
    setItems([]);
    setPaidAmount(0);
    setNote('');
  };

  return (
    <div className="space-y-4">
      <div className="no-print sticky top-14 z-10 -mx-4 md:-mx-6 px-4 md:px-6 py-2 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
          <button type="button" onClick={() => setKind('purchase')} className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${kind === 'purchase' ? 'bg-teal-700 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
            {lang === 'ur' ? 'خریداری بل' : 'Purchase Bill'}
          </button>
          <button type="button" onClick={() => setKind('return')} className={`inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium rounded-md ${kind === 'return' ? 'bg-amber-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
            <RotateCcw className="w-3 h-3" /> {lang === 'ur' ? 'خریداری واپسی' : 'Purchase Return'}
          </button>
        </div>
      </div>

      <div className="no-print rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="">{lang === 'ur' ? 'نقد سپلائر (کھاتہ نہیں)' : 'Cash Supplier (No Ledger)'}</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({lang === 'ur' ? 'واجب الادا' : 'Payable'}: {formatMoney(s.balance, cur)})</option>)}
          </select>
          <div className="flex gap-2">
            <input type="text" value={newSupplierName} onChange={(e) => setNewSupplierName(e.target.value)} placeholder={lang === 'ur' ? 'نیا سپلائر شامل کریں' : 'Quick add supplier'} className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <button
              type="button"
              onClick={() => {
                if (!newSupplierName.trim()) return;
                const s = upsertParty({kind: 'supplier', name: newSupplierName.trim(), phone: '', address: '', balance: 0, creditLimit: 0, note: ''});
                setSupplierId(s.id);
                setNewSupplierName('');
              }}
              className="rounded-lg bg-slate-900 dark:bg-teal-700 px-3 text-xs text-white"
            >
              {lang === 'ur' ? 'شامل کریں' : 'Add'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
          <div className="sm:col-span-5">
            <label className="block text-xs font-medium text-slate-500 mb-1">{lang === 'ur' ? 'پروڈکٹ' : 'Product'}</label>
            <select
              value={selectedProdId}
              onChange={(e) => {
                setSelectedProdId(e.target.value);
                const p = data.products.find((x) => x.id === e.target.value);
                if (p) setItemCost(p.costPrice);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">{lang === 'ur' ? 'آئٹم منتخب کریں...' : 'Select item...'}</option>
              {data.products.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.stockQty})</option>)}
            </select>
          </div>
          <div className="sm:col-span-2"><MathInput label={lang === 'ur' ? 'تعداد' : 'Qty'} value={itemQty} onChange={setItemQty} /></div>
          <div className="sm:col-span-3"><MathInput label={lang === 'ur' ? 'فی یونٹ قیمت' : 'Unit Cost'} value={itemCost} onChange={setItemCost} prefix={cur} /></div>
          <div className="sm:col-span-2">
            <button type="button" onClick={addItem} className="w-full h-10 inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 dark:bg-slate-700 text-xs font-medium text-white">
              <Plus className="w-3.5 h-3.5" /> {lang === 'ur' ? 'شامل کریں' : 'Add'}
            </button>
          </div>
        </div>

        {items.length > 0 && (
          <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
            {items.map((it, idx) => (
              <div key={idx} className="flex items-center justify-between text-sm">
                <span>{it.name} · <span className="font-mono text-xs text-slate-500">{it.qty} × {formatMoney(it.unitCost, cur)}</span></span>
                <div className="flex items-center gap-3">
                  <span className="font-mono tabular-nums font-semibold">{formatMoney(it.lineTotal, cur)}</span>
                  <button type="button" onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))} className="text-rose-500"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            ))}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <MathInput label={lang === 'ur' ? 'اب ادا کی گئی رقم' : 'Paid Now'} value={paidAmount} onChange={setPaidAmount} prefix={cur} />
              <div>
                <p className="text-xs text-slate-500 mb-1">{lang === 'ur' ? 'کل بل' : 'Total Bill'}</p>
                <p className="text-lg font-bold font-mono tabular-nums">{formatMoney(total, cur)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 mb-1">{lang === 'ur' ? 'سپلائر کو واجب الادا' : 'Payable to Supplier'}</p>
                <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(payable, cur)}</p>
              </div>
            </div>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder={lang === 'ur' ? 'بل نوٹ / انوائس حوالہ' : 'Bill note / invoice ref'} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
            <div className="flex justify-end">
              <button type="button" onClick={handleSave} className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white">
                {kind === 'return' ? (lang === 'ur' ? 'واپسی محفوظ کریں' : 'Save Return') : (lang === 'ur' ? 'خریداری محفوظ کریں' : 'Save Purchase')}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">
          {lang === 'ur' ? `خریداری بل (${filteredPurchases.length}/${data.purchases.length})` : `Purchase History (${filteredPurchases.length}/${data.purchases.length})`}
        </span>
        <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
          <SortBar
            value={sortBy}
            onChange={setSortBy}
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder={lang === 'ur' ? 'بل نمبر، سپلائر، تاریخ تلاش کریں...' : 'Search bill #, supplier, date...'}
            lang={lang}
          />
          {permissions.canExportData && (
            <>
              <button
                type="button"
                onClick={() =>
                  exportToExcel(`${activeBusiness.name}_Purchases_${todayIso()}.xlsx`, [
                    {
                      name: 'Purchases',
                      rows: filteredPurchases.map((p) => ({
                        Number: p.number,
                        Type: p.kind,
                        Date: p.date,
                        Supplier: p.supplierName,
                        Total: p.total,
                        Paid: p.paidAmount,
                        Payable: p.payableAmount,
                        User: p.actor,
                        Device: p.deviceName,
                        Note: p.note,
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
                onClick={() => triggerPrint(`${activeBusiness.name}_Purchases_${todayIso()}`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
              >
                <Printer className="w-3.5 h-3.5" /> {lang === 'ur' ? 'پرنٹ / پی ڈی ایف' : 'Print / PDF'}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="px-4 pt-3">
          <PrintBrandHeader
            business={activeBusiness}
            title={lang === 'ur' ? 'خریداری اور واپسی رپورٹ' : 'Purchases Report'}
            subtitle={`${lang === 'ur' ? 'کل' : 'Total'}: ${formatMoney(filteredPurchases.reduce((s, p) => s + p.total, 0), cur)}`}
            lang={lang}
          />
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'بل نمبر' : 'Bill #'}</th>
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'تاریخ' : 'Date'}</th>
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'سپلائر' : 'Supplier'}</th>
              <th className="px-4 py-3 text-end font-medium">{lang === 'ur' ? 'کل' : 'Total'}</th>
              <th className="px-4 py-3 text-end font-medium">{lang === 'ur' ? 'واجب الادا' : 'Payable'}</th>
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'صارف / آلہ' : 'User / Device'}</th>
              <th className="no-print px-4 py-3 text-end font-medium">{lang === 'ur' ? 'عمل' : 'Action'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredPurchases.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">{lang === 'ur' ? 'کوئی خریداری بل نہیں ملا۔' : 'No purchase bills found.'}</td></tr>
            ) : (
              filteredPurchases.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2.5 font-mono text-xs">{p.number} · {lang === 'ur' ? (p.kind === 'return' ? 'واپسی' : 'خریداری') : p.kind}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">
                    <button
                      type="button"
                      onClick={() => navigateTo('roznamcha', {date: p.date})}
                      className="hover:text-teal-700 dark:hover:text-teal-400 underline decoration-dotted underline-offset-2"
                    >
                      {p.date}
                    </button>
                  </td>
                  <td className="px-4 py-2.5">
                    {p.supplierId ? (
                      <button
                        type="button"
                        onClick={() => navigateTo('khata', {partyId: p.supplierId, partyKind: 'supplier', billRef: p.number})}
                        className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline font-medium"
                      >
                        <Link2 className="w-3 h-3" /> {p.supplierName}
                      </button>
                    ) : (
                      p.supplierName
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(p.total, cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(p.payableAmount, cur)}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                    <span className="font-medium text-slate-700 dark:text-slate-300">{p.actor || '—'}</span>
                    {p.deviceName ? ` · ${p.deviceName}` : ''}
                  </td>
                  <td className="no-print px-4 py-2.5 text-end">
                    <button type="button" onClick={() => softDelete('purchase', p.id)} className="text-xs text-rose-600 hover:underline">{lang === 'ur' ? 'حذف' : 'Trash'}</button>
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
  );
};
