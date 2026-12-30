import React, {useMemo, useState} from 'react';
import {Plus, RotateCcw, Trash2} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import type {PurchaseItem} from '../types/erp';
import {formatMoney} from '../utils/mathEval';
import {todayIso} from '../utils/export';

export const PurchasesView: React.FC = () => {
  const {data, activeBusiness, recordPurchase, upsertParty, softDelete, notify} = useERP();
  const cur = activeBusiness.currencySymbol;

  const [kind, setKind] = useState<'purchase' | 'return'>('purchase');
  const [supplierId, setSupplierId] = useState('');
  const [newSupplierName, setNewSupplierName] = useState('');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [itemQty, setItemQty] = useState(1);
  const [itemCost, setItemCost] = useState(0);
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [paidAmount, setPaidAmount] = useState(0);
  const [note, setNote] = useState('');

  const suppliers = useMemo(() => data.parties.filter((p) => p.kind === 'supplier'), [data.parties]);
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
      <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
        <button type="button" onClick={() => setKind('purchase')} className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${kind === 'purchase' ? 'bg-teal-700 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
          Purchase Bill
        </button>
        <button type="button" onClick={() => setKind('return')} className={`inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium rounded-md ${kind === 'return' ? 'bg-amber-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
          <RotateCcw className="w-3 h-3" /> Purchase Return
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="">Cash Supplier (No Khata)</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} (Payable: {formatMoney(s.balance, cur)})</option>)}
          </select>
          <div className="flex gap-2">
            <input type="text" value={newSupplierName} onChange={(e) => setNewSupplierName(e.target.value)} placeholder="Quick add supplier" className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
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
              Add
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
          <div className="sm:col-span-5">
            <label className="block text-xs font-medium text-slate-500 mb-1">Product</label>
            <select
              value={selectedProdId}
              onChange={(e) => {
                setSelectedProdId(e.target.value);
                const p = data.products.find((x) => x.id === e.target.value);
                if (p) setItemCost(p.costPrice);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">Select item...</option>
              {data.products.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.stockQty})</option>)}
            </select>
          </div>
          <div className="sm:col-span-2"><MathInput label="Qty" value={itemQty} onChange={setItemQty} /></div>
          <div className="sm:col-span-3"><MathInput label="Unit Cost" value={itemCost} onChange={setItemCost} prefix={cur} /></div>
          <div className="sm:col-span-2">
            <button type="button" onClick={addItem} className="w-full h-10 inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 dark:bg-slate-700 text-xs font-medium text-white">
              <Plus className="w-3.5 h-3.5" /> Add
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
              <MathInput label="Paid Now" value={paidAmount} onChange={setPaidAmount} prefix={cur} />
              <div>
                <p className="text-xs text-slate-500 mb-1">Total Bill</p>
                <p className="text-lg font-bold font-mono tabular-nums">{formatMoney(total, cur)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 mb-1">Payable to Supplier</p>
                <p className="text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">{formatMoney(payable, cur)}</p>
              </div>
            </div>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Bill note / invoice ref" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
            <div className="flex justify-end">
              <button type="button" onClick={handleSave} className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white">Save {kind === 'return' ? 'Return' : 'Purchase'}</button>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              <th className="px-4 py-3 text-start font-medium">Bill #</th>
              <th className="px-4 py-3 text-start font-medium">Date</th>
              <th className="px-4 py-3 text-start font-medium">Supplier</th>
              <th className="px-4 py-3 text-end font-medium">Total</th>
              <th className="px-4 py-3 text-end font-medium">Payable</th>
              <th className="px-4 py-3 text-end font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.purchases.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No purchase bills yet.</td></tr>
            ) : (
              data.purchases.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2.5 font-mono text-xs">{p.number} · {p.kind}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{p.date}</td>
                  <td className="px-4 py-2.5">{p.supplierName}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(p.total, cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums text-amber-600">{formatMoney(p.payableAmount, cur)}</td>
                  <td className="px-4 py-2.5 text-end">
                    <button type="button" onClick={() => softDelete('purchase', p.id)} className="text-xs text-rose-600 hover:underline">Trash</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
