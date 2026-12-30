import React, {useMemo, useState} from 'react';
import {Download, Plus, Printer, ArrowLeftRight} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import {SortBar, sortItems, type SortOption} from '../components/SortBar';
import {PrintBrandHeader, PrintBrandFooter} from '../components/PrintBrandHeader';
import {formatMoney} from '../utils/mathEval';
import {exportToExcel, todayIso, triggerPrint} from '../utils/export';

export const CashBankView: React.FC = () => {
  const {data, activeBusiness, upsertAccount, recordCashTransaction, settings, permissions, navigateTo} = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;

  const [newAccName, setNewAccName] = useState('');
  const [newAccKind, setNewAccKind] = useState<'cash' | 'bank' | 'wallet'>('bank');
  const [newAccNum, setNewAccNum] = useState('');
  const [newAccBal, setNewAccBal] = useState(0);

  const [txType, setTxType] = useState<'deposit' | 'withdrawal' | 'transfer'>('deposit');
  const [fromId, setFromId] = useState(data.accounts[0]?.id || '');
  const [toId, setToId] = useState(data.accounts[1]?.id || data.accounts[0]?.id || '');
  const [txAmt, setTxAmt] = useState(0);
  const [txDate, setTxDate] = useState(todayIso());
  const [txNote, setTxNote] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [search, setSearch] = useState('');

  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? data.cashTransactions.filter((tx) => `${tx.date} ${tx.type} ${tx.note || ''} ${tx.actor} ${tx.amount}`.toLowerCase().includes(q))
      : data.cashTransactions;
    return sortItems(list, sortBy, {
      amount: (tx) => tx.amount,
      date: (tx) => tx.date,
      name: (tx) => tx.note || tx.type,
    });
  }, [data.cashTransactions, search, sortBy]);

  const totalBalance = data.accounts.reduce((s, a) => s + a.balance, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-teal-700/30 bg-teal-50/60 dark:bg-teal-950/40 p-4">
          <p className="text-xs font-medium text-teal-800 dark:text-teal-300">{lang === 'ur' ? 'کل نقد و بینک بیلنس' : 'Total Liquid Balance'}</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-teal-900 dark:text-teal-100">{formatMoney(totalBalance, cur)}</p>
        </div>
        {data.accounts.map((a) => (
          <div key={a.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide">
              {lang === 'ur' ? (a.kind === 'cash' ? 'نقد' : a.kind === 'bank' ? 'بینک' : 'والٹ') : a.kind} · {a.accountNumber || '—'}
            </p>
            <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">{a.name}</p>
            <p className="mt-1.5 text-xl font-bold font-mono tabular-nums">{formatMoney(a.balance, cur)}</p>
          </div>
        ))}
      </div>

      <div className="no-print grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-teal-700" />
            {lang === 'ur' ? 'جمع / نکلوانا / منتقلی درج کریں' : 'Record Deposit / Withdrawal / Transfer'}
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <select value={txType} onChange={(e) => setTxType(e.target.value as typeof txType)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="deposit">{lang === 'ur' ? 'جمع (+)' : 'Deposit (+)'}</option>
              <option value="withdrawal">{lang === 'ur' ? 'نکلوانا (-)' : 'Withdrawal (-)'}</option>
              <option value="transfer">{lang === 'ur' ? 'اکاؤنٹ سے اکاؤنٹ منتقلی' : 'Transfer Between Accounts'}</option>
            </select>
            <input type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          {(txType === 'withdrawal' || txType === 'transfer') && (
            <select value={fromId} onChange={(e) => setFromId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {data.accounts.map((a) => <option key={a.id} value={a.id}>{lang === 'ur' ? `از: ${a.name}` : `From: ${a.name}`}</option>)}
            </select>
          )}
          {(txType === 'deposit' || txType === 'transfer') && (
            <select value={toId} onChange={(e) => setToId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {data.accounts.map((a) => <option key={a.id} value={a.id}>{lang === 'ur' ? `بنام: ${a.name}` : `To: ${a.name}`}</option>)}
            </select>
          )}
          <MathInput label={lang === 'ur' ? 'رقم' : 'Amount'} value={txAmt} onChange={setTxAmt} prefix={cur} />
          <input type="text" value={txNote} onChange={(e) => setTxNote(e.target.value)} placeholder={lang === 'ur' ? 'حوالہ / تفصیل' : 'Reference / Note'} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <button
            type="button"
            onClick={() => {
              if (txAmt <= 0) return;
              recordCashTransaction({type: txType, fromAccountId: fromId, toAccountId: toId, amount: txAmt, date: txDate, note: txNote});
              setTxAmt(0);
              setTxNote('');
            }}
            className="w-full rounded-lg bg-teal-700 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            {lang === 'ur' ? 'محفوظ کریں' : 'Save Transaction'}
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Plus className="w-4 h-4 text-teal-700" />
            {lang === 'ur' ? 'نیا کیش / بینک اکاؤنٹ شامل کریں' : 'Add Cash / Bank Account'}
          </h3>
          <input type="text" value={newAccName} onChange={(e) => setNewAccName(e.target.value)} placeholder={lang === 'ur' ? 'اکاؤنٹ نام (مثلاً میزان بینک)' : 'Account Name (e.g. Meezan Bank)'} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-2">
            <select value={newAccKind} onChange={(e) => setNewAccKind(e.target.value as typeof newAccKind)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="cash">{lang === 'ur' ? 'نقد' : 'Cash'}</option>
              <option value="bank">{lang === 'ur' ? 'بینک' : 'Bank'}</option>
              <option value="wallet">{lang === 'ur' ? 'موبائل والٹ' : 'Mobile Wallet'}</option>
            </select>
            <input type="text" value={newAccNum} onChange={(e) => setNewAccNum(e.target.value)} placeholder={lang === 'ur' ? 'اکاؤنٹ نمبر' : 'Account # / IBAN'} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
          </div>
          <MathInput label={lang === 'ur' ? 'ابتدائی بیلنس' : 'Opening Balance'} value={newAccBal} onChange={setNewAccBal} prefix={cur} />
          <button
            type="button"
            onClick={() => {
              if (!newAccName.trim()) return;
              upsertAccount({name: newAccName.trim(), kind: newAccKind, accountNumber: newAccNum, balance: newAccBal});
              setNewAccName('');
              setNewAccNum('');
              setNewAccBal(0);
            }}
            className="w-full rounded-lg bg-slate-900 dark:bg-teal-700 py-2 text-sm font-medium text-white"
          >
            {lang === 'ur' ? 'اکاؤنٹ شامل کریں' : 'Add Account'}
          </button>
        </div>
      </div>

      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">
          {lang === 'ur' ? `کیش و بینک ٹرانزیکشنز (${filteredTx.length}/${data.cashTransactions.length})` : `Transactions (${filteredTx.length}/${data.cashTransactions.length})`}
        </span>
        <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
          <SortBar
            value={sortBy}
            onChange={setSortBy}
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder={lang === 'ur' ? 'نوٹ، قسم یا تاریخ تلاش کریں...' : 'Search note, type, date...'}
            lang={lang}
          />
          {permissions.canExportData && (
            <>
              <button
                type="button"
                onClick={() =>
                  exportToExcel(`${activeBusiness.name}_CashBank_${todayIso()}.xlsx`, [
                    {
                      name: 'Accounts',
                      rows: data.accounts.map((a) => ({
                        Name: a.name,
                        Type: a.kind,
                        AccountNumber: a.accountNumber,
                        Balance: a.balance,
                      })),
                    },
                    {
                      name: 'Transactions',
                      rows: filteredTx.map((tx) => ({
                        Date: tx.date,
                        Type: tx.type,
                        Amount: tx.amount,
                        Note: tx.note,
                        User: tx.actor,
                        Device: tx.deviceName,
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
                onClick={() => triggerPrint(`${activeBusiness.name}_CashBank_${todayIso()}`)}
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
            title={lang === 'ur' ? 'کیش اور بینک اسٹیٹمنٹ' : 'Cash & Bank Statement'}
            subtitle={`${lang === 'ur' ? 'کل بیلنس' : 'Total Balance'}: ${formatMoney(totalBalance, cur)}`}
            lang={lang}
          />
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'تاریخ' : 'Date'}</th>
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'قسم' : 'Type'}</th>
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'تفصیل' : 'Note'}</th>
              <th className="px-4 py-3 text-end font-medium">{lang === 'ur' ? 'رقم' : 'Amount'}</th>
              <th className="px-4 py-3 text-start font-medium">{lang === 'ur' ? 'اندراج کنندہ' : 'Actor'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredTx.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">{lang === 'ur' ? 'کوئی ٹرانزیکشن نہیں ملی۔' : 'No matching transactions.'}</td></tr>
            ) : (
              filteredTx.map((tx) => (
                <tr key={tx.id}>
                  <td className="px-4 py-2.5 font-mono text-xs">
                    <button
                      type="button"
                      onClick={() => navigateTo('roznamcha', {date: tx.date})}
                      className="hover:text-teal-700 dark:hover:text-teal-400 underline decoration-dotted underline-offset-2"
                    >
                      {tx.date}
                    </button>
                  </td>
                  <td className="px-4 py-2.5">
                    {lang === 'ur' ? (tx.type === 'deposit' ? 'جمع' : tx.type === 'withdrawal' ? 'نکلوانا' : 'منتقلی') : tx.type}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{tx.note || '—'}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums font-semibold">{formatMoney(tx.amount, cur)}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{tx.actor} · {tx.deviceName}</td>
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
