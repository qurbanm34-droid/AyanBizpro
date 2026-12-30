import React, {useState} from 'react';
import {Plus, ArrowLeftRight} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import {formatMoney} from '../utils/mathEval';
import {todayIso} from '../utils/export';

export const CashBankView: React.FC = () => {
  const {data, activeBusiness, upsertAccount, recordCashTransaction} = useERP();
  const cur = activeBusiness.currencySymbol;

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

  const totalBalance = data.accounts.reduce((s, a) => s + a.balance, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-teal-700/30 bg-teal-50/60 dark:bg-teal-950/40 p-4">
          <p className="text-xs font-medium text-teal-800 dark:text-teal-300">Total Liquid Balance</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-teal-900 dark:text-teal-100">{formatMoney(totalBalance, cur)}</p>
        </div>
        {data.accounts.map((a) => (
          <div key={a.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide">{a.kind} · {a.accountNumber || '—'}</p>
            <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">{a.name}</p>
            <p className="mt-1.5 text-xl font-bold font-mono tabular-nums">{formatMoney(a.balance, cur)}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2"><ArrowLeftRight className="w-4 h-4 text-teal-700" /> Record Deposit / Withdrawal / Transfer</h3>
          <div className="grid grid-cols-2 gap-2">
            <select value={txType} onChange={(e) => setTxType(e.target.value as typeof txType)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="deposit">Deposit (+)</option>
              <option value="withdrawal">Withdrawal (-)</option>
              <option value="transfer">Transfer Between Accounts</option>
            </select>
            <input type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          {(txType === 'withdrawal' || txType === 'transfer') && (
            <select value={fromId} onChange={(e) => setFromId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {data.accounts.map((a) => <option key={a.id} value={a.id}>From: {a.name}</option>)}
            </select>
          )}
          {(txType === 'deposit' || txType === 'transfer') && (
            <select value={toId} onChange={(e) => setToId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {data.accounts.map((a) => <option key={a.id} value={a.id}>To: {a.name}</option>)}
            </select>
          )}
          <MathInput label="Amount" value={txAmt} onChange={setTxAmt} prefix={cur} />
          <input type="text" value={txNote} onChange={(e) => setTxNote(e.target.value)} placeholder="Reference / Note" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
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
            Save Transaction
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2"><Plus className="w-4 h-4 text-teal-700" /> Add Cash / Bank Account</h3>
          <input type="text" value={newAccName} onChange={(e) => setNewAccName(e.target.value)} placeholder="Account Name (e.g. Meezan Bank / JazzCash)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-2">
            <select value={newAccKind} onChange={(e) => setNewAccKind(e.target.value as typeof newAccKind)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
              <option value="wallet">Mobile Wallet</option>
            </select>
            <input type="text" value={newAccNum} onChange={(e) => setNewAccNum(e.target.value)} placeholder="Account # / IBAN" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
          </div>
          <MathInput label="Opening Balance" value={newAccBal} onChange={setNewAccBal} prefix={cur} />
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
            Add Account
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              <th className="px-4 py-3 text-start font-medium">Date</th>
              <th className="px-4 py-3 text-start font-medium">Type</th>
              <th className="px-4 py-3 text-start font-medium">Note</th>
              <th className="px-4 py-3 text-end font-medium">Amount</th>
              <th className="px-4 py-3 text-start font-medium">Actor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.cashTransactions.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No cash or bank transactions yet.</td></tr>
            ) : (
              data.cashTransactions.map((tx) => (
                <tr key={tx.id}>
                  <td className="px-4 py-2.5 font-mono text-xs">{tx.date}</td>
                  <td className="px-4 py-2.5 capitalize">{tx.type}</td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{tx.note || '—'}</td>
                  <td className="px-4 py-2.5 text-end font-mono tabular-nums font-semibold">{formatMoney(tx.amount, cur)}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{tx.actor} · {tx.deviceName}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
