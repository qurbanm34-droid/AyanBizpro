import React, {useMemo, useState} from 'react';
import {Download, Printer} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {APP_BRAND} from '../config/branding';
import {formatMoney} from '../utils/mathEval';
import {exportToExcel, todayIso, triggerPrint} from '../utils/export';

type RangePreset = 'today' | '5d' | 'week' | 'month' | 'all' | 'custom';

function getStartDate(preset: RangePreset, customStart: string): string {
  const now = new Date();
  if (preset === 'all') return '1970-01-01';
  if (preset === 'custom') return customStart || '1970-01-01';
  if (preset === 'today') return todayIso();
  const d = new Date(now);
  if (preset === '5d') d.setDate(d.getDate() - 4);
  if (preset === 'week') d.setDate(d.getDate() - 6);
  if (preset === 'month') d.setDate(1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const ReportsView: React.FC = () => {
  const {data, activeBusiness, settings, updateSettings} = useERP();
  const cur = activeBusiness.currencySymbol;

  const [preset, setPreset] = useState<RangePreset>('month');
  const [customStart, setCustomStart] = useState(todayIso());
  const [customEnd, setCustomEnd] = useState(todayIso());
  const [section, setSection] = useState<'summary' | 'items' | 'khata' | 'expenses' | 'roznamcha'>('summary');

  const start = getStartDate(preset, customStart);
  const end = preset === 'custom' ? customEnd : todayIso();

  const invoices = useMemo(() => data.invoices.filter((i) => i.date >= start && i.date <= end), [data.invoices, start, end]);
  const expenses = useMemo(() => data.expenses.filter((e) => e.date >= start && e.date <= end), [data.expenses, start, end]);
  const ledger = useMemo(() => data.ledgerEntries.filter((e) => e.date >= start && e.date <= end), [data.ledgerEntries, start, end]);
  const roz = useMemo(() => data.roznamcha.filter((r) => r.date >= start && r.date <= end), [data.roznamcha, start, end]);

  const totals = useMemo(() => {
    const grossSales = invoices.reduce((s, i) => s + (i.kind === 'return' ? -i.total : i.total), 0);
    const grossProfit = invoices.reduce((s, i) => s + (i.kind === 'return' ? -i.profit : i.profit), 0);
    const shopExp = expenses.filter((e) => e.scope === 'shop').reduce((s, e) => s + e.amount, 0);
    const extraExp = expenses.filter((e) => e.scope === 'extra').reduce((s, e) => s + e.amount, 0);
    return {grossSales, grossProfit, shopExp, extraExp, netProfit: grossProfit - shopExp};
  }, [invoices, expenses]);

  const itemProfitGrid = useMemo(() => {
    const map = new Map<string, {name: string; qty: number; revenue: number; cost: number; profit: number}>();
    for (const inv of invoices) {
      const sign = inv.kind === 'return' ? -1 : 1;
      for (const it of inv.items) {
        const prev = map.get(it.productId || it.name) || {name: it.name, qty: 0, revenue: 0, cost: 0, profit: 0};
        prev.qty += sign * it.qty;
        prev.revenue += sign * it.lineTotal;
        prev.cost += sign * (it.unitCost * it.qty);
        prev.profit = prev.revenue - prev.cost;
        map.set(it.productId || it.name, prev);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.profit - a.profit);
  }, [invoices]);

  const fontClass = settings.reportFontSize === 'sm' ? 'text-xs' : settings.reportFontSize === 'lg' ? 'text-base' : 'text-sm';

  const handleExportAll = () => {
    exportToExcel(`${activeBusiness.name}_Report_${start}_${end}.xlsx`, [
      {name: 'Summary', rows: [{Range: `${start} to ${end}`, GrossSales: totals.grossSales, GrossProfit: totals.grossProfit, ShopExpenses: totals.shopExp, ExtraExpenses: totals.extraExp, NetProfit: totals.netProfit}]},
      {name: 'ItemProfit', rows: itemProfitGrid.map((r) => ({Item: r.name, Qty: r.qty, Revenue: r.revenue, Cost: r.cost, Profit: r.profit}))},
      {name: 'KhataUntruncated', rows: ledger.map((e) => ({Date: e.date, Party: e.partyName, Type: e.type, Amount: e.amount, BalanceAfter: e.balanceAfter, Collector: e.collector, Device: e.deviceName, FullNote: e.note, FullBillDetails: e.billNotes}))},
      {name: 'Expenses', rows: expenses.map((e) => ({Date: e.date, Scope: e.scope, Category: e.category, Title: e.title, Amount: e.amount, Note: e.note}))},
      {name: 'Cashbook', rows: roz.map((r) => ({Date: r.date, PocketMorning: r.pocketMorning || r.openingBalance, PocketNight: r.pocketNight || r.endingBalance, Expenses: r.shopExpenses, Supplier: r.supplierPaid || 0, ExtraExp: r.extraExpenses, EasyPaisa: r.easypaisa || 0, ShopSale: r.calculatedSale}))},
    ]);
  };

  return (
    <div className="space-y-4">
      <div className="no-print sticky top-14 z-10 -mx-4 md:-mx-6 px-4 md:px-6 py-2 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          {([['today', 'Today'], ['5d', '5 Days'], ['week', 'Weekly'], ['month', 'Monthly'], ['all', 'All Time'], ['custom', 'Custom']] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setPreset(id)} className={`px-2.5 py-1.5 text-xs font-medium rounded-md ${preset === id ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
            {(['sm', 'base', 'lg'] as const).map((sz) => (
              <button key={sz} type="button" onClick={() => updateSettings({reportFontSize: sz})} className={`px-2 py-1 text-[11px] rounded ${settings.reportFontSize === sz ? 'bg-slate-900 text-white' : 'text-slate-500'}`}>
                {sz === 'sm' ? 'S' : sz === 'base' ? 'M' : 'L'}
              </button>
            ))}
          </div>
          <button type="button" onClick={handleExportAll} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium">
            <Download className="w-3.5 h-3.5" /> {settings.language === 'ur' ? 'ایکسل' : 'Excel (.xlsx)'}
          </button>
          <button type="button" onClick={() => triggerPrint(`${activeBusiness.name}_${section}_Report_${start}_${end}`)} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white">
            <Printer className="w-3.5 h-3.5" /> {settings.language === 'ur' ? 'پرنٹ / پی ڈی ایف' : 'Print / PDF'}
          </button>
        </div>
      </div>

      {preset === 'custom' && (
        <div className="no-print flex flex-wrap gap-2 items-center text-xs">
          <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5" />
          <span>to</span>
          <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5" />
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          {label: 'Sales', val: totals.grossSales},
          {label: 'Gross Profit', val: totals.grossProfit},
          {label: 'Shop Expenses', val: totals.shopExp},
          {label: 'Extra / Salary', val: totals.extraExp},
          {label: 'Net Profit', val: totals.netProfit},
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">{k.label}</p>
            <p className="mt-1 text-lg font-bold font-mono tabular-nums">{formatMoney(k.val, cur)}</p>
          </div>
        ))}
      </div>

      <div className="no-print inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
        {([['summary', 'Overview'], ['items', 'Item Profit Grid'], ['khata', 'Khata Details'], ['expenses', 'Expenses'], ['roznamcha', 'Cashbook']] as const).map(([id, label]) => (
          <button key={id} type="button" onClick={() => setSection(id)} className={`px-3 py-1.5 text-xs font-medium rounded-md ${section === id ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}>
            {label}
          </button>
        ))}
      </div>

      <div className={`print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto ${fontClass}`}>
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-3">
          <div className="flex items-center gap-3">
            {activeBusiness.logoDataUrl && (
              <img
                src={activeBusiness.logoDataUrl}
                alt={activeBusiness.name}
                className="w-11 h-11 rounded-lg object-contain border border-slate-200 bg-white p-0.5 shrink-0"
              />
            )}
            <div>
              <p className="font-bold text-base leading-tight">{activeBusiness.name}</p>
              <p className="text-[11px] text-slate-500">
                {[activeBusiness.ownerName, activeBusiness.phone, activeBusiness.address].filter(Boolean).join(' · ')}
              </p>
              <p className="text-[11px] font-medium text-teal-700 dark:text-teal-400">
                {section.toUpperCase()} {settings.language === 'ur' ? 'رپورٹ' : 'REPORT'}
              </p>
            </div>
          </div>
          <div className="text-end text-xs font-mono text-slate-500">
            <p>{start} → {end}</p>
            <p className="inline-flex items-center gap-1 mt-0.5 text-[11px]">
              <img
                src={APP_BRAND.logoUrl}
                alt={APP_BRAND.name}
                className="w-4 h-4 rounded object-contain"
              />
              <span className="font-sans font-semibold text-slate-700 dark:text-slate-300">
                {APP_BRAND.name}
              </span>
            </p>
          </div>
        </div>

        {section === 'items' && (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                <th className="px-4 py-2.5 text-start">Item</th>
                <th className="px-4 py-2.5 text-end">Qty</th>
                <th className="px-4 py-2.5 text-end">Revenue</th>
                <th className="px-4 py-2.5 text-end">Cost</th>
                <th className="px-4 py-2.5 text-end">Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {itemProfitGrid.map((r) => (
                <tr key={r.name}>
                  <td className="px-4 py-2">{r.name}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{r.qty}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{formatMoney(r.revenue, cur)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{formatMoney(r.cost, cur)}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums font-bold text-teal-700 dark:text-teal-400">{formatMoney(r.profit, cur)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {section === 'khata' && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {ledger.length === 0 ? <p className="p-6 text-center text-slate-400">No ledger entries in this period.</p> : ledger.map((e) => (
              <div key={e.id} className="p-4 space-y-1">
                <div className="flex justify-between gap-2 font-mono text-xs">
                  <span>{e.date} · {e.partyName} · {e.type}</span>
                  <span>{formatMoney(e.amount, cur)} · Bal {formatMoney(e.balanceAfter, cur)}</span>
                </div>
                <p className="whitespace-pre-wrap break-words">{e.note}</p>
                {e.billNotes && <p className="text-xs text-slate-500 whitespace-pre-wrap break-words">{e.billNotes}</p>}
                <p className="text-[11px] text-slate-400">Collector: {e.collector} · {e.deviceName}</p>
              </div>
            ))}
          </div>
        )}

        {section === 'expenses' && (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                <th className="px-4 py-2.5 text-start">Date</th>
                <th className="px-4 py-2.5 text-start">Scope</th>
                <th className="px-4 py-2.5 text-start">Category / Title</th>
                <th className="px-4 py-2.5 text-end">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {expenses.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2 font-mono text-xs">{e.date}</td>
                  <td className="px-4 py-2 text-xs">{e.scope}</td>
                  <td className="px-4 py-2">{e.category} · {e.title}</td>
                  <td className="px-4 py-2 text-end font-mono tabular-nums">{formatMoney(e.amount, cur)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {(section === 'roznamcha' || section === 'summary') && (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                <th className="px-4 py-2.5 text-start">Date</th>
                <th className="px-4 py-2.5 text-end">Opening</th>
                <th className="px-4 py-2.5 text-end">Ending</th>
                <th className="px-4 py-2.5 text-end">Shop Exp</th>
                <th className="px-4 py-2.5 text-end">Extra Exp</th>
                <th className="px-4 py-2.5 text-end">Cashbook Sale</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {roz.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">No Cashbook records in this range. Switch to Item Profit or Khata Details above.</td></tr>
              ) : (
                roz.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 font-mono text-xs">{r.date}</td>
                    <td className="px-4 py-2 text-end font-mono tabular-nums">{formatMoney(r.openingBalance, cur)}</td>
                    <td className="px-4 py-2 text-end font-mono tabular-nums">{formatMoney(r.endingBalance, cur)}</td>
                    <td className="px-4 py-2 text-end font-mono tabular-nums">{formatMoney(r.shopExpenses, cur)}</td>
                    <td className="px-4 py-2 text-end font-mono tabular-nums">{formatMoney(r.extraExpenses, cur)}</td>
                    <td className="px-4 py-2 text-end font-mono tabular-nums font-bold">{formatMoney(r.calculatedSale, cur)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <img
              src={APP_BRAND.logoUrl}
              alt={APP_BRAND.name}
              className="w-4 h-4 rounded object-contain"
            />
            <span>
              {settings.language === 'ur' ? 'رپورٹ تیار کردہ:' : 'Report generated by'}{' '}
              <strong className="text-slate-700 dark:text-slate-200">{APP_BRAND.name}</strong>
            </span>
          </span>
          <span className="font-mono">{todayIso()}</span>
        </div>
      </div>
    </div>
  );
};
