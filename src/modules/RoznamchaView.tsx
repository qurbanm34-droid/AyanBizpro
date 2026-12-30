import React, {useEffect, useMemo, useState} from 'react';
import {Download, Printer, Link2} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {APP_BRAND} from '../config/branding';
import {MathInput} from '../components/MathInput';
import {SortBar, sortItems, type SortOption} from '../components/SortBar';
import {formatMoney} from '../utils/mathEval';
import {exportToExcel, todayIso, triggerPrint} from '../utils/export';

export const RoznamchaView: React.FC = () => {
  const {data, activeBusiness, saveRoznamchaDay, settings, navFocus, navigateTo, clearNavFocus} = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;

  const [date, setDate] = useState(todayIso());
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [search, setSearch] = useState('');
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

  const sortedHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? data.roznamcha.filter((r) => `${r.date} ${r.note || ''} ${r.calculatedSale}`.toLowerCase().includes(q))
      : data.roznamcha;
    return sortItems(list, sortBy, {
      date: (r) => r.date,
      amount: (r) => r.calculatedSale,
      name: (r) => r.note || r.date,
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
            {lang === 'ur' ? 'اخراجات' : 'Expenses'} ({data.expenses.filter((e) => e.date === date).length})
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
                <tr key={r.id} onClick={() => loadDate(r.date)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5 font-mono text-xs">{r.date}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(r.openingBalance, cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(r.endingBalance, cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(r.shopExpenses, cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums text-amber-600">{formatMoney(r.extraExpenses, cur)}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums font-bold text-teal-700 dark:text-teal-400">{formatMoney(r.calculatedSale, cur)}</td>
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
