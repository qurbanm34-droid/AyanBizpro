import React, {useEffect, useMemo, useState} from 'react';
import {
  Plus,
  Download,
  Printer,
  MessageCircle,
  FileUp,
  Trash2,
  Search,
  EyeOff,
  Eye,
  Link2,
} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import {SortBar, sortItems, type SortOption} from '../components/SortBar';
import {PrintBrandHeader, PrintBrandFooter} from '../components/PrintBrandHeader';
import {
  buildPaymentReminderText,
  exportToExcel,
  sanitizePhoneForWhatsApp,
  todayIso,
  triggerPrint,
} from '../utils/export';
import {formatMoney} from '../utils/mathEval';

export const KhataView: React.FC = () => {
  const {data, activeBusiness, upsertParty, addLedgerEntry, softDelete, notify, settings, permissions, navFocus, navigateTo, clearNavFocus} = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;
  const isUr = lang === 'ur';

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
  const [partySearch, setPartySearch] = useState('');
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'receivable' | 'payable' | 'settled'>('all');
  const [hideZero, setHideZero] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ipkbizpro_khata_hide_zero') === '1';
    } catch {
      return false;
    }
  });
  const [sortBy, setSortBy] = useState<SortOption>('amount_desc');
  const [entrySort, setEntrySort] = useState<SortOption>('date_desc');
  const [entrySearch, setEntrySearch] = useState('');

  useEffect(() => {
    if (!navFocus) return;
    if (navFocus.partyId) {
      const target = data.parties.find((p) => p.id === navFocus.partyId);
      if (target) {
        setKind(target.kind);
        setSelectedId(target.id);
        setBalanceFilter('all');
        setHideZero(false);
        setPartySearch('');
      }
    } else if (navFocus.partyKind) {
      setKind(navFocus.partyKind);
    }
    if (navFocus.search) {
      setPartySearch(navFocus.search);
    }
    if (navFocus.billRef) {
      setEntrySearch(navFocus.billRef);
    }
    clearNavFocus();
  }, [navFocus, data.parties, clearNavFocus]);

  const toggleHideZero = () => {
    setHideZero((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ipkbizpro_khata_hide_zero', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Sign convention:
  // Customer: + = receivable (owed to me), - = payable (owed by me)
  // Supplier: + = payable (owed by me), - = receivable (owed to me)
  const getPartyStatus = (partyKind: 'customer' | 'supplier', balance: number) => {
    const rounded = Math.round(balance * 100) / 100;
    if (Math.abs(rounded) < 0.005) {
      return {state: 'settled' as const, amount: 0};
    }
    if (partyKind === 'customer') {
      return rounded > 0
        ? {state: 'receivable' as const, amount: rounded}
        : {state: 'payable' as const, amount: Math.abs(rounded)};
    }
    return rounded > 0
      ? {state: 'payable' as const, amount: rounded}
      : {state: 'receivable' as const, amount: Math.abs(rounded)};
  };

  // Standard ledger color convention requested by user:
  // Receivable (owed TO me / on them) -> RED (rose)
  // Payable (owed BY me / on me) -> GREEN (emerald)
  const statusColorClass = (state: 'receivable' | 'payable' | 'settled') => {
    if (state === 'receivable') return 'text-rose-600 dark:text-rose-400';
    if (state === 'payable') return 'text-emerald-700 dark:text-emerald-400';
    return 'text-slate-500 dark:text-slate-400';
  };

  const formatStatusLabel = (state: 'receivable' | 'payable' | 'settled', short = false) => {
    if (isUr) {
      if (state === 'receivable') return short ? 'وصول طلب' : 'وصول طلب (آپ کو لینا ہے)';
      if (state === 'payable') return short ? 'واجب الادا' : 'واجب الادا (آپ کو دینا ہے)';
      return short ? 'برابر' : 'حساب برابر';
    }
    if (state === 'receivable') return short ? 'Receivable' : 'Receivable (You Will Get)';
    if (state === 'payable') return short ? 'Payable' : 'Payable (You Will Give)';
    return short ? 'Settled' : 'Settled';
  };

  const overallSummary = useMemo(() => {
    let receivable = 0;
    let payable = 0;
    let receivableCount = 0;
    let payableCount = 0;
    for (const p of data.parties) {
      const st = getPartyStatus(p.kind, p.balance);
      if (st.state === 'receivable') {
        receivable += st.amount;
        receivableCount++;
      } else if (st.state === 'payable') {
        payable += st.amount;
        payableCount++;
      }
    }
    return {
      receivable: Math.round(receivable * 100) / 100,
      payable: Math.round(payable * 100) / 100,
      net: Math.round((receivable - payable) * 100) / 100,
      receivableCount,
      payableCount,
    };
  }, [data.parties]);

  const kindParties = useMemo(() => data.parties.filter((p) => p.kind === kind), [data.parties, kind]);

  const kindCounts = useMemo(() => {
    let receivable = 0;
    let payable = 0;
    let settled = 0;
    for (const p of kindParties) {
      const st = getPartyStatus(p.kind, p.balance).state;
      if (st === 'receivable') receivable++;
      else if (st === 'payable') payable++;
      else settled++;
    }
    return {all: kindParties.length, receivable, payable, settled};
  }, [kindParties]);

  const parties = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    const filtered = kindParties.filter((p) => {
      const st = getPartyStatus(p.kind, p.balance).state;
      if (balanceFilter !== 'all' && st !== balanceFilter) {
        return false;
      }
      if (hideZero && balanceFilter === 'all' && st === 'settled') {
        return false;
      }
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.phone.toLowerCase().includes(q);
    });

    return sortItems(filtered, sortBy, {
      amount: (p) => Math.abs(p.balance),
      date: (p) => p.updatedAt || p.createdAt || '',
      name: (p) => p.name,
    });
  }, [kindParties, partySearch, balanceFilter, hideZero, sortBy]);

  const selectedParty = useMemo(() => parties.find((p) => p.id === selectedId) || parties[0] || null, [parties, selectedId]);
  const partyEntries = useMemo(
    () => (selectedParty ? data.ledgerEntries.filter((e) => e.partyId === selectedParty.id) : []),
    [data.ledgerEntries, selectedParty],
  );

  const visibleEntries = useMemo(() => {
    const q = entrySearch.trim().toLowerCase();
    const filtered = q
      ? partyEntries.filter((e) =>
          `${e.date} ${e.note} ${e.billNotes} ${e.billRef} ${e.type} ${e.amount} ${e.collector}`.toLowerCase().includes(q),
        )
      : partyEntries;
    return sortItems(filtered, entrySort, {
      amount: (e) => e.amount,
      date: (e) => `${e.date || ''}T${String(e.createdAt || '').slice(11, 19) || '00:00:00'}`,
      name: (e) => e.note || e.billRef || e.type,
    });
  }, [partyEntries, entrySearch, entrySort]);

  const selectedBreakdown = useMemo(() => {
    let totalCredit = 0;
    let totalPayment = 0;
    for (const e of partyEntries) {
      if (e.type === 'credit') totalCredit += e.amount;
      else totalPayment += e.amount;
    }
    totalCredit = Math.round(totalCredit * 100) / 100;
    totalPayment = Math.round(totalPayment * 100) / 100;
    const netFromEntries = Math.round((totalCredit - totalPayment) * 100) / 100;
    const savedBalance = selectedParty ? Math.round(selectedParty.balance * 100) / 100 : 0;
    const diff = Math.round((savedBalance - netFromEntries) * 100) / 100;
    return {totalCredit, totalPayment, netFromEntries, savedBalance, diff};
  }, [partyEntries, selectedParty]);

  const handleSaveParty = () => {
    if (!newParty.name.trim()) return notify(isUr ? 'نام درج کرنا ضروری ہے' : 'Account name is required', 'error');
    const created = upsertParty({kind, ...newParty});
    setSelectedId(created.id);
    setNewParty({name: '', phone: '', address: '', balance: 0, creditLimit: 0, dueDate: '', note: ''});
    setShowAddParty(false);
    notify(isUr ? `${created.name} شامل ہو گیا` : `${created.name} added`, 'success');
  };

  const handleAddEntry = () => {
    if (!selectedParty || entryAmt <= 0) {
      return notify(isUr ? 'کھاتہ منتخب کریں اور صفر سے بڑی رقم درج کریں' : 'Select an account and enter an amount greater than 0', 'error');
    }
    addLedgerEntry({
      partyId: selectedParty.id,
      type: entryType,
      amount: entryAmt,
      date: entryDate,
      billRef: entryRef,
      note: entryNote || (entryType === 'payment' ? (isUr ? 'ادائیگی / وصولی' : 'Payment') : (isUr ? 'ادھار / کریڈٹ اندراج' : 'Credit Entry')),
      billNotes: entryBillNotes,
      accountId: entryType === 'payment' ? entryAccountId : undefined,
    });
    setEntryAmt(0);
    setEntryRef('');
    setEntryNote('');
    setEntryBillNotes('');
    notify(isUr ? 'اندراج محفوظ ہو گیا' : 'Ledger entry recorded', 'success');
  };

  const handleExportExcel = () => {
    exportToExcel(`${activeBusiness.name}_Ledger_${todayIso()}.xlsx`, [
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
        name: 'FullLedger',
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
      if (!resp.ok) throw new Error(json.error || (isUr ? 'درآمد ناکام رہی' : 'Import failed'));
      const entries = Array.isArray(json.entries) ? json.entries : [];
      let count = 0;
      for (const row of entries) {
        if (!row.partyName || !Number(row.amount)) continue;
        let match = data.parties.find((p) => p.name.toLowerCase() === String(row.partyName).toLowerCase());
        if (!match) {
          match = upsertParty({kind, name: String(row.partyName), phone: '', address: '', balance: 0, creditLimit: 0, note: isUr ? 'تصویر/پی ڈی ایف سے درآمد' : 'Imported from PDF/Photo'});
        }
        addLedgerEntry({
          partyId: match.id,
          type: String(row.entryType).toLowerCase().includes('pay') ? 'payment' : 'credit',
          amount: Number(row.amount),
          date: row.date || todayIso(),
          note: String(row.note || (isUr ? 'درآمد شدہ اندراج' : 'Imported ledger entry')),
          billNotes: json.summary || '',
        });
        count++;
      }
      notify(isUr ? `${count} اندراجات درآمد ہو گئے` : `Imported ${count} ledger entries`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : (isUr ? 'درآمد ناکام رہی' : 'Import failed'), 'error');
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
      {/* Overall Ledger Position: Receivable (RED) vs Payable (GREEN) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-4">
          <p className="text-xs font-medium text-rose-800 dark:text-rose-300">
            {isUr ? 'کل وصول طلب (میرا اُن پر)' : 'Total Receivable (You Will Get)'}
          </p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
            {formatMoney(overallSummary.receivable, cur)}
          </p>
          <p className="mt-0.5 text-[11px] text-rose-700/80 dark:text-rose-400/80">
            {overallSummary.receivableCount} {isUr ? 'کھاتے' : overallSummary.receivableCount === 1 ? 'account' : 'accounts'}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4">
          <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
            {isUr ? 'کل واجب الادا (میرے اُوپر)' : 'Total Payable (You Will Give)'}
          </p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(overallSummary.payable, cur)}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
            {overallSummary.payableCount} {isUr ? 'کھاتے' : overallSummary.payableCount === 1 ? 'account' : 'accounts'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
            {isUr ? 'مجموعی صاف حساب' : 'Net Position'}
          </p>
          <p className={`mt-1 text-2xl font-bold font-mono tabular-nums ${overallSummary.net > 0 ? 'text-rose-600 dark:text-rose-400' : overallSummary.net < 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-200'}`}>
            {formatMoney(Math.abs(overallSummary.net), cur)}
          </p>
          <p className={`mt-0.5 text-[11px] font-medium ${overallSummary.net > 0 ? 'text-rose-600 dark:text-rose-400' : overallSummary.net < 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
            {overallSummary.net > 0
              ? isUr ? 'آپ کو لینا ہے' : 'Net Receivable'
              : overallSummary.net < 0
                ? isUr ? 'آپ کو دینا ہے' : 'Net Payable'
                : isUr ? 'حساب برابر ہے' : 'Fully Settled'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          <button type="button" onClick={() => {setKind('customer'); setSelectedId('');}} className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${kind === 'customer' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}>
            {isUr ? 'گاہک' : 'Customers'} ({data.parties.filter((p) => p.kind === 'customer').length})
          </button>
          <button type="button" onClick={() => {setKind('supplier'); setSelectedId('');}} className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${kind === 'supplier' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}>
            {isUr ? 'سپلائرز' : 'Suppliers'} ({data.parties.filter((p) => p.kind === 'supplier').length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
            <FileUp className="w-3.5 h-3.5" />
            <span>{importing ? (isUr ? 'درآمد جاری...' : 'Importing...') : (isUr ? 'تصویر / پی ڈی ایف درآمد' : 'PDF / Photo Import')}</span>
            <input type="file" accept="image/*,application/pdf" className="hidden" onChange={handlePdfImport} />
          </label>
          {permissions.canExportData && (
            <>
              <button type="button" onClick={handleExportExcel} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium">
                <Download className="w-3.5 h-3.5" /> {isUr ? 'ایکسل' : 'Excel'}
              </button>
              <button
                type="button"
                onClick={() => triggerPrint(`${activeBusiness.name}_Khata_${selectedParty ? selectedParty.name : kind}_${todayIso()}`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
              >
                <Printer className="w-3.5 h-3.5" /> {isUr ? 'پرنٹ / پی ڈی ایف' : 'Print / PDF'}
              </button>
            </>
          )}
          <button type="button" onClick={() => setShowAddParty(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white">
            <Plus className="w-3.5 h-3.5" />
            {kind === 'customer'
              ? isUr ? 'نیا گاہک' : 'Add Customer'
              : isUr ? 'نیا سپلائر' : 'Add Supplier'}
          </button>
        </div>
      </div>

      {showAddParty && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input type="text" value={newParty.name} onChange={(e) => setNewParty((p) => ({...p, name: e.target.value}))} placeholder={isUr ? 'نام' : 'Name'} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <input type="tel" value={newParty.phone} onChange={(e) => setNewParty((p) => ({...p, phone: e.target.value}))} placeholder={isUr ? 'فون نمبر (واٹس ایپ)' : 'Phone (WhatsApp)'} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
          <input type="text" value={newParty.address} onChange={(e) => setNewParty((p) => ({...p, address: e.target.value}))} placeholder={isUr ? 'پتہ' : 'Address'} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <MathInput label={isUr ? 'ابتدائی بیلنس' : 'Opening Balance'} value={newParty.balance} onChange={(v) => setNewParty((p) => ({...p, balance: v}))} prefix={cur} allowNegative />
          <MathInput label={isUr ? 'ادھار حد' : 'Credit Limit'} value={newParty.creditLimit} onChange={(v) => setNewParty((p) => ({...p, creditLimit: v}))} prefix={cur} />
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{isUr ? 'آخری تاریخ' : 'Due Date'}</label>
            <input type="date" value={newParty.dueDate} onChange={(e) => setNewParty((p) => ({...p, dueDate: e.target.value}))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowAddParty(false)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs">{isUr ? 'منسوخ کریں' : 'Cancel'}</button>
            <button type="button" onClick={handleSaveParty} className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-medium text-white">{isUr ? 'کھاتہ محفوظ کریں' : 'Save Account'}</button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Accounts List */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-3 space-y-2 border-b border-slate-100 dark:border-slate-800">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={partySearch}
                onChange={(e) => setPartySearch(e.target.value)}
                placeholder={isUr ? 'نام یا فون تلاش کریں...' : 'Search name or phone...'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 ps-8 pe-3 py-1.5 text-xs"
              />
            </div>
            <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-medium">
              {([
                ['all', isUr ? 'سب' : 'All', kindCounts.all],
                ['receivable', isUr ? 'وصول طلب' : 'Get', kindCounts.receivable],
                ['payable', isUr ? 'واجب الادا' : 'Give', kindCounts.payable],
                ['settled', isUr ? 'برابر' : 'Zero', kindCounts.settled],
              ] as const).map(([val, label, count]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setBalanceFilter(val)}
                  className={`py-1 px-0.5 rounded-md transition-colors leading-tight ${balanceFilter === val ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}
                >
                  <span className="block">{label}</span>
                  <span className="block text-[10px] font-mono opacity-75 tabular-nums">{count}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={toggleHideZero}
                aria-pressed={hideZero}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                  hideZero
                    ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {hideZero ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>
                  {hideZero
                    ? isUr
                      ? `صفر چھپے (${kindCounts.settled})`
                      : `Zero Hidden (${kindCounts.settled})`
                    : isUr
                      ? 'صفر بیلنس چھپائیں'
                      : 'Hide Zero'}
                </span>
              </button>

              <SortBar
                value={sortBy}
                onChange={setSortBy}
                lang={lang}
                compact
                labels={{
                  amountDesc: isUr ? 'بڑا بیلنس' : 'Highest Balance',
                  amountAsc: isUr ? 'چھوٹا بیلنس' : 'Lowest Balance',
                  dateDesc: isUr ? 'تازہ ترین' : 'Latest',
                  dateAsc: isUr ? 'پرانے' : 'Oldest',
                }}
              />
            </div>

            {(hideZero && balanceFilter === 'all' && kindCounts.settled > 0) || partySearch.trim() || balanceFilter !== 'all' ? (
              <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 px-0.5">
                <span>
                  {isUr
                    ? `${kindCounts.all} میں سے ${parties.length} دکھائے جا رہے ہیں`
                    : `Showing ${parties.length} of ${kindCounts.all}`}
                </span>
                {(partySearch.trim() || balanceFilter !== 'all' || hideZero) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPartySearch('');
                      setBalanceFilter('all');
                      if (hideZero) toggleHideZero();
                    }}
                    className="text-teal-700 dark:text-teal-400 font-medium hover:underline"
                  >
                    {isUr ? 'سب دکھائیں' : 'Show all'}
                  </button>
                )}
              </div>
            ) : null}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
            {parties.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-400">
                {isUr ? 'کوئی مماثل کھاتہ نہیں ملا۔' : 'No matching accounts.'}
              </p>
            ) : (
              parties.map((p) => {
                const st = getPartyStatus(p.kind, p.balance);
                return (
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
                      <p className="text-xs font-mono text-slate-500 truncate">
                        {p.phone || (isUr ? 'فون نمبر نہیں' : 'No phone')}
                        {p.dueDate ? ` · ${isUr ? 'آخری تاریخ' : 'Due'} ${p.dueDate}` : ''}
                      </p>
                    </div>
                    <div className="text-end shrink-0">
                      <span className={`block font-mono text-sm font-bold tabular-nums ${statusColorClass(st.state)}`}>
                        {formatMoney(st.amount, cur)}
                      </span>
                      <span className={`block text-[10px] font-medium ${statusColorClass(st.state)}`}>
                        {formatStatusLabel(st.state, true)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Selected Account Full Untruncated Ledger */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedParty ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
              {isUr ? 'کھاتہ دیکھنے یا اندراج کرنے کے لیے کوئی اکاؤنٹ منتخب کریں یا نیا بنائیں۔' : 'Select or add an account to view and record ledger entries.'}
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{selectedParty.name}</h3>
                    <p className="text-xs text-slate-500 font-mono">
                      {selectedParty.phone || (isUr ? 'فون نمبر نہیں' : 'No phone')} {selectedParty.address ? `· ${selectedParty.address}` : ''}
                    </p>
                  </div>
                  {(() => {
                    const st = getPartyStatus(selectedParty.kind, selectedParty.balance);
                    return (
                      <div className="text-end">
                        <p className={`text-xs font-semibold ${statusColorClass(st.state)}`}>
                          {formatStatusLabel(st.state)}
                        </p>
                        <p className={`text-2xl font-bold font-mono tabular-nums ${statusColorClass(st.state)}`}>
                          {formatMoney(st.amount, cur)}
                        </p>
                      </div>
                    );
                  })()}
                </div>

                {/* Party Totals Breakdown */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 px-3 py-2">
                    <span className="block text-[11px] text-slate-500">
                      {selectedParty.kind === 'customer'
                        ? isUr ? 'کل ادھار / بل' : 'Total Credit'
                        : isUr ? 'کل بل واجب الادا' : 'Total Payable Bills'}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatMoney(selectedBreakdown.totalCredit, cur)}
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 px-3 py-2">
                    <span className="block text-[11px] text-slate-500">
                      {selectedParty.kind === 'customer'
                        ? isUr ? 'کل وصولی' : 'Total Received'
                        : isUr ? 'کل ادائیگی' : 'Total Paid'}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatMoney(selectedBreakdown.totalPayment, cur)}
                    </span>
                  </div>
                  <div className="col-span-2 sm:col-span-1 rounded-lg bg-slate-50 dark:bg-slate-800/50 px-3 py-2">
                    {(() => {
                      const entrySt = getPartyStatus(selectedParty.kind, selectedBreakdown.netFromEntries);
                      return (
                        <>
                          <span className="block text-[11px] text-slate-500">
                            {isUr ? 'اندراجات کا خلاصہ' : 'Entries Net'}
                            {Math.abs(selectedBreakdown.diff) >= 0.01 ? (isUr ? ' (محفوظ بیلنس سے مختلف)' : ' (diff vs saved)') : ''}
                          </span>
                          <span className={`font-mono font-bold tabular-nums ${statusColorClass(entrySt.state)}`}>
                            {formatMoney(entrySt.amount, cur)} · {formatStatusLabel(entrySt.state, true)}
                          </span>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Reminders & Linked Modules */}
                <div className="no-print flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <a
                    href={`https://wa.me/${sanitizePhoneForWhatsApp(selectedParty.phone)}?text=${encodeURIComponent(reminderMessage)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> {isUr ? 'واٹس ایپ یاد دہانی' : 'WhatsApp Reminder'}
                  </a>
                  <a
                    href={`sms:${selectedParty.phone}?body=${encodeURIComponent(reminderMessage)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                  >
                    {isUr ? 'ایس ایم ایس یاد دہانی' : 'SMS Reminder'}
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(reminderMessage);
                      notify(isUr ? 'پیغام کاپی ہو گیا' : 'Reminder copied', 'success');
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                  >
                    {isUr ? 'متن کاپی کریں' : 'Copy Text'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      navigateTo(selectedParty.kind === 'supplier' ? 'purchases' : 'pos', {
                        partyId: selectedParty.id,
                        search: selectedParty.name,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 px-3 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    {selectedParty.kind === 'supplier'
                      ? isUr ? 'خریداری بل' : 'Purchases'
                      : isUr ? 'نیا بل' : 'POS Bill'}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('diary', {partyId: selectedParty.id, search: selectedParty.name})}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    {isUr ? 'ڈائری' : 'Diary'}
                  </button>
                  <button
                    type="button"
                    onClick={() => softDelete('party', selectedParty.id)}
                    className="ms-auto inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> {isUr ? 'ری سائیکل بن' : 'Move to Trash'}
                  </button>
                </div>

                {/* Add Entry */}
                <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <select value={entryType} onChange={(e) => setEntryType(e.target.value as 'credit' | 'payment')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                    <option value="payment">
                      {kind === 'customer'
                        ? isUr ? 'رقم موصول ہوئی (-)' : 'Payment Received (-)'
                        : isUr ? 'ادائیگی کی گئی (-)' : 'Payment Paid (-)'}
                    </option>
                    <option value="credit">
                      {kind === 'customer'
                        ? isUr ? 'ادھار دیا گیا (+)' : 'Credit Given (+)'
                        : isUr ? 'بل واجب الادا (+)' : 'Bill Payable (+)'}
                    </option>
                  </select>
                  <MathInput value={entryAmt} onChange={setEntryAmt} prefix={cur} placeholder={isUr ? 'رقم یا 500+250' : 'Amount or 500+250'} />
                  <input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
                  <select value={entryAccountId} onChange={(e) => setEntryAccountId(e.target.value)} disabled={entryType !== 'payment'} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-40">
                    {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <input type="text" value={entryRef} onChange={(e) => setEntryRef(e.target.value)} placeholder={isUr ? 'حوالہ / بل نمبر' : 'Bill Ref #'} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
                  <textarea value={entryNote} onChange={(e) => setEntryNote(e.target.value)} placeholder={isUr ? 'مکمل تفصیل' : 'Full note'} rows={2} className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
                  <textarea value={entryBillNotes} onChange={(e) => setEntryBillNotes(e.target.value)} placeholder={isUr ? 'اضافی بل تفصیلات' : 'Extra bill details'} rows={2} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
                  <div className="sm:col-span-4 flex justify-end">
                    <button type="button" onClick={handleAddEntry} className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white">
                      {isUr ? 'اندراج محفوظ کریں' : 'Save Entry'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Full Untruncated Entries */}
              <div className="print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 pt-3">
                  <PrintBrandHeader
                    business={activeBusiness}
                    title={isUr ? `کھاتہ اسٹیٹمنٹ · ${selectedParty.name}` : `Ledger Statement · ${selectedParty.name}`}
                    subtitle={`${isUr ? 'بقایا' : 'Balance'}: ${formatMoney(selectedParty.balance, cur)}`}
                    lang={lang}
                  />
                </div>
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-sm">
                    {isUr
                      ? `مکمل کھاتہ تفصیل · ${selectedParty.name} (${visibleEntries.length}/${partyEntries.length})`
                      : `Full Ledger Statement · ${selectedParty.name} (${visibleEntries.length}/${partyEntries.length})`}
                  </span>
                  <div className="no-print w-full sm:w-auto">
                    <SortBar
                      value={entrySort}
                      onChange={setEntrySort}
                      search={entrySearch}
                      onSearchChange={setEntrySearch}
                      searchPlaceholder={isUr ? 'اندراج یا حوالہ تلاش کریں...' : 'Search note, ref, amount...'}
                      lang={lang}
                      compact
                    />
                  </div>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleEntries.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-400">
                      {partyEntries.length === 0
                        ? isUr ? 'ابھی کوئی اندراج موجود نہیں۔' : 'No ledger entries yet.'
                        : isUr ? 'کوئی مماثل اندراج نہیں ملا۔' : 'No matching entries.'}
                    </p>
                  ) : (
                    visibleEntries.map((e) => (
                      <div key={e.id} className="p-4 space-y-1 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono text-slate-500">
                            <button
                              type="button"
                              onClick={() => navigateTo('roznamcha', {date: e.date})}
                              title={isUr ? 'اس دن کا روزنامچہ کھولیں' : 'Open cashbook for this date'}
                              className="hover:text-teal-700 dark:hover:text-teal-400 underline decoration-dotted underline-offset-2"
                            >
                              {e.date}
                            </button>
                            <span>
                              · {e.type === 'credit'
                                ? isUr ? 'ادھار / کریڈٹ' : 'CREDIT'
                                : isUr ? 'ادائیگی / وصولی' : 'PAYMENT'}
                            </span>
                            {e.billRef && (
                              <button
                                type="button"
                                onClick={() =>
                                  navigateTo(selectedParty.kind === 'supplier' ? 'purchases' : 'reports', {
                                    search: e.billRef,
                                    billRef: e.billRef,
                                  })
                                }
                                title={isUr ? 'متعلقہ بل کھولیں' : 'Open linked bill'}
                                className="inline-flex items-center gap-0.5 text-teal-700 dark:text-teal-400 hover:underline"
                              >
                                <Link2 className="w-3 h-3" /> {isUr ? 'حوالہ' : 'Ref'}: {e.billRef}
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-4 font-mono tabular-nums">
                            <span className={e.type === 'credit' ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-emerald-700 dark:text-emerald-400 font-bold'}>
                              {e.type === 'credit' ? '+' : '-'}{formatMoney(e.amount, cur)}
                            </span>
                            {(() => {
                              const balSt = getPartyStatus(selectedParty.kind, e.balanceAfter);
                              return (
                                <span className={`text-xs font-medium ${statusColorClass(balSt.state)}`}>
                                  {isUr ? 'بیلنس' : 'Bal'}: {formatMoney(balSt.amount, cur)} ({formatStatusLabel(balSt.state, true)})
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                        <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words">{e.note}</p>
                        {e.billNotes && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap break-words">
                            {isUr ? 'بل تفصیلات' : 'Bill details'}: {e.billNotes}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-400">
                          {isUr ? 'وصول کنندہ' : 'Collector'}: {e.collector} · {isUr ? 'آلہ' : 'Device'}: {e.deviceName}
                        </p>
                      </div>
                    ))
                  )}
                </div>
                <div className="px-4 pb-3">
                  <PrintBrandFooter business={activeBusiness} lang={lang} />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
