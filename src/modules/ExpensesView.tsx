import React, {useMemo, useState} from 'react';
import {Download, Trash2} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import {formatMoney} from '../utils/mathEval';
import {exportToExcel, todayIso} from '../utils/export';

const EXPENSE_CATS = ['Rent', 'Electricity / Bills', 'Salary', 'Tea / Refreshment', 'Transport / Freight', 'Maintenance', 'Packaging', 'Marketing', 'Personal / Extra', 'Other'];

export const ExpensesView: React.FC = () => {
  const {data, activeBusiness, addExpense, softDelete, notify} = useERP();
  const cur = activeBusiness.currencySymbol;

  const [category, setCategory] = useState('Tea / Refreshment');
  const [scope, setScope] = useState<'shop' | 'extra'>('shop');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(todayIso());
  const [accountId, setAccountId] = useState(data.accounts[0]?.id || '');
  const [note, setNote] = useState('');
  const [filterScope, setFilterScope] = useState<'all' | 'shop' | 'extra'>('all');

  const filtered = useMemo(
    () => data.expenses.filter((e) => (filterScope === 'all' ? true : e.scope === filterScope)),
    [data.expenses, filterScope],
  );
  const shopTotal = useMemo(() => data.expenses.filter((e) => e.scope === 'shop').reduce((s, e) => s + e.amount, 0), [data.expenses]);
  const extraTotal = useMemo(() => data.expenses.filter((e) => e.scope === 'extra').reduce((s, e) => s + e.amount, 0), [data.expenses]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Shop Expenses</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums">{formatMoney(shopTotal, cur)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Extra / Salary (Excluded from Roznamcha Sale)</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">{formatMoney(extraTotal, cur)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Total Recorded</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums">{formatMoney(shopTotal + extraTotal, cur)}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <h3 className="text-sm font-semibold">Record Expense</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <select value={scope} onChange={(e) => setScope(e.target.value as 'shop' | 'extra')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="shop">Shop Expense (Daily Outflow)</option>
            <option value="extra">Extra / Salary Expense (Does NOT reduce sale)</option>
          </select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            {EXPENSE_CATS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (e.g. Electric Bill / Staff Salary)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <MathInput value={amount} onChange={setAmount} prefix={cur} placeholder="Amount or 500+150" />
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="">No account deduction</option>
            {data.accounts.map((a) => <option key={a.id} value={a.id}>Deduct from: {a.name}</option>)}
          </select>
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <button
            type="button"
            onClick={() => {
              if (!title.trim() || amount <= 0) return notify('Enter title and amount > 0', 'error');
              addExpense({category, scope, title: title.trim(), amount, date, accountId: accountId || undefined, note});
              setTitle('');
              setAmount(0);
              setNote('');
            }}
            className="rounded-lg bg-teal-700 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            Save Expense
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          {(['all', 'shop', 'extra'] as const).map((sc) => (
            <button key={sc} type="button" onClick={() => setFilterScope(sc)} className={`px-3 py-1 text-xs font-medium rounded-md capitalize ${filterScope === sc ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}>
              {sc === 'extra' ? 'Extra / Salary' : sc}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() =>
            exportToExcel(`${activeBusiness.name}_Expenses_${todayIso()}.xlsx`, [
              {name: 'Expenses', rows: filtered.map((e) => ({Date: e.date, Scope: e.scope, Category: e.category, Title: e.title, Amount: e.amount, Note: e.note, Actor: e.actor}))},
            ])
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
        >
          <Download className="w-3.5 h-3.5" /> Export Excel
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              <th className="px-4 py-3 text-start font-medium">Date</th>
              <th className="px-4 py-3 text-start font-medium">Scope</th>
              <th className="px-4 py-3 text-start font-medium">Category</th>
              <th className="px-4 py-3 text-start font-medium">Title / Note</th>
              <th className="px-4 py-3 text-end font-medium">Amount</th>
              <th className="px-4 py-3 text-end font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No expenses recorded.</td></tr>
            ) : (
              filtered.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2.5 font-mono text-xs">{e.date}</td>
                  <td className="px-4 py-2.5 text-xs font-medium">{e.scope === 'extra' ? 'Extra / Salary' : 'Shop'}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{e.category}</td>
                  <td className="px-4 py-2.5">{e.title}{e.note ? ` · ${e.note}` : ''}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums font-semibold">{formatMoney(e.amount, cur)}</td>
                  <td className="px-4 py-2.5 text-end">
                    <button type="button" onClick={() => softDelete('expense', e.id)} className="text-rose-600 hover:underline"><Trash2 className="w-3.5 h-3.5 inline" /></button>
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
