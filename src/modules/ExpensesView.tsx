import React, {useEffect, useMemo, useState} from 'react';
import {Download, Printer, Sparkles, Trash2, Pencil, Check, X, TrendingUp, UtensilsCrossed} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import {SortBar, sortItems, type SortOption} from '../components/SortBar';
import {PrintBrandHeader, PrintBrandFooter} from '../components/PrintBrandHeader';
import {formatMoney} from '../utils/mathEval';
import {exportToExcel, todayIso, triggerPrint} from '../utils/export';
import {
  EXPENSE_CATEGORIES,
  FOOD_MASHAM_CATEGORY,
  computeMonthlyExpenseSummary,
  detectSmartExpenseCategory,
  getExpenseCategoryLabel,
} from '../utils/expenseSmart';

export const ExpensesView: React.FC = () => {
  const {data, activeBusiness, addExpense, updateExpense, softDelete, notify, settings, permissions, navFocus, navigateTo, clearNavFocus} = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;

  const [category, setCategory] = useState<string>(FOOD_MASHAM_CATEGORY);
  const [manualCategory, setManualCategory] = useState(false);
  const [scope, setScope] = useState<'shop' | 'extra'>('shop');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(todayIso());
  const [accountId, setAccountId] = useState(data.accounts[0]?.id || '');
  const [note, setNote] = useState('');
  const [filterScope, setFilterScope] = useState<'all' | 'shop' | 'extra' | 'masham'>('all');
  const [monthKey, setMonthKey] = useState(todayIso().slice(0, 7));
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [search, setSearch] = useState('');

  // Inline edit state for expense rows
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState(todayIso());
  const [editScope, setEditScope] = useState<'shop' | 'extra'>('shop');
  const [editCategory, setEditCategory] = useState<string>(FOOD_MASHAM_CATEGORY);
  const [editTitle, setEditTitle] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editAmount, setEditAmount] = useState(0);

  // Auto-detect category & scope as user types title/note (e.g., sabzi, pyaz, pataty, mirch, salaad, gosht -> Food / Masham)
  const smartMatch = useMemo(() => detectSmartExpenseCategory(`${title} ${note}`), [title, note]);
  useEffect(() => {
    if (!manualCategory && smartMatch.isAutoDetected) {
      setCategory(smartMatch.category);
      if (smartMatch.scopeHint) setScope(smartMatch.scopeHint);
    }
  }, [smartMatch, manualCategory]);

  useEffect(() => {
    if (!navFocus) return;
    if (navFocus.date) {
      setSearch(navFocus.date);
      setMonthKey(navFocus.date.slice(0, 7));
    } else if (navFocus.search) {
      setSearch(navFocus.search);
      if (/^\d{4}-\d{2}$/.test(navFocus.search)) setMonthKey(navFocus.search);
    }
    clearNavFocus();
  }, [navFocus, clearNavFocus]);

  const monthSummary = useMemo(
    () => computeMonthlyExpenseSummary(data.expenses, monthKey),
    [data.expenses, monthKey],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data.expenses
      .filter((e) => {
        if (filterScope === 'all') return true;
        if (filterScope === 'masham') {
          return (
            e.category === FOOD_MASHAM_CATEGORY ||
            detectSmartExpenseCategory(`${e.title} ${e.note}`).category === FOOD_MASHAM_CATEGORY
          );
        }
        return e.scope === filterScope;
      })
      .filter((e) => (!q ? true : `${e.date} ${e.title} ${e.note} ${e.category} ${e.amount}`.toLowerCase().includes(q)));
    return sortItems(list, sortBy, {
      amount: (e) => e.amount,
      date: (e) => e.date,
      name: (e) => e.title || e.category,
    });
  }, [data.expenses, filterScope, search, sortBy]);

  const shopTotal = useMemo(() => data.expenses.filter((e) => e.scope === 'shop').reduce((s, e) => s + e.amount, 0), [data.expenses]);
  const extraTotal = useMemo(() => data.expenses.filter((e) => e.scope === 'extra').reduce((s, e) => s + e.amount, 0), [data.expenses]);
  const allMashamTotal = useMemo(
    () =>
      data.expenses
        .filter(
          (e) =>
            e.category === FOOD_MASHAM_CATEGORY ||
            detectSmartExpenseCategory(`${e.title} ${e.note}`).category === FOOD_MASHAM_CATEGORY,
        )
        .reduce((s, e) => s + e.amount, 0),
    [data.expenses],
  );

  return (
    <div className="space-y-4">
      <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">{lang === 'ur' ? 'دکان کے اخراجات' : 'Shop Expenses'}</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums">{formatMoney(shopTotal, cur)}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 p-4">
          <p className="text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
            <UtensilsCrossed className="w-3.5 h-3.5" />
            {lang === 'ur' ? 'کھانا / مشام (سبزی، گوشت)' : 'Food / Masham Total'}
          </p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(allMashamTotal, cur)}
          </p>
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{lang === 'ur' ? 'نیا خرچہ درج کریں (سمارٹ شناخت کے ساتھ)' : 'Record Expense (Smart Auto-Category)'}</h3>
          {smartMatch.isAutoDetected && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400">
              <Sparkles className="w-3.5 h-3.5" />
              {lang === 'ur'
                ? `خودکار منتخب: ${getExpenseCategoryLabel(smartMatch.category, lang)} (${smartMatch.matchedKeyword})`
                : `Auto-detected: ${getExpenseCategoryLabel(smartMatch.category, lang)} (${smartMatch.matchedKeyword})`}
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <select value={scope} onChange={(e) => setScope(e.target.value as 'shop' | 'extra')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="shop">{lang === 'ur' ? 'دکان کا خرچہ (یومیہ اخراجات)' : 'Shop Expense (Daily Outflow)'}</option>
            <option value="extra">{lang === 'ur' ? 'اضافی / تنخواہ (فروخت کم نہیں کرتا)' : 'Extra / Salary Expense (Does NOT reduce sale)'}</option>
          </select>
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setManualCategory(true);
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          >
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{getExpenseCategoryLabel(c, lang)}</option>)}
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (!e.target.value.trim()) setManualCategory(false);
            }}
            placeholder={lang === 'ur' ? 'عنوان (مثلاً سبزی، پیاز، گوشت / بجلی بل)' : 'Title (e.g. Sabzi, Pyaz, Gosht / Electric Bill)'}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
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
              const finalCat = manualCategory ? category : smartMatch.isAutoDetected ? smartMatch.category : category;
              addExpense({category: finalCat, scope, title: title.trim(), amount, date, accountId: accountId || undefined, note});
              setTitle('');
              setAmount(0);
              setNote('');
              setManualCategory(false);
            }}
            className="rounded-lg bg-teal-700 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            {lang === 'ur' ? 'خرچہ محفوظ کریں' : 'Save Expense'}
          </button>
        </div>
      </div>

      {/* Monthly Spending Breakdown (Smart Categories & Food/Masham Analysis) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              {lang === 'ur'
                ? 'ماہانہ اخراجات کا حساب — کس چیز کا خرچہ زیادہ آ رہا ہے؟'
                : 'Monthly Expense Breakdown — Where You Spend Most'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'ur'
                ? `${monthKey}: کل ${monthSummary.entryCount} اندراج · ${formatMoney(monthSummary.monthTotal, cur)} (کھانا / مشام: ${formatMoney(monthSummary.mashamTotal, cur)})`
                : `${monthKey}: ${monthSummary.entryCount} entries · Total ${formatMoney(monthSummary.monthTotal, cur)} (Food / Masham: ${formatMoney(monthSummary.mashamTotal, cur)})`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="month"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono"
            />
            {permissions.canExportData && (
              <button
                type="button"
                onClick={() =>
                  exportToExcel(`${activeBusiness.name}_Monthly_Expenses_${monthKey}.xlsx`, [
                    {name: 'By_Category', rows: monthSummary.byCategory.map((c) => ({Month: monthKey, Category: c.category, Count: c.count, Total: c.total, SharePct: c.pct}))},
                    {name: 'Top_Items', rows: monthSummary.topItems.map((it) => ({Month: monthKey, Item: it.label, Category: it.category, Count: it.count, Total: it.total, SharePct: it.pct}))},
                    {name: 'Food_Masham', rows: monthSummary.mashamItems.map((it) => ({Month: monthKey, Item: it.label, Count: it.count, Total: it.total, SharePct: it.pct}))},
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" /> {lang === 'ur' ? 'ماہانہ ایکسل' : 'Monthly Excel'}
              </button>
            )}
          </div>
        </div>

        {monthSummary.entryCount === 0 ? (
          <p className="text-xs text-slate-400 py-3">
            {lang === 'ur' ? 'اس مہینے کوئی خرچہ درج نہیں ہے۔' : 'No expenses recorded in this month.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {lang === 'ur' ? 'کیٹیگری کے لحاظ سے (زیادہ سے کم)' : 'By Category (Highest First)'}
              </h4>
              {monthSummary.byCategory.map((c) => (
                <div key={c.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="truncate font-medium">
                      {getExpenseCategoryLabel(c.category, lang)}{' '}
                      <span className="text-slate-400 font-mono">({c.count}×)</span>
                    </span>
                    <span className="font-mono tabular-nums shrink-0 font-semibold">
                      {formatMoney(c.total, cur)} · {c.pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${c.category === FOOD_MASHAM_CATEGORY ? 'bg-emerald-600' : 'bg-teal-700'}`}
                      style={{width: `${Math.max(2, Math.min(100, c.pct))}%`}}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {lang === 'ur' ? 'زیادہ خرچ والی اشیاء (ماہانہ)' : 'Top Expense Items This Month'}
              </h4>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-56 overflow-y-auto">
                {monthSummary.topItems.map((it) => (
                  <div key={`${it.label}_${it.category}`} className="py-1.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-medium truncate block">{it.label}</span>
                      <span className="text-[10px] text-slate-400">
                        {it.count}× · {getExpenseCategoryLabel(it.category, lang)}
                      </span>
                    </div>
                    <span className="font-mono font-semibold tabular-nums shrink-0">{formatMoney(it.total, cur)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 p-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <UtensilsCrossed className="w-3.5 h-3.5" />
                  {lang === 'ur' ? 'کھانا / مشام الگ حساب' : 'Food / Masham Breakdown'}
                </h4>
                <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatMoney(monthSummary.mashamTotal, cur)}
                </span>
              </div>
              {monthSummary.mashamItems.length === 0 ? (
                <p className="text-[11px] text-emerald-900/60 dark:text-emerald-200/60">
                  {lang === 'ur'
                    ? 'اس مہینے کھانے / مشام (سبزی، پیاز، گوشت، آلو، مرچ، سلاد) کا کوئی اندراج نہیں۔'
                    : 'No Food / Masham items (sabzi, pyaz, pataty, mirch, salad, gosht) this month.'}
                </p>
              ) : (
                <div className="divide-y divide-emerald-200/60 dark:divide-emerald-900/60 text-xs max-h-48 overflow-y-auto">
                  {monthSummary.mashamItems.map((it) => (
                    <div key={it.label} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {it.label} <span className="text-[10px] text-emerald-700/70 dark:text-emerald-300/70">({it.count}×)</span>
                      </span>
                      <span className="font-mono font-semibold tabular-nums shrink-0">{formatMoney(it.total, cur)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          {([
            ['all', lang === 'ur' ? 'سب' : 'All'],
            ['shop', lang === 'ur' ? 'دکان' : 'Shop'],
            ['masham', lang === 'ur' ? 'کھانا / مشام' : 'Food / Masham'],
            ['extra', lang === 'ur' ? 'اضافی / تنخواہ' : 'Extra / Salary'],
          ] as const).map(([sc, label]) => (
            <button key={sc} type="button" onClick={() => setFilterScope(sc)} className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${filterScope === sc ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}>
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
              filtered.map((e) => {
                const isMasham =
                  e.category === FOOD_MASHAM_CATEGORY ||
                  detectSmartExpenseCategory(`${e.title} ${e.note}`).category === FOOD_MASHAM_CATEGORY;
                const isEditing = editingId === e.id;
                if (isEditing) {
                  return (
                    <tr key={e.id} className="bg-teal-50/40 dark:bg-teal-950/20">
                      <td className="px-2 py-2">
                        <input type="date" value={editDate} onChange={(ev) => setEditDate(ev.target.value)} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-mono" />
                      </td>
                      <td className="px-2 py-2">
                        <select value={editScope} onChange={(ev) => setEditScope(ev.target.value as 'shop' | 'extra')} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs">
                          <option value="shop">{lang === 'ur' ? 'دکان' : 'Shop'}</option>
                          <option value="extra">{lang === 'ur' ? 'اضافی' : 'Extra'}</option>
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <select value={editCategory} onChange={(ev) => setEditCategory(ev.target.value)} className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs">
                          {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{getExpenseCategoryLabel(c, lang)}</option>)}
                        </select>
                      </td>
                      <td className="px-2 py-2" colSpan={2}>
                        <div className="flex flex-col sm:flex-row gap-1.5">
                          <input type="text" value={editTitle} onChange={(ev) => setEditTitle(ev.target.value)} placeholder={lang === 'ur' ? 'عنوان' : 'Title'} className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs" />
                          <input type="text" value={editNote} onChange={(ev) => setEditNote(ev.target.value)} placeholder={lang === 'ur' ? 'نوٹ' : 'Note'} className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs" />
                        </div>
                      </td>
                      <td className="px-2 py-2">
                        <MathInput value={editAmount} onChange={setEditAmount} prefix={cur} />
                      </td>
                      <td className="no-print px-2 py-2 text-end whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (!editTitle.trim() || editAmount <= 0) {
                                notify(lang === 'ur' ? 'عنوان اور صفر سے بڑی رقم درج کریں' : 'Enter title and amount > 0', 'error');
                                return;
                              }
                              updateExpense(e.id, {date: editDate, scope: editScope, category: editCategory, title: editTitle.trim(), note: editNote.trim(), amount: editAmount});
                              setEditingId(null);
                            }}
                            className="rounded bg-teal-700 p-1.5 text-white hover:bg-teal-800"
                            aria-label="Save expense"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded border border-slate-300 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300"
                            aria-label="Cancel edit"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }
                return (
                  <tr key={e.id}>
                    <td className="px-4 py-2.5 font-mono text-xs">
                      <button
                        type="button"
                        onClick={() => navigateTo('roznamcha', {date: e.date})}
                        title={lang === 'ur' ? 'اس دن کا روزنامچہ کھولیں' : 'Open Cashbook for this date'}
                        className="hover:text-teal-700 dark:hover:text-teal-400 underline decoration-dotted underline-offset-2"
                      >
                        {e.date}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-xs font-medium">{e.scope === 'extra' ? (lang === 'ur' ? 'اضافی / تنخواہ' : 'Extra / Salary') : (lang === 'ur' ? 'دکان' : 'Shop')}</td>
                    <td className={`px-4 py-2.5 text-xs font-medium ${isMasham ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
                      {getExpenseCategoryLabel(e.category, lang)}
                    </td>
                    <td className="px-4 py-2.5">{e.title}{e.note ? ` · ${e.note}` : ''}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                      <span className="font-medium text-slate-700 dark:text-slate-300">{e.actor || '—'}</span>
                      {e.deviceName ? ` · ${e.deviceName}` : ''}
                    </td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums font-semibold">{formatMoney(e.amount, cur)}</td>
                    <td className="no-print px-4 py-2.5 text-end whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(e.id);
                            setEditDate(e.date);
                            setEditScope(e.scope);
                            setEditCategory(e.category);
                            setEditTitle(e.title);
                            setEditNote(e.note || '');
                            setEditAmount(e.amount);
                          }}
                          className="text-teal-700 dark:text-teal-400 hover:opacity-80"
                          aria-label="Edit expense"
                          title={lang === 'ur' ? 'ترمیم کریں' : 'Edit'}
                        >
                          <Pencil className="w-3.5 h-3.5 inline" />
                        </button>
                        <button type="button" onClick={() => softDelete('expense', e.id)} className="text-rose-600 hover:opacity-80" aria-label="Delete expense" title={lang === 'ur' ? 'حذف کریں' : 'Delete'}>
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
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
