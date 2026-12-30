import React, {useMemo, useState} from 'react';
import {Download, Printer} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import {formatMoney} from '../utils/mathEval';
import {exportToExcel, todayIso} from '../utils/export';

export const RoznamchaView: React.FC = () => {
  const {data, activeBusiness, saveRoznamchaDay} = useERP();
  const cur = activeBusiness.currencySymbol;

  const [date, setDate] = useState(todayIso());
  const existing = data.roznamcha.find((r) => r.date === date);
  const autoShopExp = useMemo(() => data.expenses.filter((e) => e.date === date && e.scope === 'shop').reduce((s, e) => s + e.amount, 0), [data.expenses, date]);
  const autoExtraExp = useMemo(() => data.expenses.filter((e) => e.date === date && e.scope === 'extra').reduce((s, e) => s + e.amount, 0), [data.expenses, date]);

  const [openingBalance, setOpeningBalance] = useState(existing?.openingBalance ?? 0);
  const [endingBalance, setEndingBalance] = useState(existing?.endingBalance ?? 0);
  const [pocketMorning, setPocketMorning] = useState(existing?.pocketMorning ?? 0);
  const [pocketNight, setPocketNight] = useState(existing?.pocketNight ?? 0);
  const [cashToBank, setCashToBank] = useState(existing?.cashToBank ?? 0);
  const [otherOutflow, setOtherOutflow] = useState(existing?.otherOutflow ?? 0);
  const [shopExpenses, setShopExpenses] = useState(existing?.shopExpenses ?? autoShopExp);
  const [extraExpenses, setExtraExpenses] = useState(existing?.extraExpenses ?? autoExtraExp);
  const [note, setNote] = useState(existing?.note ?? '');

  // Exact IPKbizpro Roznamcha formula:
  // Sale = Ending - Starting + Total Outflow - Extra Expenses
  const totalOutflow = cashToBank + otherOutflow + shopExpenses + extraExpenses + pocketNight;
  const calculatedSale = Math.round((endingBalance - openingBalance + totalOutflow - extraExpenses) * 100) / 100;

  const loadDate = (nextDate: string) => {
    setDate(nextDate);
    const found = data.roznamcha.find((r) => r.date === nextDate);
    if (found) {
      setOpeningBalance(found.openingBalance);
      setEndingBalance(found.endingBalance);
      setPocketMorning(found.pocketMorning);
      setPocketNight(found.pocketNight);
      setCashToBank(found.cashToBank);
      setOtherOutflow(found.otherOutflow);
      setShopExpenses(found.shopExpenses);
      setExtraExpenses(found.extraExpenses);
      setNote(found.note);
    } else {
      setOpeningBalance(0);
      setEndingBalance(0);
      setPocketMorning(0);
      setPocketNight(0);
      setCashToBank(0);
      setOtherOutflow(0);
      setShopExpenses(data.expenses.filter((e) => e.date === nextDate && e.scope === 'shop').reduce((s, e) => s + e.amount, 0));
      setExtraExpenses(data.expenses.filter((e) => e.date === nextDate && e.scope === 'extra').reduce((s, e) => s + e.amount, 0));
      setNote('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">Daily Roznamcha (Cashbook)</h3>
            <p className="text-xs text-slate-500 font-mono">Sale = Ending − Starting + Total Outflow − Extra Expenses</p>
          </div>
          <div className="no-print flex flex-wrap items-center gap-2">
            <input type="date" value={date} onChange={(e) => loadDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-mono" />
            <button type="button" onClick={() => {setShopExpenses(autoShopExp); setExtraExpenses(autoExtraExp);}} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium">
              Sync Day Expenses
            </button>
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium">
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button
              type="button"
              onClick={() =>
                exportToExcel(`${activeBusiness.name}_Roznamcha_${todayIso()}.xlsx`, [
                  {name: 'Roznamcha', rows: data.roznamcha.map((r) => ({Date: r.date, Opening: r.openingBalance, Ending: r.endingBalance, PocketMorning: r.pocketMorning, PocketNight: r.pocketNight, CashToBank: r.cashToBank, OtherOutflow: r.otherOutflow, ShopExpenses: r.shopExpenses, ExtraExpenses: r.extraExpenses, CalculatedSale: r.calculatedSale, Note: r.note}))},
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" /> Excel
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <MathInput label="Opening Balance (Starting)" value={openingBalance} onChange={setOpeningBalance} prefix={cur} />
          <MathInput label="Ending Balance (Closing)" value={endingBalance} onChange={setEndingBalance} prefix={cur} />
          <MathInput label="Pocket Morning" value={pocketMorning} onChange={setPocketMorning} prefix={cur} />
          <MathInput label="Pocket Night (Outflow)" value={pocketNight} onChange={setPocketNight} prefix={cur} />
          <MathInput label="Cash Deposited to Bank" value={cashToBank} onChange={setCashToBank} prefix={cur} />
          <MathInput label="Other Outflow (Supplier/Cash)" value={otherOutflow} onChange={setOtherOutflow} prefix={cur} />
          <MathInput label="Shop Expenses" value={shopExpenses} onChange={setShopExpenses} prefix={cur} />
          <MathInput label="Extra / Salary Expenses (excluded)" value={extraExpenses} onChange={setExtraExpenses} prefix={cur} />
        </div>

        <div className="rounded-xl bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5 text-xs text-slate-600 dark:text-slate-300 font-mono">
            <p>Total Outflow: {formatMoney(totalOutflow, cur)} (incl. Extra {formatMoney(extraExpenses, cur)})</p>
            <p>Formula: {endingBalance} − {openingBalance} + {totalOutflow} − {extraExpenses}</p>
          </div>
          <div className="text-end">
            <p className="text-xs font-medium text-teal-800 dark:text-teal-300">Calculated Shop Sale</p>
            <p className="text-3xl font-bold font-mono tabular-nums text-teal-900 dark:text-teal-100">{formatMoney(calculatedSale, cur)}</p>
          </div>
        </div>

        <div className="no-print flex flex-col sm:flex-row gap-3">
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Closing note for this day..." className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <button
            type="button"
            onClick={() =>
              saveRoznamchaDay({
                date,
                openingBalance,
                endingBalance,
                pocketMorning,
                pocketNight,
                cashToBank,
                otherOutflow,
                shopExpenses,
                extraExpenses,
                note,
              })
            }
            className="rounded-lg bg-teal-700 hover:bg-teal-800 px-6 py-2 text-sm font-semibold text-white"
          >
            Save Roznamcha
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              <th className="px-4 py-3 text-start font-medium">Date</th>
              <th className="px-4 py-3 text-end font-medium">Opening</th>
              <th className="px-4 py-3 text-end font-medium">Ending</th>
              <th className="px-4 py-3 text-end font-medium">Shop Exp</th>
              <th className="px-4 py-3 text-end font-medium">Extra/Salary</th>
              <th className="px-4 py-3 text-end font-medium">Shop Sale</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.roznamcha.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No saved Roznamcha days yet.</td></tr>
            ) : (
              data.roznamcha.map((r) => (
                <tr key={r.id} onClick={() => loadDate(r.date)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5 font-mono text-xs">{r.date}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(r.openingBalance, cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(r.endingBalance, cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(r.shopExpenses, cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums text-amber-600">{formatMoney(r.extraExpenses, cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums font-bold text-teal-700 dark:text-teal-400">{formatMoney(r.calculatedSale, cur)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
