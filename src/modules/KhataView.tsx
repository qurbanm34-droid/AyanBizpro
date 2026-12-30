import React, {useMemo, useState} from 'react';
import {
  Plus,
  Download,
  Printer,
  MessageCircle,
  FileUp,
  Trash2,
} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import {
  buildPaymentReminderText,
  exportToExcel,
  sanitizePhoneForWhatsApp,
  todayIso,
} from '../utils/export';
import {formatMoney} from '../utils/mathEval';

export const KhataView: React.FC = () => {
  const {data, activeBusiness, upsertParty, addLedgerEntry, softDelete, notify, settings} = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;

  const [kind, setKind] = useState<'customer' | 'supplier'>('customer');
  const [selectedId, setSelectedId] = useState<string>('');
  const [showAddParty, setShowAddParty] = useState(false);
  const [newParty, setNewParty] = useState({name: '', phone: '', address: '', balance: 0, creditLimit: 0, dueDate: '', note: ''});

  const [entryType, setEntryType] = useState<'credit' | 'payment'>('payment');
  const [entryAmt, setEntryAmt] = useState(0);
  const [entryDate, setEntryDate] = useState(todayIso());
  const [entryRef, setEntryRef] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [entryBillNotes, setEntryBillNotes] = useState('');
  const [entryAccountId, setEntryAccountId] = useState(data.accounts[0]?.id || '');

  const [importing, setImporting] = useState(false);

  const parties = useMemo(() => data.parties.filter((p) => p.kind === kind), [data.parties, kind]);
  const selectedParty = useMemo(() => parties.find((p) => p.id === selectedId) || parties[0] || null, [parties, selectedId]);
  const partyEntries = useMemo(
    () => (selectedParty ? data.ledgerEntries.filter((e) => e.partyId === selectedParty.id) : []),
    [data.ledgerEntries, selectedParty],
  );

  const handleSaveParty = () => {
    if (!newParty.name.trim()) return notify('Party name is required', 'error');
    const created = upsertParty({kind, ...newParty});
    setSelectedId(created.id);
    setNewParty({name: '', phone: '', address: '', balance: 0, creditLimit: 0, dueDate: '', note: ''});
    setShowAddParty(false);
    notify(`${created.name} added`, 'success');
  };

  const handleAddEntry = () => {
    if (!selectedParty || entryAmt <= 0) return notify('Select party and enter amount > 0', 'error');
    addLedgerEntry({
      partyId: selectedParty.id,
      type: entryType,
      amount: entryAmt,
      date: entryDate,
      billRef: entryRef,
      note: entryNote || (entryType === 'payment' ? 'Payment Received/Paid' : 'Credit / Udhar Entry'),
      billNotes: entryBillNotes,
      accountId: entryType === 'payment' ? entryAccountId : undefined,
    });
    setEntryAmt(0);
    setEntryRef('');
    setEntryNote('');
    setEntryBillNotes('');
    notify('Khata entry recorded', 'success');
  };

  const handleExportExcel = () => {
    exportToExcel(`${activeBusiness.name}_Khata_${todayIso()}.xlsx`, [
      {
        name: 'Accounts',
        rows: data.parties.map((p) => ({
          Name: p.name,
          Type: p.kind,
          Phone: p.phone,
          Address: p.address,
          Balance: p.balance,
          CreditLimit: p.creditLimit,
          DueDate: p.dueDate || '',
          Note: p.note,
        })),
      },
      {
        name: 'FullUntruncatedLedger',
        rows: data.ledgerEntries.map((e) => ({
          Date: e.date,
          Party: e.partyName,
          Kind: e.partyKind,
          Type: e.type,
          Amount: e.amount,
          BalanceAfter: e.balanceAfter,
          Collector: e.collector,
          Device: e.deviceName,
          BillRef: e.billRef,
          FullNote: e.note,
          FullBillDetails: e.billNotes,
        })),
      },
    ]);
  };

  const handlePdfImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const resp = await fetch('/api/ai/parse-document', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({data: base64, mimeType: file.type || 'image/jpeg', mode: 'ledger'}),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Import failed');
      const entries = Array.isArray(json.entries) ? json.entries : [];
      let count = 0;
      for (const row of entries) {
        if (!row.partyName || !Number(row.amount)) continue;
        let match = data.parties.find((p) => p.name.toLowerCase() === String(row.partyName).toLowerCase());
        if (!match) {
          match = upsertParty({kind, name: String(row.partyName), phone: '', address: '', balance: 0, creditLimit: 0, note: 'Imported from PDF/Photo'});
        }
        addLedgerEntry({
          partyId: match.id,
          type: String(row.entryType).toLowerCase().includes('pay') ? 'payment' : 'credit',
          amount: Number(row.amount),
          date: row.date || todayIso(),
          note: String(row.note || 'Imported ledger row'),
          billNotes: json.summary || '',
        });
        count++;
      }
      notify(`Imported ${count} Khata entries`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'PDF/Photo import failed', 'error');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const reminderMessage = selectedParty
    ? buildPaymentReminderText({
        shopName: activeBusiness.name,
        partyName: selectedParty.name,
        balance: selectedParty.balance,
        currency: cur,
        dueDate: selectedParty.dueDate,
        language: lang,
      })
    : '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          <button type="button" onClick={() => {setKind('customer'); setSelectedId('');}} className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${kind === 'customer' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}>
            Customers ({data.parties.filter((p) => p.kind === 'customer').length})
          </button>
          <button type="button" onClick={() => {setKind('supplier'); setSelectedId('');}} className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${kind === 'supplier' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}>
            Suppliers ({data.parties.filter((p) => p.kind === 'supplier').length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
            <FileUp className="w-3.5 h-3.5" />
            <span>{importing ? 'Importing...' : 'PDF / Photo Import'}</span>
            <input type="file" accept="image/*,application/pdf" className="hidden" onChange={handlePdfImport} />
          </label>
          <button type="button" onClick={handleExportExcel} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
            <Printer className="w-3.5 h-3.5" /> Print / PDF
          </button>
          <button type="button" onClick={() => setShowAddParty(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white">
            <Plus className="w-3.5 h-3.5" /> Add {kind === 'customer' ? 'Customer' : 'Supplier'}
          </button>
        </div>
      </div>

      {showAddParty && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input type="text" value={newParty.name} onChange={(e) => setNewParty((p) => ({...p, name: e.target.value}))} placeholder="Name" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <input type="tel" value={newParty.phone} onChange={(e) => setNewParty((p) => ({...p, phone: e.target.value}))} placeholder="Phone (WhatsApp)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
          <input type="text" value={newParty.address} onChange={(e) => setNewParty((p) => ({...p, address: e.target.value}))} placeholder="Address" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <MathInput label="Opening Balance" value={newParty.balance} onChange={(v) => setNewParty((p) => ({...p, balance: v}))} prefix={cur} allowNegative />
          <MathInput label="Credit Limit" value={newParty.creditLimit} onChange={(v) => setNewParty((p) => ({...p, creditLimit: v}))} prefix={cur} />
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Due Date</label>
            <input type="date" value={newParty.dueDate} onChange={(e) => setNewParty((p) => ({...p, dueDate: e.target.value}))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowAddParty(false)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button>
            <button type="button" onClick={handleSaveParty} className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-medium text-white">Save Account</button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Accounts List */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {parties.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-400">No {kind} accounts yet.</p>
          ) : (
            parties.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedId(p.id)}
                className={`w-full px-4 py-3 text-start flex items-center justify-between gap-2 transition-colors ${
                  selectedParty?.id === p.id ? 'bg-teal-50 dark:bg-teal-950/50' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">{p.name}</p>
                  <p className="text-xs font-mono text-slate-500 truncate">{p.phone || 'No phone'}{p.dueDate ? ` · Due ${p.dueDate}` : ''}</p>
                </div>
                <span className={`font-mono text-sm font-bold tabular-nums shrink-0 ${p.balance > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                  {formatMoney(p.balance, cur)}
                </span>
              </button>
            ))
          )}
        </div>

        {/* Selected Account Full Untruncated Ledger */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedParty ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
              Select or add a {kind} account to view and record Khata entries.
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{selectedParty.name}</h3>
                    <p className="text-xs text-slate-500 font-mono">
                      {selectedParty.phone || 'No phone'} {selectedParty.address ? `· ${selectedParty.address}` : ''}
                    </p>
                  </div>
                  <div className="text-end">
                    <p className="text-xs text-slate-500">{kind === 'customer' ? 'Balance Receivable' : 'Balance Payable'}</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                      {formatMoney(selectedParty.balance, cur)}
                    </p>
                  </div>
                </div>

                {/* WhatsApp & SMS Reminder */}
                <div className="no-print flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <a
                    href={`https://wa.me/${sanitizePhoneForWhatsApp(selectedParty.phone)}?text=${encodeURIComponent(reminderMessage)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp Reminder
                  </a>
                  <a
                    href={`sms:${selectedParty.phone}?body=${encodeURIComponent(reminderMessage)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                  >
                    SMS Reminder
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(reminderMessage);
                      notify('Reminder copied', 'success');
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                  >
                    Copy Text
                  </button>
                  <button
                    type="button"
                    onClick={() => softDelete('party', selectedParty.id)}
                    className="ms-auto inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Move to Trash
                  </button>
                </div>

                {/* Add Entry */}
                <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <select value={entryType} onChange={(e) => setEntryType(e.target.value as 'credit' | 'payment')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                    <option value="payment">{kind === 'customer' ? 'Payment Received (-)' : 'Payment Paid (-)'}</option>
                    <option value="credit">{kind === 'customer' ? 'Udhar / Credit Given (+)' : 'Bill Payable (+)'}</option>
                  </select>
                  <MathInput value={entryAmt} onChange={setEntryAmt} prefix={cur} placeholder="Amount or 500+250" />
                  <input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
                  <select value={entryAccountId} onChange={(e) => setEntryAccountId(e.target.value)} disabled={entryType !== 'payment'} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-40">
                    {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <input type="text" value={entryRef} onChange={(e) => setEntryRef(e.target.value)} placeholder="Bill Ref #" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
                  <textarea value={entryNote} onChange={(e) => setEntryNote(e.target.value)} placeholder="Full note (never truncated in UI or PDF/Excel)" rows={2} className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
                  <textarea value={entryBillNotes} onChange={(e) => setEntryBillNotes(e.target.value)} placeholder="Extra bill notes / items" rows={2} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
                  <div className="sm:col-span-4 flex justify-end">
                    <button type="button" onClick={handleAddEntry} className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white">Save Khata Entry</button>
                  </div>
                </div>
              </div>

              {/* Full Untruncated Entries */}
              <div className="print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 font-semibold text-sm">
                  Full Ledger Statement · {selectedParty.name} ({partyEntries.length})
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {partyEntries.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-400">No ledger entries yet.</p>
                  ) : (
                    partyEntries.map((e) => (
                      <div key={e.id} className="p-4 space-y-1 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-mono text-slate-500">
                            {e.date} · {e.type === 'credit' ? 'CREDIT / UDHAR' : 'PAYMENT'} {e.billRef ? `· Ref: ${e.billRef}` : ''}
                          </div>
                          <div className="flex items-center gap-4 font-mono tabular-nums">
                            <span className={e.type === 'credit' ? 'text-amber-700 dark:text-amber-400 font-bold' : 'text-emerald-700 dark:text-emerald-400 font-bold'}>
                              {e.type === 'credit' ? '+' : '-'}{formatMoney(e.amount, cur)}
                            </span>
                            <span className="text-xs text-slate-500">Bal: {formatMoney(e.balanceAfter, cur)}</span>
                          </div>
                        </div>
                        {/* FULL UNTRUNCATED NOTE & BILL DETAILS */}
                        <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words">{e.note}</p>
                        {e.billNotes && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap break-words">
                            Bill details: {e.billNotes}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-400">Collector: {e.collector} · Device: {e.deviceName}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
