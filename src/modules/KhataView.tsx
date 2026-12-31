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
  ArrowLeft,
  ChevronRight,
  FileDown,
  Share2,
} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import {SortBar, sortItems, type SortOption} from '../components/SortBar';
import {PrintBrandHeader, PrintBrandFooter} from '../components/PrintBrandHeader';
import {
  buildPaymentReminderText,
  downloadHtmlPagesAsPdf,
  exportToExcel,
  sanitizePhoneForWhatsApp,
  todayIso,
  triggerPrint,
} from '../utils/export';
import {buildAllPartiesDetailedPadPages, buildSinglePartyPadPages} from '../utils/officialPad';
import {formatMoney} from '../utils/mathEval';

export const KhataView: React.FC = () => {
  const {data, activeBusiness, activeStaff, upsertParty, addLedgerEntry, softDelete, notify, settings, permissions, navFocus, navigateTo, clearNavFocus} = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;
  const isUr = lang === 'ur';

  const [kind, setKind] = useState<'customer' | 'supplier'>('customer');
  // Dedicated single-account page: null = All Accounts list page, string = dedicated full page for that customer/supplier
  const [activePartyId, setActivePartyId] = useState<string | null>(null);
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
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState('');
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
        setActivePartyId(target.id);
        setBalanceFilter('all');
        setHideZero(false);
        setPartySearch('');
      }
    } else if (navFocus.partyKind) {
      setKind(navFocus.partyKind);
      setActivePartyId(null);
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

  // Receivable (owed TO me) -> RED (rose); Payable (owed BY me) -> GREEN (emerald)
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
      if (balanceFilter !== 'all' && st !== balanceFilter) return false;
      if (hideZero && balanceFilter === 'all' && st === 'settled') return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.phone.toLowerCase().includes(q);
    });

    return sortItems(filtered, sortBy, {
      amount: (p) => Math.abs(p.balance),
      date: (p) => p.updatedAt || p.createdAt || '',
      name: (p) => p.name,
    });
  }, [kindParties, partySearch, balanceFilter, hideZero, sortBy]);

  const activeParty = useMemo(
    () => (activePartyId ? data.parties.find((p) => p.id === activePartyId) || null : null),
    [data.parties, activePartyId],
  );

  // If the currently opened party was deleted/removed, return gracefully to All Accounts list
  useEffect(() => {
    if (activePartyId && !activeParty) {
      setActivePartyId(null);
    }
  }, [activePartyId, activeParty]);

  const partyEntries = useMemo(
    () => (activeParty ? data.ledgerEntries.filter((e) => e.partyId === activeParty.id) : []),
    [data.ledgerEntries, activeParty],
  );

  const invoiceLookup = useMemo(() => {
    const map = new Map<string, (typeof data.invoices)[number]>();
    for (const inv of data.invoices) {
      if (inv.number) map.set(inv.number.trim().toLowerCase(), inv);
      if (inv.id) map.set(inv.id.trim().toLowerCase(), inv);
    }
    return map;
  }, [data.invoices]);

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
    const savedBalance = activeParty ? Math.round(activeParty.balance * 100) / 100 : 0;
    const diff = Math.round((savedBalance - netFromEntries) * 100) / 100;
    return {totalCredit, totalPayment, netFromEntries, savedBalance, diff};
  }, [partyEntries, activeParty]);

  // Precomputed full All-Accounts PDF dataset (every matching customer/supplier + full totals & entry count)
  const allAccountsTotals = useMemo(() => {
    let receivable = 0;
    let payable = 0;
    for (const p of parties) {
      const st = getPartyStatus(p.kind, p.balance);
      if (st.state === 'receivable') receivable += st.amount;
      else if (st.state === 'payable') payable += st.amount;
    }
    return {
      receivable: Math.round(receivable * 100) / 100,
      payable: Math.round(payable * 100) / 100,
      net: Math.round((receivable - payable) * 100) / 100,
    };
  }, [parties]);

  const openPartyPage = (id: string) => {
    setActivePartyId(id);
    setEntrySearch('');
    if (typeof window !== 'undefined') {
      window.scrollTo({top: 0, behavior: 'smooth'});
    }
  };

  const handleSaveParty = () => {
    if (!newParty.name.trim()) return notify(isUr ? 'نام درج کرنا ضروری ہے' : 'Account name is required', 'error');
    const created = upsertParty({kind, ...newParty});
    setNewParty({name: '', phone: '', address: '', balance: 0, creditLimit: 0, dueDate: '', note: ''});
    setShowAddParty(false);
    openPartyPage(created.id);
    notify(isUr ? `${created.name} شامل ہو گیا` : `${created.name} added`, 'success');
  };

  const handleAddEntry = () => {
    if (!activeParty || entryAmt <= 0) {
      return notify(isUr ? 'کھاتہ منتخب کریں اور صفر سے بڑی رقم درج کریں' : 'Select an account and enter an amount greater than 0', 'error');
    }
    addLedgerEntry({
      partyId: activeParty.id,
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
    if (activeParty) {
      exportToExcel(`${activeBusiness.name}_Ledger_${activeParty.name}_${todayIso()}.xlsx`, [
        {
          name: 'Summary',
          rows: [{
            Name: activeParty.name,
            Type: activeParty.kind,
            Phone: activeParty.phone,
            Address: activeParty.address,
            Balance: activeParty.balance,
            Status: formatStatusLabel(getPartyStatus(activeParty.kind, activeParty.balance).state, true),
            TotalCredit: selectedBreakdown.totalCredit,
            TotalPayment: selectedBreakdown.totalPayment,
            TotalEntries: partyEntries.length,
          }],
        },
        {
          name: 'Entries',
          rows: partyEntries.map((e) => ({
            Date: e.date,
            Type: e.type,
            Amount: e.amount,
            BalanceAfter: e.balanceAfter,
            Collector: e.collector,
            Device: e.deviceName,
            BillRef: e.billRef,
            Note: e.note,
            BillDetails: e.billNotes,
          })),
        },
      ]);
      return;
    }

    // Group ALL entries by party so Excel contains complete per-customer detail
    const entriesByParty = new Map<string, typeof data.ledgerEntries>();
    for (const e of data.ledgerEntries) {
      const list = entriesByParty.get(e.partyId);
      if (list) list.push(e);
      else entriesByParty.set(e.partyId, [e]);
    }

    const orderedParties = [...data.parties].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === kind ? -1 : 1;
      return Math.abs(b.balance) - Math.abs(a.balance);
    });

    const groupedRows: Record<string, unknown>[] = [];
    const summaryRows: Record<string, unknown>[] = [];

    for (const p of orderedParties) {
      const list = entriesByParty.get(p.id) || [];
      const totalCr = Math.round(list.filter((x) => x.type === 'credit').reduce((s, x) => s + x.amount, 0) * 100) / 100;
      const totalPd = Math.round(list.filter((x) => x.type === 'payment').reduce((s, x) => s + x.amount, 0) * 100) / 100;
      const st = getPartyStatus(p.kind, p.balance);

      summaryRows.push({
        Name: p.name,
        Type: p.kind,
        Phone: p.phone,
        Address: p.address,
        EntriesCount: list.length,
        TotalCredit: totalCr,
        TotalPayment: totalPd,
        Balance: p.balance,
        Status: formatStatusLabel(st.state, true),
        CreditLimit: p.creditLimit,
        DueDate: p.dueDate || '',
        Note: p.note,
      });

      // Party header banner row
      groupedRows.push({
        Party: `=== ${p.name} (${p.kind.toUpperCase()}) ===`,
        Date: p.phone || '',
        Type: p.address || '',
        Amount: '',
        BalanceAfter: p.balance,
        BillRef: formatStatusLabel(st.state, true),
        Note: p.note || '',
        BillDetails: '',
        Collector: '',
      });

      if (list.length === 0) {
        groupedRows.push({
          Party: p.name,
          Date: '',
          Type: 'No entries',
          Amount: 0,
          BalanceAfter: p.balance,
          BillRef: '',
          Note: '',
          BillDetails: '',
          Collector: '',
        });
      } else {
        for (const e of list) {
          groupedRows.push({
            Party: p.name,
            Date: e.date,
            Type: e.type,
            Amount: e.type === 'credit' ? e.amount : -e.amount,
            BalanceAfter: e.balanceAfter,
            BillRef: e.billRef,
            Note: e.note,
            BillDetails: e.billNotes,
            Collector: e.collector,
          });
        }
      }

      // Party total row
      groupedRows.push({
        Party: `TOTAL: ${p.name}`,
        Date: `${list.length} entries`,
        Type: `Cr ${totalCr} / Pd ${totalPd}`,
        Amount: Math.round((totalCr - totalPd) * 100) / 100,
        BalanceAfter: p.balance,
        BillRef: formatStatusLabel(st.state, true),
        Note: '',
        BillDetails: '',
        Collector: '',
      });

      // Blank separator row for readability
      groupedRows.push({
        Party: '',
        Date: '',
        Type: '',
        Amount: '',
        BalanceAfter: '',
        BillRef: '',
        Note: '',
        BillDetails: '',
        Collector: '',
      });
    }

    exportToExcel(`${activeBusiness.name}_All_Ledger_Detailed_${todayIso()}.xlsx`, [
      {name: 'Summary', rows: summaryRows},
      {name: 'Customer_Statements', rows: groupedRows},
      {
        name: 'All_Entries',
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

  const runSinglePdf = async (share: boolean) => {
    if (!activeParty) return;
    setExportingPdf(true);
    setPdfProgress(isUr ? 'تیار ہو رہا ہے...' : 'Preparing...');
    try {
      const pages = buildSinglePartyPadPages({
        business: activeBusiness,
        party: activeParty,
        entries: visibleEntries,
        currency: cur,
        isUr,
        invoices: data.invoices,
        signatureDataUrl: activeStaff?.signatureDataUrl,
        signerName: activeStaff?.name,
      });
      await downloadHtmlPagesAsPdf(
        pages,
        `${activeBusiness.name}_Ledger_${activeParty.name}_${todayIso()}`,
        {
          orientation: 'portrait',
          share,
          shareTitle: `${activeBusiness.name} - ${activeParty.name} Statement`,
          onProgress: (curr, total) => setPdfProgress(`${curr}/${total}`),
        },
      );
      if (!share) {
        notify(
          isUr
            ? `${activeParty.name} کی مکمل PDF ڈاؤنلوڈ ہو گئی`
            : `Downloaded Official Pad PDF for ${activeParty.name}`,
          'success',
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : (isUr ? 'PDF بنانے میں مسئلہ آیا' : 'Failed to generate PDF'), 'error');
    } finally {
      setExportingPdf(false);
      setPdfProgress('');
    }
  };

  const runAllPdf = async (share: boolean) => {
    if (parties.length === 0) {
      return notify(isUr ? 'برآمد کے لیے کوئی کھاتہ موجود نہیں' : 'No accounts to export', 'error');
    }
    setExportingPdf(true);
    setPdfProgress(isUr ? 'تیار ہو رہا ہے...' : 'Preparing...');
    try {
      const pages = buildAllPartiesDetailedPadPages({
        business: activeBusiness,
        kind,
        parties,
        allEntries: data.ledgerEntries,
        currency: cur,
        isUr,
        invoices: data.invoices,
        signatureDataUrl: activeStaff?.signatureDataUrl,
        signerName: activeStaff?.name,
      });
      await downloadHtmlPagesAsPdf(
        pages,
        `${activeBusiness.name}_All_${kind === 'customer' ? 'Customers' : 'Suppliers'}_Detailed_${todayIso()}`,
        {
          orientation: 'portrait',
          share,
          shareTitle: `${activeBusiness.name} - All ${kind === 'customer' ? 'Customers' : 'Suppliers'} Detailed Ledger`,
          onProgress: (curr, total) => setPdfProgress(`${curr}/${total}`),
        },
      );
      if (!share) {
        notify(
          isUr
            ? `تمام کھاتوں کی تفصیلی PDF ڈاؤنلوڈ ہو گئی (${pages.length} صفحات)`
            : `Downloaded detailed PDF (${pages.length} ${pages.length === 1 ? 'page' : 'pages'})`,
          'success',
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : (isUr ? 'PDF بنانے میں مسئلہ آیا' : 'Failed to generate PDF'), 'error');
    } finally {
      setExportingPdf(false);
      setPdfProgress('');
    }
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

  // =========================================================================
  // DEDICATED FULL PAGE FOR A SINGLE CUSTOMER / SUPPLIER
  // =========================================================================
  if (activeParty) {
    const partyStatus = getPartyStatus(activeParty.kind, activeParty.balance);
    const reminderMessage = buildPaymentReminderText({
      shopName: activeBusiness.name,
      partyName: activeParty.name,
      balance: activeParty.balance,
      currency: cur,
      dueDate: activeParty.dueDate,
      language: lang,
    });

    return (
      <div className="space-y-4">
        {/* Top Navigation Bar (Frozen): Back to All Accounts + Single Party PDF/Share/Print/Excel */}
        <div className="no-print sticky top-14 z-10 -mx-4 md:-mx-6 px-4 md:px-6 py-2 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setActivePartyId(null)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            {isUr ? 'تمام کھاتے' : 'Back to All Accounts'}
          </button>

          {permissions.canExportData && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" /> {isUr ? 'ایکسل' : 'Excel'}
              </button>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => runSinglePdf(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white"
              >
                <FileDown className="w-3.5 h-3.5" />
                {exportingPdf
                  ? (pdfProgress ? `PDF ${pdfProgress}` : (isUr ? 'بن رہی ہے...' : 'Building...'))
                  : (isUr ? 'PDF ڈاؤنلوڈ' : 'Download PDF')}
              </button>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => runSinglePdf(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 disabled:opacity-60 px-3 py-2 text-xs font-semibold text-white"
              >
                <Share2 className="w-3.5 h-3.5" /> {isUr ? 'PDF شیئر' : 'Share PDF'}
              </button>
              <button
                type="button"
                onClick={() => triggerPrint(`${activeBusiness.name}_Ledger_${activeParty.name}_${todayIso()}`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
              >
                <Printer className="w-3.5 h-3.5" /> {isUr ? 'پرنٹ' : 'Print'}
              </button>
            </div>
          )}
        </div>

        {/* Dedicated Party Summary & Actions Card */}
        <div className="no-print rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-medium text-teal-700 dark:text-teal-400">
                {activeParty.kind === 'customer'
                  ? (isUr ? 'گاہک کھاتہ' : 'Customer Account')
                  : (isUr ? 'سپلائر کھاتہ' : 'Supplier Account')}
              </span>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">{activeParty.name}</h2>
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                {activeParty.phone || (isUr ? 'فون نمبر نہیں' : 'No phone')}
                {activeParty.address ? ` · ${activeParty.address}` : ''}
                {activeParty.dueDate ? ` · ${isUr ? 'آخری تاریخ' : 'Due'}: ${activeParty.dueDate}` : ''}
              </p>
            </div>
            <div className="text-end">
              <p className={`text-xs font-semibold ${statusColorClass(partyStatus.state)}`}>
                {formatStatusLabel(partyStatus.state)}
              </p>
              <p className={`text-3xl font-bold font-mono tabular-nums ${statusColorClass(partyStatus.state)}`}>
                {formatMoney(partyStatus.amount, cur)}
              </p>
            </div>
          </div>

          {/* Totals Breakdown */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 px-3 py-2.5">
              <span className="block text-[11px] text-slate-500">
                {activeParty.kind === 'customer'
                  ? (isUr ? 'کل ادھار / بل' : 'Total Credit')
                  : (isUr ? 'کل بل واجب الادا' : 'Total Payable Bills')}
              </span>
              <span className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {formatMoney(selectedBreakdown.totalCredit, cur)}
              </span>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 px-3 py-2.5">
              <span className="block text-[11px] text-slate-500">
                {activeParty.kind === 'customer'
                  ? (isUr ? 'کل وصولی' : 'Total Received')
                  : (isUr ? 'کل ادائیگی' : 'Total Paid')}
              </span>
              <span className="font-mono text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatMoney(selectedBreakdown.totalPayment, cur)}
              </span>
            </div>
            <div className="col-span-2 sm:col-span-1 rounded-lg bg-slate-50 dark:bg-slate-800/50 px-3 py-2.5">
              {(() => {
                const entrySt = getPartyStatus(activeParty.kind, selectedBreakdown.netFromEntries);
                return (
                  <>
                    <span className="block text-[11px] text-slate-500">
                      {isUr ? 'اندراجات کا خلاصہ' : 'Entries Net'}
                      {Math.abs(selectedBreakdown.diff) >= 0.01 ? (isUr ? ' (محفوظ بیلنس سے مختلف)' : ' (diff vs saved)') : ''}
                    </span>
                    <span className={`font-mono text-base font-bold tabular-nums ${statusColorClass(entrySt.state)}`}>
                      {formatMoney(entrySt.amount, cur)} · {formatStatusLabel(entrySt.state, true)}
                    </span>
                  </>
                );
              })()}
            </div>
          </div>

          {/* Reminders & Quick Links */}
          <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <a
              href={`https://wa.me/${sanitizePhoneForWhatsApp(activeParty.phone)}?text=${encodeURIComponent(reminderMessage)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
            >
              <MessageCircle className="w-3.5 h-3.5" /> {isUr ? 'واٹس ایپ یاد دہانی' : 'WhatsApp Reminder'}
            </a>
            <a
              href={`sms:${activeParty.phone}?body=${encodeURIComponent(reminderMessage)}`}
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
                navigateTo(activeParty.kind === 'supplier' ? 'purchases' : 'pos', {
                  partyId: activeParty.id,
                  search: activeParty.name,
                })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 px-3 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300"
            >
              <Link2 className="w-3.5 h-3.5" />
              {activeParty.kind === 'supplier' ? (isUr ? 'خریداری بل' : 'Purchases') : (isUr ? 'نیا بل' : 'POS Bill')}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('diary', {partyId: activeParty.id, search: activeParty.name})}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
            >
              <Link2 className="w-3.5 h-3.5" /> {isUr ? 'ڈائری' : 'Diary'}
            </button>
            <button
              type="button"
              onClick={() => {
                softDelete('party', activeParty.id);
                setActivePartyId(null);
              }}
              className="ms-auto inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
            >
              <Trash2 className="w-3.5 h-3.5" /> {isUr ? 'ری سائیکل بن' : 'Move to Trash'}
            </button>
          </div>

          {/* Add Entry Form */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <select value={entryType} onChange={(e) => setEntryType(e.target.value as 'credit' | 'payment')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="payment">
                {activeParty.kind === 'customer'
                  ? (isUr ? 'رقم موصول ہوئی (-)' : 'Payment Received (-)')
                  : (isUr ? 'ادائیگی کی گئی (-)' : 'Payment Paid (-)')}
              </option>
              <option value="credit">
                {activeParty.kind === 'customer'
                  ? (isUr ? 'ادھار دیا گیا (+)' : 'Credit Given (+)')
                  : (isUr ? 'بل واجب الادا (+)' : 'Bill Payable (+)')}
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
              <button type="button" onClick={handleAddEntry} className="rounded-lg bg-teal-700 hover:bg-teal-800 px-5 py-2 text-xs font-semibold text-white">
                {isUr ? 'اندراج محفوظ کریں' : 'Save Entry'}
              </button>
            </div>
          </div>
        </div>

        {/* Full Untruncated Entries (UI + Single-Party Printable Sheet) */}
        <div className="print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 pt-3">
            <PrintBrandHeader
              business={activeBusiness}
              title={isUr ? `کھاتہ اسٹیٹمنٹ · ${activeParty.name}` : `Ledger Statement · ${activeParty.name}`}
              subtitle={`${formatStatusLabel(partyStatus.state)}: ${formatMoney(partyStatus.amount, cur)}`}
              lang={lang}
            />
          </div>
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-sm">
              {isUr
                ? `مکمل کھاتہ تفصیل · ${activeParty.name} (${visibleEntries.length}/${partyEntries.length})`
                : `Full Ledger Statement · ${activeParty.name} (${visibleEntries.length}/${partyEntries.length})`}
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
              <p className="p-8 text-center text-xs text-slate-400">
                {partyEntries.length === 0
                  ? (isUr ? 'ابھی کوئی اندراج موجود نہیں۔' : 'No ledger entries yet.')
                  : (isUr ? 'کوئی مماثل اندراج نہیں ملا۔' : 'No matching entries.')}
              </p>
            ) : (
              visibleEntries.map((e) => (
                <div key={e.id} className="p-4 space-y-1 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono text-slate-500">
                      <button
                        type="button"
                        onClick={() => navigateTo('roznamcha', {date: e.date})}
                        title={isUr ? 'اس دن کا روزنامچہ کھولیں' : 'Open Cashbook for this date'}
                        className="hover:text-teal-700 dark:hover:text-teal-400 underline decoration-dotted underline-offset-2"
                      >
                        {e.date}
                      </button>
                      <span>
                        · {e.type === 'credit'
                          ? (isUr ? 'ادھار / کریڈٹ' : 'CREDIT')
                          : (isUr ? 'ادائیگی / وصولی' : 'PAYMENT')}
                      </span>
                      {e.billRef && (
                        <button
                          type="button"
                          onClick={() =>
                            navigateTo(activeParty.kind === 'supplier' ? 'purchases' : 'reports', {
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
                        const balSt = getPartyStatus(activeParty.kind, e.balanceAfter);
                        return (
                          <span className={`text-xs font-medium ${statusColorClass(balSt.state)}`}>
                            {isUr ? 'بیلنس' : 'Bal'}: {formatMoney(balSt.amount, cur)} ({formatStatusLabel(balSt.state, true)})
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                  <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words">{e.note}</p>
                  {(() => {
                    const matchedInv = e.billRef ? invoiceLookup.get(e.billRef.trim().toLowerCase()) : undefined;
                    if (matchedInv && matchedInv.items.length > 0) {
                      return (
                        <div className="mt-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/50 p-2.5 space-y-1">
                          <p className="text-[11px] font-bold text-teal-700 dark:text-teal-400">
                            {isUr ? 'خریداری شدہ اشیاء:' : 'Items Purchased:'}
                          </p>
                          <div className="divide-y divide-slate-200/70 dark:divide-slate-700/60">
                            {matchedInv.items.map((it, idx) => (
                              <div key={idx} className="flex items-center justify-between gap-2 py-1 text-xs">
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  {it.name}{' '}
                                  <span className="font-mono text-[11px] text-slate-500">
                                    × {it.qty} @ {formatMoney(it.unitPrice, cur)}
                                  </span>
                                </span>
                                <span className="font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                  {formatMoney(it.lineTotal, cur)}
                                </span>
                              </div>
                            ))}
                          </div>
                          {(matchedInv.discount > 0 || (matchedInv.taxEnabled && matchedInv.taxAmount > 0)) && (
                            <p className="text-[10px] font-mono text-slate-500 pt-1">
                              {matchedInv.discount > 0 ? `${isUr ? 'رعایت' : 'Discount'}: -${formatMoney(matchedInv.discount, cur)} ` : ''}
                              {matchedInv.taxEnabled && matchedInv.taxAmount > 0 ? `${isUr ? 'ٹیکس' : 'Tax'}: ${formatMoney(matchedInv.taxAmount, cur)}` : ''}
                            </p>
                          )}
                        </div>
                      );
                    }
                    if (e.billNotes) {
                      return (
                        <div className="mt-1 rounded-md border-s-2 border-teal-600 bg-slate-50 dark:bg-slate-800/40 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words leading-relaxed">
                          <span className="font-semibold text-teal-700 dark:text-teal-400">
                            {isUr ? 'بل تفصیلات:' : 'Bill items / details:'}{' '}
                          </span>
                          {e.billNotes}
                        </div>
                      );
                    }
                    return null;
                  })()}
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

      </div>
    );
  }

  // =========================================================================
  // ALL ACCOUNTS PAGE (Full Width — click any row to open its Dedicated Page)
  // =========================================================================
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
              ? (isUr ? 'آپ کو لینا ہے' : 'Net Receivable')
              : overallSummary.net < 0
                ? (isUr ? 'آپ کو دینا ہے' : 'Net Payable')
                : (isUr ? 'حساب برابر ہے' : 'Fully Settled')}
          </p>
        </div>
      </div>

      {/* Controls Bar (Frozen) */}
      <div className="no-print sticky top-14 z-10 -mx-4 md:-mx-6 px-4 md:px-6 py-2 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          <button type="button" onClick={() => setKind('customer')} className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${kind === 'customer' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}>
            {isUr ? 'گاہک' : 'Customers'} ({data.parties.filter((p) => p.kind === 'customer').length})
          </button>
          <button type="button" onClick={() => setKind('supplier')} className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${kind === 'supplier' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}>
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
                disabled={exportingPdf}
                onClick={() => runAllPdf(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white"
              >
                <FileDown className="w-3.5 h-3.5" />
                {exportingPdf
                  ? (pdfProgress ? `PDF ${pdfProgress}` : (isUr ? 'بن رہی ہے...' : 'Building...'))
                  : (isUr ? 'تمام کھاتے PDF' : 'All Ledger PDF')}
              </button>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => runAllPdf(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 disabled:opacity-60 px-3 py-2 text-xs font-semibold text-white"
              >
                <Share2 className="w-3.5 h-3.5" /> {isUr ? 'شیئر' : 'Share'}
              </button>
              <button
                type="button"
                onClick={() => triggerPrint(`${activeBusiness.name}_All_${kind === 'customer' ? 'Customers' : 'Suppliers'}_${todayIso()}`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
              >
                <Printer className="w-3.5 h-3.5" /> {isUr ? 'پرنٹ' : 'Print'}
              </button>
            </>
          )}
          <button type="button" onClick={() => setShowAddParty(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 dark:text-slate-900 px-3.5 py-2 text-xs font-medium text-white">
            <Plus className="w-3.5 h-3.5" />
            {kind === 'customer'
              ? (isUr ? 'نیا گاہک' : 'Add Customer')
              : (isUr ? 'نیا سپلائر' : 'Add Supplier')}
          </button>
        </div>
      </div>

      {showAddParty && (
        <div className="no-print rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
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

      {/* Full-width Accounts Directory */}
      <div className="print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 pt-3 print-only">
          <PrintBrandHeader
            business={activeBusiness}
            title={kind === 'customer' ? (isUr ? 'تمام گاہک کھاتے' : 'All Customers Ledger') : (isUr ? 'تمام سپلائر کھاتے' : 'All Suppliers Ledger')}
            subtitle={`${isUr ? 'وصول طلب' : 'Receivable'}: ${formatMoney(allAccountsTotals.receivable, cur)} · ${isUr ? 'واجب الادا' : 'Payable'}: ${formatMoney(allAccountsTotals.payable, cur)}`}
            lang={lang}
          />
        </div>

        <div className="no-print p-4 space-y-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={partySearch}
                onChange={(e) => setPartySearch(e.target.value)}
                placeholder={isUr ? 'نام یا فون تلاش کریں...' : 'Search name or phone...'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 ps-9 pe-3 py-2 text-sm"
              />
            </div>

            <button
              type="button"
              onClick={toggleHideZero}
              aria-pressed={hideZero}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                hideZero
                  ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300'
              }`}
            >
              {hideZero ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>
                {hideZero
                  ? (isUr ? `صفر چھپے (${kindCounts.settled})` : `Zero Hidden (${kindCounts.settled})`)
                  : (isUr ? 'صفر بیلنس چھپائیں' : 'Hide Zero')}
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

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1 text-xs font-medium">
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
                  className={`px-3 py-1 rounded-md transition-colors ${balanceFilter === val ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}
                >
                  {label} <span className="font-mono text-[11px] opacity-75 tabular-nums">({count})</span>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              {isUr
                ? 'کسی بھی کھاتے پر کلک کریں تاکہ اس کا الگ مکمل صفحہ کھل جائے۔'
                : 'Click any account to open its dedicated full ledger page.'}
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {parties.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-400">
              {isUr ? 'کوئی مماثل کھاتہ نہیں ملا۔' : 'No matching accounts.'}
            </p>
          ) : (
            parties.map((p) => {
              const st = getPartyStatus(p.kind, p.balance);
              const entryCount = data.ledgerEntries.filter((e) => e.partyId === p.id).length;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openPartyPage(p.id)}
                  className="w-full px-4 py-3.5 text-start flex items-center justify-between gap-3 hover:bg-teal-50/50 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-sm sm:text-base text-slate-900 dark:text-slate-100 truncate">{p.name}</p>
                    <p className="text-xs font-mono text-slate-500 truncate mt-0.5">
                      {p.phone || (isUr ? 'فون نمبر نہیں' : 'No phone')}
                      {p.address ? ` · ${p.address}` : ''}
                      {` · ${entryCount} ${isUr ? 'اندراجات' : entryCount === 1 ? 'entry' : 'entries'}`}
                      {p.dueDate ? ` · ${isUr ? 'آخری تاریخ' : 'Due'} ${p.dueDate}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-end">
                      <span className={`block font-mono text-base font-bold tabular-nums ${statusColorClass(st.state)}`}>
                        {formatMoney(st.amount, cur)}
                      </span>
                      <span className={`block text-[11px] font-medium ${statusColorClass(st.state)}`}>
                        {formatStatusLabel(st.state, true)}
                      </span>
                    </div>
                    <ChevronRight className="no-print w-4 h-4 text-slate-400 rtl:rotate-180" />
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 pb-3 print-only">
          <PrintBrandFooter business={activeBusiness} lang={lang} />
        </div>
      </div>

    </div>
  );
};
