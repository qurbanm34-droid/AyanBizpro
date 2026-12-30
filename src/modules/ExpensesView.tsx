import React, {useEffect, useMemo, useState} from 'react';
import {Download, Printer, Trash2} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import {SortBar, sortItems, type SortOption} from '../components/SortBar';
import {PrintBrandHeader, PrintBrandFooter} from '../components/PrintBrandHeader';
import {formatMoney} from '../utils/mathEval';
import {exportToExcel, todayIso, triggerPrint} from '../utils/export';

const EXPENSE_CATS = ['Rent', 'Electricity / Bills', 'Salary', 'Tea / Refreshment', 'Transport / Freight', 'Maintenance', 'Packaging', 'Marketing', 'Personal / Extra', 'Other'];

export const ExpensesView: React.FC = () => {
  const {data, activeBusiness, addExpense, softDelete, notify, settings, permissions, navFocus, navigateTo, clearNavFocus} = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;

  const [category, setCategory] = useState('Tea / Refreshment');
  const [scope, setScope] = useState<'shop' | 'extra'>('shop');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(todayIso());
  const [accountId, setAccountId] = useState(data.accounts[0]?.id || '');
  const [note, setNote] = useState('');
  const [filterScope, setFilterScope] = useState<'all' | 'shop' | 'extra'>('all');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!navFocus) return;
    if (navFocus.date) setSearch(navFocus.date);
    else if (navFocus.search) setSearch(navFocus.search);
    clearNavFocus();
  }, [navFocus, clearNavFocus]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data.expenses
      .filter((e) => (filterScope === 'all' ? true : e.scope === filterScope))
      .filter((e) => (!q ? true : `${e.date} ${e.title} ${e.note} ${e.category} ${e.amount}`.toLowerCase().includes(q)));
    return sortItems(list, sortBy, {
      amount: (e) => e.amount,
      date: (e) => e.date,
      name: (e) => e.title || e.category,
    });
  }, [data.expenses, filterScope, search, sortBy]);
  const shopTotal = useMemo(() => data.expenses.filter((e) => e.scope === 'shop').reduce((s, e) => s + e.amount, 0), [data.expenses]);
  const extraTotal = useMemo(() => data.expenses.filter((e) => e.scope === 'extra').reduce((s, e) => s + e.amount, 0), [data.expenses]);

  return (
    <div className="space-y-4">
      <div className="no-print grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">{lang === 'ur' ? 'دکان کے اخراجات' : 'Shop Expenses'}</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums">{formatMoney(shopTotal, cur)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">{lang === 'ur' ? 'اضافی / تنخواہ (فروخت سے الگ)' : 'Extra / Salary (Excluded from Cashbook Sale)'}</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">{formatMoney(extraTotal, cur)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">{lang === 'ur' ? 'کل درج شدہ اخراجات' : 'Total Recorded'}</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums">{formatMoney(shopTotal + extraTotal, cur)}</p>
        </div>
      </div>

      <div className="no-print rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <h3 className="text-sm font-semibold">{lang === 'ur' ? 'نیا خرچہ درج کریں' : 'Record Expense'}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <select value={scope} onChange={(e) => setScope(e.target.value as 'shop' | 'extra')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="shop">{lang === 'ur' ? 'دکان کا خرچہ (یومیہ اخراجات)' : 'Shop Expense (Daily Outflow)'}</option>
            <option value="extra">{lang === 'ur' ? 'اضافی / تنخواہ (فروخت کم نہیں کرتا)' : 'Extra / Salary Expense (Does NOT reduce sale)'}</option>
          </select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            {EXPENSE_CATS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={lang === 'ur' ? 'عنوان (مثلاً بجلی بل / تنخواہ)' : 'Title (e.g. Electric Bill / Staff Salary)'} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <MathInput value={amount} onChange={setAmount} prefix={cur} placeholder={lang === 'ur' ? 'رقم یا 500+150' : 'Amount or 500+150'} />
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="">{lang === 'ur' ? 'کسی اکاؤنٹ سے منہا نہ کریں' : 'No account deduction'}</option>
            {data.accounts.map((a) => <option key={a.id} value={a.id}>{lang === 'ur' ? `منہا کریں از: ${a.name}` : `Deduct from: ${a.name}`}</option>)}
          </select>
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder={lang === 'ur' ? 'تفصیل (اختیاری)' : 'Note (optional)'} className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <button
            type="button"
            onClick={() => {
              if (!title.trim() || amount <= 0) return notify(lang === 'ur' ? 'عنوان اور صفر سے بڑی رقم درج کریں' : 'Enter title and amount > 0', 'error');
              addExpense({category, scope, title: title.trim(), amount, date, accountId: accountId || undefined, note});
              setTitle('');
              setAmount(0);
              setNote('');
            }}
            className="rounded-lg bg-teal-700 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            {lang === 'ur' ? 'خرچہ محفوظ کریں' : 'Save Expense'}
          </button>
        </div>
      </div>

      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          {([
            ['all', lang === 'ur' ? 'سب' : 'All'],
            ['shop', lang === 'ur' ? 'دکان' : 'Shop'],
            ['extra', lang === 'ur' ? 'اضافی / تنخواہ' : 'Extra / Salary'],
          ] as const).map(([sc, label]) => (
            <button key={sc} type="button" onClick={() => setFilterScope(sc)} className={`px-3 py-1 text-xs font-medium rounded-md ${filterScope === sc ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
          <SortBar
            value={sortBy}
            onChange={setSortBy}
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder={lang === 'ur' ? 'خرچہ تلاش کریں...' : 'Search expense, date...'}
            lang={lang}
          />
          {permissions.canExportData && (
            <>
              <button
                type="button"
                onClick={() =>
                  exportToExcel(`${activeBusiness.name}_Expenses_${todayIso()}.xlsx`, [
                    {name: 'Expenses', rows: filtered.map((e) => ({Date: e.date, Scope: e.scope, Category: e.category, Title: e.title, Amount: e.amount, Note: e.note, User: e.actor, Device: e.deviceName}))},
                  ])
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" /> {lang === 'ur' ? 'ایکسل' : 'Excel'}
              </button>
              <button
                type="button"
                onClick={() => triggerPrint(`${activeBusiness.name}_Expenses_${todayIso()}`)}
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
            title={lang === 'ur' ? 'اخراجات رپورٹ' : 'Expenses Report'}
            subtitle={`${lang === 'ur' ? 'کل' : 'Total'}: ${formatMoney(filtered.reduce((s, e) => s + e.amount, 0), cur)}`}
            lang={lang}
          />
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'تاریخ' : 'Date'}</th>
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'قسم' : 'Scope'}</th>
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'کیٹیگری' : 'Category'}</th>
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'عنوان / تفصیل' : 'Title / Note'}</th>
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'صارف / آلہ' : 'User / Device'}</th>
              <th className="px-4 py-3 text-end font-medium">{lang === 'ur' ? 'رقم' : 'Amount'}</th>
              <th className="no-print px-4 py-3 text-end font-medium">{lang === 'ur' ? 'عمل' : 'Action'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">{lang === 'ur' ? 'کوئی خرچہ درج نہیں ہے۔' : 'No expenses recorded.'}</td></tr>
            ) : (
              filtered.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2.5 font-mono text-xs">
                    <button
                      type="button"
                      onClick={() => navigateTo('roznamcha', {date: e.date})}
                      title={lang === 'ur' ? 'اس دن کا روزنامچہ کھولیں' : 'Open cashbook for this date'}
                      className="hover:text-teal-700 dark:hover:text-teal-400 underline decoration-dotted underline-offset-2"
                    >
                      {e.date}
                    </button>
                  </td>
                  <td className="px-4 py-2.5 text-xs font-medium">{e.scope === 'extra' ? (lang === 'ur' ? 'اضافی / تنخواہ' : 'Extra / Salary') : (lang === 'ur' ? 'دکان' : 'Shop')}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{e.category}</td>
                  <td className="px-4 py-2.5">{e.title}{e.note ? ` · ${e.note}` : ''}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                    <span className="font-medium text-slate-700 dark:text-slate-300">{e.actor || '—'}</span>
                    {e.deviceName ? ` · ${e.deviceName}` : ''}
                  </td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums font-semibold">{formatMoney(e.amount, cur)}</td>
                  <td className="no-print px-4 py-2.5 text-end">
                    <button type="button" onClick={() => softDelete('expense', e.id)} className="text-rose-600 hover:underline"><Trash2 className="w-3.5 h-3.5 inline" /></button>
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
