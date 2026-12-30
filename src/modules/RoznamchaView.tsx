import React, {useEffect, useMemo, useState} from 'react';
import {Download, Printer, Link2, Plus, Trash2, Sparkles, UtensilsCrossed, TrendingUp} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {APP_BRAND} from '../config/branding';
import {MathInput} from '../components/MathInput';
import {SortBar, sortItems, type SortOption} from '../components/SortBar';
import {formatMoney} from '../utils/mathEval';
import {exportToExcel, todayIso, triggerPrint} from '../utils/export';
import {
  EXPENSE_CATEGORIES,
  FOOD_MASHAM_CATEGORY,
  computeMonthlyExpenseSummary,
  detectSmartExpenseCategory,
  getExpenseCategoryLabel,
} from '../utils/expenseSmart';

export const RoznamchaView: React.FC = () => {
  const {
    data,
    activeBusiness,
    saveRoznamchaDay,
    addExpense,
    softDelete,
    notify,
    settings,
    navFocus,
    navigateTo,
    clearNavFocus,
  } = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;

  const [date, setDate] = useState(todayIso());
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [search, setSearch] = useState('');
  const existing = data.roznamcha.find((r) => r.date === date);
  const dayExpenses = useMemo(
    () => data.expenses.filter((e) => e.date === date),
    [data.expenses, date],
  );
  const autoShopExp = useMemo(
    () => dayExpenses.filter((e) => e.scope === 'shop').reduce((s, e) => s + e.amount, 0),
    [dayExpenses],
  );
  const autoExtraExp = useMemo(
    () => dayExpenses.filter((e) => e.scope === 'extra').reduce((s, e) => s + e.amount, 0),
    [dayExpenses],
  );
  const dayMashamExp = useMemo(
    () =>
      dayExpenses
        .filter(
          (e) =>
            e.category === FOOD_MASHAM_CATEGORY ||
            detectSmartExpenseCategory(`${e.title} ${e.note}`).category === FOOD_MASHAM_CATEGORY,
        )
        .reduce((s, e) => s + e.amount, 0),
    [dayExpenses],
  );

  const [openingBalance, setOpeningBalance] = useState(existing?.openingBalance ?? 0);
  const [endingBalance, setEndingBalance] = useState(existing?.endingBalance ?? 0);
  const [pocketMorning, setPocketMorning] = useState(existing?.pocketMorning ?? 0);
  const [pocketNight, setPocketNight] = useState(existing?.pocketNight ?? 0);
  const [cashToBank, setCashToBank] = useState(existing?.cashToBank ?? 0);
  const [otherOutflow, setOtherOutflow] = useState(existing?.otherOutflow ?? 0);
  const [shopExpenses, setShopExpenses] = useState(existing?.shopExpenses ?? autoShopExp);
  const [extraExpenses, setExtraExpenses] = useState(existing?.extraExpenses ?? autoExtraExp);
  const [note, setNote] = useState(existing?.note ?? '');

  // Quick daily expense composer inside Roznamcha (with Smart Food/Masham auto-detection)
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState(0);
  const [expCategory, setExpCategory] = useState<string>(FOOD_MASHAM_CATEGORY);
  const [expManualCat, setExpManualCat] = useState(false);
  const [expScope, setExpScope] = useState<'shop' | 'extra'>('shop');
  const [expAutoSync, setExpAutoSync] = useState(true);

  const smartMatch = useMemo(() => detectSmartExpenseCategory(expTitle), [expTitle]);
  useEffect(() => {
    if (!expManualCat && smartMatch.isAutoDetected) {
      setExpCategory(smartMatch.category);
      if (smartMatch.scopeHint) setExpScope(smartMatch.scopeHint);
    }
  }, [smartMatch, expManualCat]);

  const monthKey = date.slice(0, 7);
  const monthSummary = useMemo(
    () => computeMonthlyExpenseSummary(data.expenses, monthKey),
    [data.expenses, monthKey],
  );

  // Consume deep-link focus date from Khata, Expenses, Diary, Purchases, or CashBank
  useEffect(() => {
    if (!navFocus) return;
    if (navFocus.date) {
      loadDate(navFocus.date);
    }
    clearNavFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navFocus, clearNavFocus]);

  // Keep form synced when backup JSON is imported or date changes
  useEffect(() => {
    const found = data.roznamcha.find((r) => r.date === date);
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
    }
  }, [data.roznamcha, date]);

  const safeNum = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  const latestSavedDate = useMemo(() => {
    if (data.roznamcha.length === 0) return null;
    return [...data.roznamcha].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0]?.date || null;
  }, [data.roznamcha]);

  const sortedHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? data.roznamcha.filter((r) => `${r.date || ''} ${r.note || ''} ${r.calculatedSale ?? 0}`.toLowerCase().includes(q))
      : data.roznamcha;
    return sortItems(list, sortBy, {
      date: (r) => r.date || '',
      amount: (r) => safeNum(r.calculatedSale),
      name: (r) => r.note || r.date || '',
    });
  }, [data.roznamcha, search, sortBy]);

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

  const handleAddDailyExpense = () => {
    if (!expTitle.trim() || expAmount <= 0) {
      notify(lang === 'ur' ? 'خرچے کا نام اور صفر سے بڑی رقم درج کریں' : 'Enter expense title and amount > 0', 'error');
      return;
    }
    const finalCategory = expManualCat
      ? expCategory
      : smartMatch.isAutoDetected
        ? smartMatch.category
        : expCategory;

    addExpense({
      category: finalCategory,
      scope: expScope,
      title: expTitle.trim(),
      amount: expAmount,
      date,
      note: '',
    });

    if (expAutoSync) {
      if (expScope === 'extra') setExtraExpenses((v) => Math.round((v + expAmount) * 100) / 100);
      else setShopExpenses((v) => Math.round((v + expAmount) * 100) / 100);
    }

    setExpTitle('');
    setExpAmount(0);
    setExpManualCat(false);
    setExpScope('shop');
  };

  return (
    <div className="space-y-4">
      <div className="print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            {activeBusiness.logoDataUrl && (
              <img
                src={activeBusiness.logoDataUrl}
                alt={activeBusiness.name}
                className="w-10 h-10 rounded-lg object-contain border border-slate-200 bg-white p-0.5 shrink-0"
              />
            )}
            <div>
              <h3 className="text-base font-bold">
                {activeBusiness.name} — {lang === 'ur' ? 'روزنامچہ (یومیہ کیش بک)' : 'Daily Cashbook'}
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                {lang === 'ur'
                  ? 'فروخت = اختتامی − ابتدائی + کل اخراجات − اضافی اخراجات'
                  : 'Sale = Ending − Starting + Total Outflow − Extra Expenses'}
              </p>
            </div>
          </div>
          <div className="no-print flex flex-wrap items-center gap-2">
            <input type="date" value={date} onChange={(e) => loadDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-mono" />
            {!existing && latestSavedDate && latestSavedDate !== date && (
              <button
                type="button"
                onClick={() => loadDate(latestSavedDate)}
                className="rounded-lg border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 px-3 py-1.5 text-xs font-medium"
              >
                {lang === 'ur' ? `آخری ریکارڈ: ${latestSavedDate}` : `Latest: ${latestSavedDate}`}
              </button>
            )}
            <button type="button" onClick={() => {setShopExpenses(autoShopExp); setExtraExpenses(autoExtraExp);}} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium">
              {lang === 'ur' ? 'آج کے اخراجات لائیں' : 'Sync Day Expenses'}
            </button>
            <button type="button" onClick={() => triggerPrint(`${activeBusiness.name}_Roznamcha_${date}`)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium">
              <Printer className="w-3.5 h-3.5" /> {lang === 'ur' ? 'پرنٹ / پی ڈی ایف' : 'Print / PDF'}
            </button>
            <button
              type="button"
              onClick={() =>
                exportToExcel(`${activeBusiness.name}_Cashbook_${todayIso()}.xlsx`, [
                  {name: 'Cashbook', rows: data.roznamcha.map((r) => ({Date: r.date, Opening: r.openingBalance, Ending: r.endingBalance, PocketMorning: r.pocketMorning, PocketNight: r.pocketNight, CashToBank: r.cashToBank, OtherOutflow: r.otherOutflow, ShopExpenses: r.shopExpenses, ExtraExpenses: r.extraExpenses, CalculatedSale: r.calculatedSale, Note: r.note}))},
                  {name: 'Monthly_Breakdown', rows: monthSummary.byCategory.map((c) => ({Month: monthKey, Category: c.category, Count: c.count, Total: c.total, SharePct: c.pct}))},
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" /> {lang === 'ur' ? 'ایکسل' : 'Excel'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <MathInput label={lang === 'ur' ? 'ابتدائی بیلنس' : 'Opening Balance'} value={openingBalance} onChange={setOpeningBalance} prefix={cur} />
          <MathInput label={lang === 'ur' ? 'اختتامی بیلنس' : 'Ending Balance'} value={endingBalance} onChange={setEndingBalance} prefix={cur} />
          <MathInput label={lang === 'ur' ? 'صبح جیب کی رقم' : 'Pocket Morning'} value={pocketMorning} onChange={setPocketMorning} prefix={cur} />
          <MathInput label={lang === 'ur' ? 'رات جیب کی رقم' : 'Pocket Night (Outflow)'} value={pocketNight} onChange={setPocketNight} prefix={cur} />
          <MathInput label={lang === 'ur' ? 'بینک میں جمع رقم' : 'Cash Deposited to Bank'} value={cashToBank} onChange={setCashToBank} prefix={cur} />
          <MathInput label={lang === 'ur' ? 'دیگر اخراجات / ادائیگی' : 'Other Outflow'} value={otherOutflow} onChange={setOtherOutflow} prefix={cur} />
          <MathInput label={lang === 'ur' ? 'دکان کے اخراجات' : 'Shop Expenses'} value={shopExpenses} onChange={setShopExpenses} prefix={cur} />
          <MathInput label={lang === 'ur' ? 'اضافی / تنخواہ (فروخت سے الگ)' : 'Extra / Salary Expenses'} value={extraExpenses} onChange={setExtraExpenses} prefix={cur} />
        </div>

        {/* Daily Smart Expenses inside Cashbook / Roznamcha */}
        <div className="no-print rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
                <UtensilsCrossed className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                {lang === 'ur'
                  ? `اس دن کے تفصیلی اخراجات (${date}) — سمارٹ کھانا / مشام شناخت`
                  : `Daily Itemized Expenses (${date}) — Smart Food / Masham Detection`}
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {lang === 'ur'
                  ? 'سبزی، پیاز، آلو، مرچ، سلاد، گوشت وغیرہ لکھتے ہی یہ خود بخود "کھانا / مشام" میں الگ شمار ہوگا۔'
                  : 'Typing items like sabzi, pyaz, pataty, mirch, salad, or gosht auto-tags them under Food / Masham for monthly tracking.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                {lang === 'ur' ? 'کھانا / مشام:' : 'Food/Masham:'} {formatMoney(dayMashamExp, cur)}
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                {lang === 'ur' ? 'کل دن:' : 'Day Total:'} {formatMoney(autoShopExp + autoExtraExp, cur)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
            <div className="sm:col-span-4 space-y-1">
              <input
                type="text"
                value={expTitle}
                onChange={(e) => {
                  setExpTitle(e.target.value);
                  if (!e.target.value.trim()) setExpManualCat(false);
                }}
                placeholder={lang === 'ur' ? 'مثلاً سبزی، پیاز، گوشت، چائے، بل...' : 'e.g. Sabzi, Pyaz, Gosht, Tea, Bill...'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
              />
              {expTitle.trim() && smartMatch.isAutoDetected && (
                <p className="text-[10px] text-teal-700 dark:text-teal-400 flex items-center gap-1">
                  <Sparkles className="w-3 h-3 shrink-0" />
                  {lang === 'ur'
                    ? `سمارٹ شناخت: ${getExpenseCategoryLabel(smartMatch.category, lang)} (${smartMatch.matchedKeyword})`
                    : `Auto-detected: ${getExpenseCategoryLabel(smartMatch.category, lang)} (${smartMatch.matchedKeyword})`}
                </p>
              )}
            </div>
            <div className="sm:col-span-2">
              <MathInput
                value={expAmount}
                onChange={setExpAmount}
                prefix={cur}
                placeholder={lang === 'ur' ? 'رقم' : 'Amount'}
              />
            </div>
            <div className="sm:col-span-3">
              <select
                value={expCategory}
                onChange={(e) => {
                  setExpCategory(e.target.value);
                  setExpManualCat(true);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{getExpenseCategoryLabel(c, lang)}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <select
                value={expScope}
                onChange={(e) => setExpScope(e.target.value as 'shop' | 'extra')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              >
                <option value="shop">{lang === 'ur' ? 'دکان' : 'Shop'}</option>
                <option value="extra">{lang === 'ur' ? 'اضافی / تنخواہ' : 'Extra / Salary'}</option>
              </select>
            </div>
            <button
              type="button"
              onClick={handleAddDailyExpense}
              className="sm:col-span-1 inline-flex items-center justify-center gap-1 rounded-lg bg-teal-700 hover:bg-teal-800 px-2.5 py-1.5 text-xs font-semibold text-white"
              title={lang === 'ur' ? 'خرچہ شامل کریں' : 'Add expense'}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={expAutoSync}
              onChange={(e) => setExpAutoSync(e.target.checked)}
              className="accent-teal-700"
            />
            <span>
              {lang === 'ur'
                ? 'شامل کرتے ہی اوپر دکان / اضافی اخراجات کے ٹوٹل میں خود جمع کریں'
                : 'Auto-add to Cashbook Shop / Extra Expenses total above'}
            </span>
          </label>

          {dayExpenses.length > 0 && (
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {dayExpenses.map((e) => {
                const isMasham =
                  e.category === FOOD_MASHAM_CATEGORY ||
                  detectSmartExpenseCategory(`${e.title} ${e.note}`).category === FOOD_MASHAM_CATEGORY;
                return (
                  <div key={e.id} className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-medium truncate">{e.title}</span>
                      <span className={`text-[10px] font-semibold ${isMasham ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
                        {getExpenseCategoryLabel(e.category, lang)}
                      </span>
                      {e.scope === 'extra' && (
                        <span className="text-[10px] text-amber-600 dark:text-amber-400">
                          {lang === 'ur' ? 'اضافی' : 'Extra'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono tabular-nums font-semibold">{formatMoney(e.amount, cur)}</span>
                      <button
                        type="button"
                        onClick={() => softDelete('expense', e.id)}
                        className="text-rose-600 hover:opacity-80"
                        aria-label="Delete expense"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5 text-xs text-slate-600 dark:text-slate-300 font-mono">
            <p>
              {lang === 'ur'
                ? `کل اخراجات: ${formatMoney(totalOutflow, cur)} (بشمول اضافی ${formatMoney(extraExpenses, cur)})`
                : `Total Outflow: ${formatMoney(totalOutflow, cur)} (incl. Extra ${formatMoney(extraExpenses, cur)})`}
            </p>
            <p>{lang === 'ur' ? 'حساب' : 'Formula'}: {endingBalance} − {openingBalance} + {totalOutflow} − {extraExpenses}</p>
          </div>
          <div className="text-end">
            <p className="text-xs font-medium text-teal-800 dark:text-teal-300">{lang === 'ur' ? 'کل یومیہ فروخت' : 'Calculated Daily Sale'}</p>
            <p className="text-3xl font-bold font-mono tabular-nums text-teal-900 dark:text-teal-100">{formatMoney(calculatedSale, cur)}</p>
          </div>
        </div>

        <div className="no-print flex flex-col sm:flex-row gap-3">
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder={lang === 'ur' ? 'آج کا اختتامی نوٹ...' : 'Closing note for this day...'} className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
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
            {lang === 'ur' ? 'روزنامچہ محفوظ کریں' : 'Save Cashbook'}
          </button>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <span className="text-slate-500">{lang === 'ur' ? `اس تاریخ کے لنکس (${date}):` : `Linked records for ${date}:`}</span>
          <button
            type="button"
            onClick={() => navigateTo('expenses', {date})}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Link2 className="w-3 h-3 text-teal-700 dark:text-teal-400" />
            {lang === 'ur' ? 'اخراجات' : 'Expenses'} ({dayExpenses.length})
          </button>
          <button
            type="button"
            onClick={() => navigateTo('purchases', {date})}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Link2 className="w-3 h-3 text-teal-700 dark:text-teal-400" />
            {lang === 'ur' ? 'خریداری' : 'Purchases'} ({data.purchases.filter((p) => p.date === date).length})
          </button>
          <button
            type="button"
            onClick={() => navigateTo('diary', {date})}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Link2 className="w-3 h-3 text-teal-700 dark:text-teal-400" />
            {lang === 'ur' ? 'ڈائری' : 'Diary'} ({data.diary.filter((d) => d.date === date).length})
          </button>
        </div>

        <div className="print-only pt-2 border-t border-slate-200 text-[10px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <img
              src={APP_BRAND.logoUrl}
              alt={APP_BRAND.name}
              className="w-4 h-4 rounded object-contain inline-block"
            />
            {lang === 'ur' ? 'تیار کردہ:' : 'Powered by'} <strong>{APP_BRAND.name}</strong> · {date}
          </span>
        </div>
      </div>

      {/* Compact Monthly Top Expense Breakdown right inside Cashbook */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            {lang === 'ur'
              ? `ماہانہ اخراجات کا جائزہ (${monthKey}) — کس چیز پر زیادہ خرچہ؟`
              : `Monthly Expense Breakdown (${monthKey}) — Top Spending`}
          </h4>
          <button
            type="button"
            onClick={() => navigateTo('expenses', {search: monthKey})}
            className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
          >
            {lang === 'ur' ? 'مکمل تفصیل دیکھیں ←' : 'Open Full Breakdown →'}
          </button>
        </div>
        {monthSummary.entryCount === 0 ? (
          <p className="text-xs text-slate-500">
            {lang === 'ur'
              ? 'اس مہینے کے تفصیلی اخراجات ابھی درج نہیں ہیں۔ اوپر "اس دن کے تفصیلی اخراجات" سے اندراج شروع کریں یا JSON بیک اپ اپ لوڈ کریں۔'
              : 'No itemized expenses recorded for this month yet. Add daily expenses above or import your backup JSON.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500">{lang === 'ur' ? 'کھانا / مشام (ماہانہ)' : 'Food / Masham (Monthly)'}</span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatMoney(monthSummary.mashamTotal, cur)}
                </span>
              </div>
              {monthSummary.byCategory.slice(0, 5).map((c) => (
                <div key={c.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="truncate font-medium">
                      {getExpenseCategoryLabel(c.category, lang)}{' '}
                      <span className="text-slate-400 font-mono">({c.count}×)</span>
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      {formatMoney(c.total, cur)} · {c.pct}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${c.category === FOOD_MASHAM_CATEGORY ? 'bg-emerald-600' : 'bg-teal-700'}`}
                      style={{width: `${Math.max(2, Math.min(100, c.pct))}%`}}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-500">
                {lang === 'ur' ? 'سب سے زیادہ خرچ ہونے والی اشیاء' : 'Most Expensive Items This Month'}
              </p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {monthSummary.topItems.slice(0, 5).map((it) => (
                  <div key={it.label} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="truncate">
                      {it.label}{' '}
                      <span className="text-[11px] text-slate-400">({it.count}× · {getExpenseCategoryLabel(it.category, lang)})</span>
                    </span>
                    <span className="font-mono font-semibold tabular-nums shrink-0">{formatMoney(it.total, cur)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">
          {lang === 'ur' ? `روزنامچہ ریکارڈ (${sortedHistory.length}/${data.roznamcha.length})` : `Cashbook History (${sortedHistory.length}/${data.roznamcha.length})`}
        </span>
        <SortBar
          value={sortBy}
          onChange={setSortBy}
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder={lang === 'ur' ? 'تاریخ یا نوٹ تلاش کریں...' : 'Search date, note, sale...'}
          lang={lang}
          labels={{
            amountDesc: lang === 'ur' ? 'زیادہ فروخت پہلے' : 'Highest Sale',
            amountAsc: lang === 'ur' ? 'کم فروخت پہلے' : 'Lowest Sale',
          }}
        />
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'تاریخ' : 'Date'}</th>
              <th className="px-4 py-3 text-end font-medium">{lang === 'ur' ? 'ابتدائی' : 'Opening'}</th>
              <th className="px-4 py-3 text-end font-medium">{lang === 'ur' ? 'اختتامی' : 'Ending'}</th>
              <th className="px-4 py-3 text-end font-medium">{lang === 'ur' ? 'دکان خرچہ' : 'Shop Exp'}</th>
              <th className="px-4 py-3 text-end font-medium">{lang === 'ur' ? 'اضافی / تنخواہ' : 'Extra/Salary'}</th>
              <th className="px-4 py-3 text-end font-medium">{lang === 'ur' ? 'فروخت' : 'Sale'}</th>
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'صارف / آلہ' : 'User / Device'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {sortedHistory.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">{lang === 'ur' ? 'کوئی محفوظ روزنامچہ نہیں ملا۔' : 'No saved cashbook days found.'}</td></tr>
            ) : (
              sortedHistory.map((r) => (
                <tr key={r.id || r.date} onClick={() => loadDate(r.date)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5">
                    <div className="font-mono text-xs">{r.date}</div>
                    {r.note && (
                      <div className="text-[11px] text-slate-500 max-w-[220px] truncate" title={r.note}>
                        {r.note}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(safeNum(r.openingBalance), cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(safeNum(r.endingBalance), cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(safeNum(r.shopExpenses), cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums text-amber-600">{formatMoney(safeNum(r.extraExpenses), cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums font-bold text-teal-700 dark:text-teal-400">{formatMoney(safeNum(r.calculatedSale), cur)}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                    {r.actor || r.deviceName ? (
                      <>
                        <span className="font-medium text-slate-700 dark:text-slate-300">{r.actor || '—'}</span>
                        {r.deviceName ? ` · ${r.deviceName}` : ''}
                      </>
                    ) : '—'}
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
