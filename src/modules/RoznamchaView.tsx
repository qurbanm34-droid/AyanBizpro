import React, {useEffect, useMemo, useState} from 'react';
import {
  Plus,
  Pencil,
  Download,
  FileDown,
  Share2,
  Printer,
  FileSpreadsheet,
  Search,
  X,
  Check,
  Trash2,
  Sparkles,
  UtensilsCrossed,
  Link2,
  Truck,
  ArrowUpDown,
} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {MathInput} from '../components/MathInput';
import type {RoznamchaDay, RoznamchaSupplierPayment} from '../types/erp';
import {formatMoney} from '../utils/mathEval';
import {
  downloadHtmlPagesAsPdf,
  exportToCsv,
  exportToExcel,
  todayIso,
  triggerPrint,
} from '../utils/export';
import {
  buildCashbookPadPages,
  getWeekdayLabel,
  type CashbookPdfRow,
} from '../utils/officialPad';
import {
  EXPENSE_CATEGORIES,
  FOOD_MASHAM_CATEGORY,
  detectSmartExpenseCategory,
  getExpenseCategoryLabel,
} from '../utils/expenseSmart';

type RangeMode = 'all' | 'year' | 'month' | 'day' | 'custom';

function safeNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export const RoznamchaView: React.FC = () => {
  const {
    data,
    activeBusiness,
    activeStaff,
    saveRoznamchaDay,
    addExpense,
    updateExpense,
    softDelete,
    notify,
    settings,
    permissions,
    navFocus,
    navigateTo,
    clearNavFocus,
  } = useERP();
  const cur = activeBusiness.currencySymbol;
  const lang = settings.language;
  const isUr = lang === 'ur';
  const today = todayIso();

  // Range & Filter Controls
  const [rangeMode, setRangeMode] = useState<RangeMode>('all');
  const [selectedYear, setSelectedYear] = useState(today.slice(0, 4));
  const [selectedMonth, setSelectedMonth] = useState(today.slice(0, 7));
  const [selectedSingleDay, setSelectedSingleDay] = useState(today);
  const [customStart, setCustomStart] = useState(`${today.slice(0, 7)}-01`);
  const [customEnd, setCustomEnd] = useState(today);
  const [search, setSearch] = useState('');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  // PDF Progress
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState('');

  // Modal editor state — HIDDEN by default! Only opens on Add Today / Edit Today / clicking a date row
  const [modalOpen, setModalOpen] = useState(false);
  const [editDate, setEditDate] = useState(today);
  const [pocketMorning, setPocketMorning] = useState(0);
  const [pocketNight, setPocketNight] = useState(0);
  const [easypaisa, setEasypaisa] = useState(0);
  const [cashToBank, setCashToBank] = useState(0);
  const [otherOutflow, setOtherOutflow] = useState(0);
  const [supplierPayments, setSupplierPayments] = useState<RoznamchaSupplierPayment[]>([]);
  const [manualSupplierPaid, setManualSupplierPaid] = useState(0);
  const [manualShopExp, setManualShopExp] = useState(0);
  const [manualExtraExp, setManualExtraExp] = useState(0);
  const [useAutoExpenses, setUseAutoExpenses] = useState(true);
  const [note, setNote] = useState('');
  const [prevNightHint, setPrevNightHint] = useState<{date: string; amount: number} | null>(null);

  // Add/Edit Expense item inside modal
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState(0);
  const [expCategory, setExpCategory] = useState<string>(FOOD_MASHAM_CATEGORY);
  const [expManualCat, setExpManualCat] = useState(false);
  const [expScope, setExpScope] = useState<'shop' | 'extra'>('shop');
  const [editingExpId, setEditingExpId] = useState<string | null>(null);
  const [editExpTitle, setEditExpTitle] = useState('');
  const [editExpAmount, setEditExpAmount] = useState(0);
  const [editExpCategory, setEditExpCategory] = useState<string>(FOOD_MASHAM_CATEGORY);
  const [editExpScope, setEditExpScope] = useState<'shop' | 'extra'>('shop');

  // Add/Edit Supplier payment inside modal
  const [supName, setSupName] = useState('');
  const [supAmt, setSupAmt] = useState(0);
  const [supNote, setSupNote] = useState('');
  const [editingSupId, setEditingSupId] = useState<string | null>(null);
  const [editSupName, setEditSupName] = useState('');
  const [editSupAmt, setEditSupAmt] = useState(0);
  const [editSupNote, setEditSupNote] = useState('');

  const smartMatch = useMemo(() => detectSmartExpenseCategory(expTitle), [expTitle]);
  useEffect(() => {
    if (!expManualCat && smartMatch.isAutoDetected) {
      setExpCategory(smartMatch.category);
      if (smartMatch.scopeHint) setExpScope(smartMatch.scopeHint);
    }
  }, [smartMatch, expManualCat]);

  const supplierOptions = useMemo(
    () => data.parties.filter((p) => p.kind === 'supplier').map((p) => p.name),
    [data.parties],
  );

  // Available years for Full Year export/filter dropdown
  const availableYears = useMemo(() => {
    const years = new Set<string>([today.slice(0, 4)]);
    for (const r of data.roznamcha) {
      if (r.date && r.date.length >= 4) years.add(r.date.slice(0, 4));
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [data.roznamcha, today]);

  const hasTodayEntry = useMemo(
    () => data.roznamcha.some((r) => r.date === today),
    [data.roznamcha, today],
  );

  // Helper: find previous date's Pocket at Night to auto-populate Pocket at Morning
  const findPreviousNight = (targetDate: string): {date: string; amount: number} | null => {
    const prior = data.roznamcha
      .filter((r) => r.date < targetDate)
      .sort((a, b) => b.date.localeCompare(a.date));
    if (prior.length === 0) return null;
    const prev = prior[0];
    const amt = safeNum(prev.pocketNight) || safeNum(prev.endingBalance);
    return {date: prev.date, amount: amt};
  };

  // Open editor modal for any date (new or existing)
  const openDayModal = (targetDate: string) => {
    setEditDate(targetDate);
    const existing = data.roznamcha.find((r) => r.date === targetDate);
    const dayExps = data.expenses.filter((e) => e.date === targetDate);
    const autoShop = round2(dayExps.filter((e) => e.scope === 'shop').reduce((s, e) => s + e.amount, 0));
    const autoExtra = round2(dayExps.filter((e) => e.scope === 'extra').reduce((s, e) => s + e.amount, 0));
    const prevNight = findPreviousNight(targetDate);
    setPrevNightHint(prevNight);

    if (existing) {
      const morning = safeNum(existing.pocketMorning) || safeNum(existing.openingBalance);
      const night = safeNum(existing.pocketNight) || safeNum(existing.endingBalance);
      setPocketMorning(morning);
      setPocketNight(night);
      setEasypaisa(safeNum(existing.easypaisa));
      setCashToBank(safeNum(existing.cashToBank));
      setOtherOutflow(safeNum(existing.otherOutflow));
      const existingSups = Array.isArray(existing.supplierPayments) ? existing.supplierPayments : [];
      setSupplierPayments(existingSups);
      setManualSupplierPaid(safeNum(existing.supplierPaid));
      setManualShopExp(safeNum(existing.shopExpenses));
      setManualExtraExp(safeNum(existing.extraExpenses));
      setUseAutoExpenses(dayExps.length > 0 && Math.abs(autoShop - safeNum(existing.shopExpenses)) < 0.01);
      setNote(existing.note || '');
    } else {
      // Auto-populate Pocket at Morning from previous date's Pocket at Night!
      setPocketMorning(prevNight?.amount ?? 0);
      setPocketNight(0);
      setEasypaisa(0);
      setCashToBank(0);
      setOtherOutflow(0);
      // Pre-fill supplier payments from purchases on this date if any exist
      const dayPurchases = data.purchases.filter((p) => p.date === targetDate && p.paidAmount > 0);
      setSupplierPayments(
        dayPurchases.map((p) => ({
          id: `pur_${p.id}`,
          name: p.supplierName || (isUr ? 'سپلائر' : 'Supplier'),
          amount: p.paidAmount,
          note: p.number,
        })),
      );
      setManualSupplierPaid(0);
      setManualShopExp(autoShop);
      setManualExtraExp(autoExtra);
      setUseAutoExpenses(true);
      setNote('');
    }

    setExpTitle('');
    setExpAmount(0);
    setExpManualCat(false);
    setExpScope('shop');
    setEditingExpId(null);
    setSupName('');
    setSupAmt(0);
    setSupNote('');
    setEditingSupId(null);
    setModalOpen(true);
  };

  // Deep-link support (e.g., clicking a date from Khata, Expenses, Diary)
  useEffect(() => {
    if (!navFocus) return;
    if (navFocus.date) {
      openDayModal(navFocus.date);
    }
    clearNavFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navFocus, clearNavFocus]);

  // Modal live calculations for editDate
  const modalExpenses = useMemo(
    () => data.expenses.filter((e) => e.date === editDate),
    [data.expenses, editDate],
  );
  const modalAutoShop = useMemo(
    () => round2(modalExpenses.filter((e) => e.scope === 'shop').reduce((s, e) => s + e.amount, 0)),
    [modalExpenses],
  );
  const modalAutoExtra = useMemo(
    () => round2(modalExpenses.filter((e) => e.scope === 'extra').reduce((s, e) => s + e.amount, 0)),
    [modalExpenses],
  );
  const modalMashamTotal = useMemo(
    () =>
      round2(
        modalExpenses
          .filter(
            (e) =>
              e.category === FOOD_MASHAM_CATEGORY ||
              detectSmartExpenseCategory(`${e.title} ${e.note}`).category === FOOD_MASHAM_CATEGORY,
          )
          .reduce((s, e) => s + e.amount, 0),
      ),
    [modalExpenses],
  );

  const activeShopExp = useAutoExpenses ? modalAutoShop : manualShopExp;
  const activeExtraExp = useAutoExpenses ? modalAutoExtra : manualExtraExp;
  const supListTotal = useMemo(
    () => round2(supplierPayments.reduce((s, sp) => s + safeNum(sp.amount), 0)),
    [supplierPayments],
  );
  const activeSupplierPaid = supplierPayments.length > 0 ? supListTotal : manualSupplierPaid;
  const modalDiff = round2(pocketNight - pocketMorning);
  const modalOutflow = round2(activeShopExp + activeSupplierPaid + activeExtraExp + cashToBank + otherOutflow);
  const modalShopSale = round2(modalDiff + activeShopExp + activeSupplierPaid + cashToBank + otherOutflow + easypaisa);

  const handleSaveModal = () => {
    const itemNames = modalExpenses.map((e) => e.title).filter(Boolean);
    const supNames = supplierPayments.map((sp) => sp.name).filter(Boolean);
    const itemsSummary = [
      itemNames.length > 0 ? itemNames.join(', ') : '',
      supNames.length > 0 ? supNames.join(', ') : '',
    ]
      .filter(Boolean)
      .join(' · ');

    saveRoznamchaDay({
      date: editDate,
      openingBalance: pocketMorning,
      endingBalance: pocketNight,
      pocketMorning,
      pocketNight,
      cashToBank,
      otherOutflow,
      shopExpenses: activeShopExp,
      extraExpenses: activeExtraExp,
      supplierPaid: activeSupplierPaid,
      supplierPayments,
      easypaisa,
      itemsSummary,
      note: note.trim(),
    });
    setModalOpen(false);
  };

  const handleAddModalExpense = () => {
    if (!expTitle.trim() || expAmount <= 0) {
      notify(isUr ? 'آئٹم کا نام اور صفر سے بڑی رقم لکھیں' : 'Enter item name and amount > 0', 'error');
      return;
    }
    const finalCat = expManualCat
      ? expCategory
      : smartMatch.isAutoDetected
        ? smartMatch.category
        : expCategory;
    addExpense({
      category: finalCat,
      scope: expScope,
      title: expTitle.trim(),
      amount: expAmount,
      date: editDate,
      note: '',
    });
    if (!useAutoExpenses) {
      if (expScope === 'extra') setManualExtraExp((v) => round2(v + expAmount));
      else setManualShopExp((v) => round2(v + expAmount));
    }
    setExpTitle('');
    setExpAmount(0);
    setExpManualCat(false);
    setExpScope('shop');
  };

  const handleSaveModalExpEdit = (orig: (typeof modalExpenses)[number]) => {
    const clean = editExpTitle.trim();
    if (!clean || editExpAmount <= 0) {
      notify(isUr ? 'نام اور درست رقم درج کریں' : 'Enter valid name and amount', 'error');
      return;
    }
    updateExpense(orig.id, {
      title: clean,
      amount: editExpAmount,
      category: editExpCategory,
      scope: editExpScope,
    });
    setEditingExpId(null);
  };

  const handleAddSupplierPayment = () => {
    if (!supName.trim() || supAmt <= 0) {
      notify(isUr ? 'سپلائر کا نام اور رقم درج کریں' : 'Enter supplier name and amount > 0', 'error');
      return;
    }
    setSupplierPayments((prev) => [
      ...prev,
      {
        id: `sp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: supName.trim(),
        amount: round2(supAmt),
        note: supNote.trim() || undefined,
      },
    ]);
    setSupName('');
    setSupAmt(0);
    setSupNote('');
  };

  const handleSaveSupplierEdit = () => {
    if (!editingSupId || !editSupName.trim() || editSupAmt <= 0) return;
    setSupplierPayments((prev) =>
      prev.map((sp) =>
        sp.id === editingSupId
          ? {...sp, name: editSupName.trim(), amount: round2(editSupAmt), note: editSupNote.trim() || undefined}
          : sp,
      ),
    );
    setEditingSupId(null);
  };

  // Enrich every Cashbook day with exact display columns (matching Android layout)
  const enrichedRows: CashbookPdfRow[] = useMemo(() => {
    const expByDate = new Map<string, typeof data.expenses>();
    for (const e of data.expenses) {
      const list = expByDate.get(e.date);
      if (list) list.push(e);
      else expByDate.set(e.date, [e]);
    }
    const purByDate = new Map<string, typeof data.purchases>();
    for (const p of data.purchases) {
      const list = purByDate.get(p.date);
      if (list) list.push(p);
      else purByDate.set(p.date, [p]);
    }

    const sortedAll = [...data.roznamcha].sort((a, b) => a.date.localeCompare(b.date));
    let runningPrevNight = 0;

    return sortedAll.map((d: RoznamchaDay) => {
      const dayItems = expByDate.get(d.date) || [];
      const dayPurchases = purByDate.get(d.date) || [];
      const itemNames = dayItems.map((e) => e.title).filter(Boolean);
      const supFromList = (d.supplierPayments || []).map((s) => s.name).filter(Boolean);
      const supFromPur = dayPurchases.map((p) => p.supplierName).filter(Boolean);
      const allSupNames = Array.from(new Set([...supFromList, ...supFromPur]));

      const labelParts: string[] = [];
      if (itemNames.length > 0) labelParts.push(itemNames.join(', '));
      if (allSupNames.length > 0) labelParts.push(allSupNames.join(', '));
      const itemsSupplierLabel =
        labelParts.length > 0 ? labelParts.join(' · ') : d.itemsSummary || d.note || '';

      const itemsShopSum = round2(dayItems.filter((e) => e.scope === 'shop').reduce((s, e) => s + e.amount, 0));
      const itemsExtraSum = round2(dayItems.filter((e) => e.scope === 'extra').reduce((s, e) => s + e.amount, 0));
      const expensesVal = safeNum(d.shopExpenses) > 0 ? safeNum(d.shopExpenses) : itemsShopSum;
      const extraVal = safeNum(d.extraExpenses) > 0 ? safeNum(d.extraExpenses) : itemsExtraSum;
      const supListSum = (d.supplierPayments || []).reduce((s, x) => s + safeNum(x.amount), 0);
      const supplierVal = safeNum(d.supplierPaid) > 0 ? safeNum(d.supplierPaid) : supListSum;
      const easypaisaVal = safeNum(d.easypaisa);
      const morningVal = safeNum(d.pocketMorning) || safeNum(d.openingBalance) || runningPrevNight;
      const nightVal = safeNum(d.pocketNight) || safeNum(d.endingBalance);
      const diffVal =
        typeof d.difference === 'number' && Number.isFinite(d.difference)
          ? d.difference
          : round2(nightVal - morningVal);
      const outflowVal =
        typeof d.totalOutflow === 'number' && d.totalOutflow > 0
          ? d.totalOutflow
          : round2(expensesVal + supplierVal + extraVal + safeNum(d.cashToBank) + safeNum(d.otherOutflow));
      const saleVal = Number.isFinite(safeNum(d.calculatedSale)) ? safeNum(d.calculatedSale) : 0;

      if (nightVal > 0) runningPrevNight = nightVal;

      return {
        day: d,
        itemsSupplierLabel,
        expenses: round2(expensesVal),
        supplier: round2(supplierVal),
        outflow: round2(outflowVal),
        extraExp: round2(extraVal),
        pocketMorning: round2(morningVal),
        pocketNight: round2(nightVal),
        difference: round2(diffVal),
        easypaisa: round2(easypaisaVal),
        shopSale: round2(saleVal),
        dayItems,
      };
    });
  }, [data.roznamcha, data.expenses, data.purchases]);

  // Filter by selected date range + search
  const rangeLabel = useMemo(() => {
    if (rangeMode === 'year') return isUr ? `سال ${selectedYear}` : `Full Year ${selectedYear}`;
    if (rangeMode === 'month') return isUr ? `مہینہ ${selectedMonth}` : `Month ${selectedMonth}`;
    if (rangeMode === 'day') return selectedSingleDay;
    if (rangeMode === 'custom') return `${customStart} → ${customEnd}`;
    return isUr ? 'مکمل ریکارڈ' : 'All Time';
  }, [rangeMode, selectedYear, selectedMonth, selectedSingleDay, customStart, customEnd, isUr]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enrichedRows.filter((r) => {
      const dt = r.day.date || '';
      if (rangeMode === 'year' && !dt.startsWith(selectedYear)) return false;
      if (rangeMode === 'month' && !dt.startsWith(selectedMonth)) return false;
      if (rangeMode === 'day' && dt !== selectedSingleDay) return false;
      if (rangeMode === 'custom' && (dt < customStart || dt > customEnd)) return false;
      if (!q) return true;
      const wd = `${getWeekdayLabel(dt, false)} ${getWeekdayLabel(dt, true)}`;
      return `${dt} ${wd} ${r.itemsSupplierLabel} ${r.day.note || ''}`.toLowerCase().includes(q);
    });
    return sortDir === 'desc' ? [...list].reverse() : list;
  }, [enrichedRows, rangeMode, selectedYear, selectedMonth, selectedSingleDay, customStart, customEnd, search, sortDir]);

  // Compact Monitoring Summary Totals
  const monitor = useMemo(() => {
    let totalExp = 0;
    let totalSupplier = 0;
    let netDiff = 0;
    let totalSale = 0;
    for (const r of filteredRows) {
      totalExp += r.expenses;
      totalSupplier += r.supplier;
      netDiff += r.difference;
      totalSale += r.shopSale;
    }
    return {
      days: filteredRows.length,
      totalExp: round2(totalExp),
      totalSupplier: round2(totalSupplier),
      netDiff: round2(netDiff),
      totalSale: round2(totalSale),
    };
  }, [filteredRows]);

  // Export helpers (range-aware: 1 Day, Month, Full Year, All Time, or Custom!)
  const exportFileBase = `${activeBusiness.name}_${isUr ? 'Roznamcha' : 'Cashbook'}_${rangeMode === 'year' ? selectedYear : rangeMode === 'month' ? selectedMonth : rangeMode === 'day' ? selectedSingleDay : rangeMode === 'custom' ? `${customStart}_${customEnd}` : 'All'}`;

  const toFlatRows = (rows: CashbookPdfRow[]) =>
    rows.map((r) => ({
      'Date': r.day.date,
      'Day': getWeekdayLabel(r.day.date, isUr),
      'Items / Supplier': r.itemsSupplierLabel,
      'Expenses': r.expenses,
      'Supplier': r.supplier,
      'Outflow': r.outflow,
      'Extra Exp': r.extraExp,
      'Pocket at Morning': r.pocketMorning,
      'Pocket at Night': r.pocketNight,
      'Difference': r.difference,
      'EasyPaisa': r.easypaisa,
      'Shop Sale': r.shopSale,
      'Note': r.day.note || '',
    }));

  const handleExportExcel = () => {
    const itemRows: Record<string, unknown>[] = [];
    const supRows: Record<string, unknown>[] = [];
    for (const r of filteredRows) {
      for (const e of r.dayItems || []) {
        itemRows.push({
          Date: e.date,
          Category: getExpenseCategoryLabel(e.category, lang),
          Scope: e.scope,
          Item: e.title,
          Amount: e.amount,
          Note: e.note,
        });
      }
      for (const sp of r.day.supplierPayments || []) {
        supRows.push({
          Date: r.day.date,
          Supplier: sp.name,
          Amount: sp.amount,
          Note: sp.note || '',
        });
      }
    }
    exportToExcel(`${exportFileBase}.xlsx`, [
      {name: isUr ? 'Roznamcha' : 'Cashbook', rows: toFlatRows(filteredRows)},
      {name: 'Daily_Items', rows: itemRows},
      {name: 'Supplier_Payments', rows: supRows},
    ]);
  };

  const handleExportCsv = () => {
    exportToCsv(`${exportFileBase}.csv`, toFlatRows(filteredRows));
  };

  const runCashbookPdf = async (share: boolean) => {
    if (filteredRows.length === 0) {
      return notify(isUr ? 'اس مدت میں برآمد کے لیے کوئی ریکارڈ نہیں' : 'No records in selected range to export', 'error');
    }
    setExportingPdf(true);
    setPdfProgress(isUr ? 'تیار ہو رہا ہے...' : 'Preparing...');
    try {
      const pages = buildCashbookPadPages({
        business: activeBusiness,
        rows: filteredRows,
        rangeLabel,
        currency: cur,
        isUr,
        signatureDataUrl: activeStaff?.signatureDataUrl,
        signerName: activeStaff?.name,
      });
      await downloadHtmlPagesAsPdf(pages, exportFileBase, {
        orientation: 'landscape',
        share,
        shareTitle: `${activeBusiness.name} - ${isUr ? 'روزنامچہ' : 'Cashbook'} (${rangeLabel})`,
        onProgress: (c, total) => setPdfProgress(`${c}/${total}`),
      });
      if (!share) {
        notify(
          isUr
            ? `روزنامچہ PDF ڈاؤنلوڈ ہو گئی (${pages.length} صفحات)`
            : `Cashbook PDF downloaded (${pages.length} ${pages.length === 1 ? 'page' : 'pages'})`,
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

  return (
    <div className="space-y-4">
      {/* Frozen Top Action Bar: Add Today / Edit Today + Range Picker + All Exports */}
      <div className="no-print sticky top-14 z-10 -mx-4 md:-mx-6 px-4 md:px-6 py-2.5 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openDayModal(today)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-sm ${
              hasTodayEntry
                ? 'bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-700'
                : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {hasTodayEntry ? <Pencil className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {hasTodayEntry
              ? (isUr ? 'آج میں ترمیم کریں' : 'Edit Today')
              : (isUr ? 'آج شامل کریں' : 'Add Today')}
          </button>

          <select
            value={rangeMode}
            onChange={(e) => setRangeMode(e.target.value as RangeMode)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
          >
            <option value="all">{isUr ? 'مکمل ریکارڈ' : 'All Time'}</option>
            <option value="year">{isUr ? 'پورا سال' : 'Full Year'}</option>
            <option value="month">{isUr ? 'مہینہ' : 'Month'}</option>
            <option value="day">{isUr ? '1 دن' : '1 Day'}</option>
            <option value="custom">{isUr ? 'اپنی تاریخ' : 'Custom Range'}</option>
          </select>

          {rangeMode === 'year' && (
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          )}
          {rangeMode === 'month' && (
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono"
            />
          )}
          {rangeMode === 'day' && (
            <input
              type="date"
              value={selectedSingleDay}
              onChange={(e) => setSelectedSingleDay(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono"
            />
          )}
          {rangeMode === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono"
              />
              <span className="text-slate-400">→</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono"
              />
            </div>
          )}
        </div>

        {permissions.canExportData && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => runCashbookPdf(false)}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <FileDown className="w-3.5 h-3.5" />
              {exportingPdf ? (pdfProgress ? `PDF ${pdfProgress}` : '...') : 'PDF'}
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => runCashbookPdf(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 disabled:opacity-60 px-2.5 py-1.5 text-xs font-semibold text-white"
            >
              <Share2 className="w-3.5 h-3.5" /> {isUr ? 'شیئر' : 'Share'}
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> {isUr ? 'ایکسل' : 'Excel'}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={() => triggerPrint(exportFileBase)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
            >
              <Printer className="w-3.5 h-3.5" /> {isUr ? 'پرنٹ' : 'Print'}
            </button>
          </div>
        )}
      </div>

      {/* 4 Compact Monitoring Cards (clean & minimal) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-3">
          <p className="text-[11px] font-medium text-slate-500">
            {isUr ? `کل اخراجات / ${monitor.days} دن` : `Total Expenses / ${monitor.days} Days`}
          </p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(monitor.totalExp, cur)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-3">
          <p className="text-[11px] font-medium text-slate-500">
            {isUr ? 'سپلائر کو کل ادائیگی' : 'Total Supplier Paid'}
          </p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
            {formatMoney(monitor.totalSupplier, cur)}
          </p>
        </div>

        <div className={`rounded-xl border px-3.5 py-3 ${monitor.netDiff >= 0 ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20' : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/20'}`}>
          <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
            {isUr ? 'مجموعی فرق (Net Diff)' : 'Net Diff'}
          </p>
          <p className={`mt-1 text-lg font-bold font-mono tabular-nums ${monitor.netDiff >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
            {monitor.netDiff >= 0 ? '+' : ''}{formatMoney(monitor.netDiff, cur)}
          </p>
        </div>

        <div className="rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/60 dark:bg-teal-950/30 px-3.5 py-3">
          <p className="text-[11px] font-medium text-teal-800 dark:text-teal-300">
            {isUr ? 'کل دکان فروخت' : 'Total Shop Sale'}
          </p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-teal-800 dark:text-teal-200">
            {formatMoney(monitor.totalSale, cur)}
          </p>
        </div>
      </div>

      {/* Single Clean Search Bar */}
      <div className="no-print flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isUr ? 'تاریخ، دن، آئٹم، یا سپلائر تلاش کریں...' : 'Search date, day, item, or supplier...'}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-9 pe-3 py-2 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          {sortDir === 'desc' ? (isUr ? 'نئے پہلے' : 'Newest First') : (isUr ? 'پرانے پہلے' : 'Oldest First')}
        </button>
      </div>

      {/* Full 11-Column Cashbook Monitoring Table (Click ANY row to open Editor Modal) */}
      <div className="print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-[11px] text-slate-600 dark:text-slate-300">
              <th className="px-3 py-2.5 text-start font-semibold whitespace-nowrap">{isUr ? 'تاریخ / دن' : 'Date / Day'}</th>
              <th className="px-3 py-2.5 text-start font-semibold min-w-[160px]">{isUr ? 'اشیاء / سپلائر' : 'Items / Supplier'}</th>
              <th className="px-3 py-2.5 text-end font-semibold whitespace-nowrap">{isUr ? 'اخراجات' : 'Expenses'}</th>
              <th className="px-3 py-2.5 text-end font-semibold whitespace-nowrap">{isUr ? 'سپلائر' : 'Supplier'}</th>
              <th className="px-3 py-2.5 text-end font-semibold whitespace-nowrap">{isUr ? 'آؤٹ فلو' : 'Outflow'}</th>
              <th className="px-3 py-2.5 text-end font-semibold whitespace-nowrap">{isUr ? 'اضافی خرچہ' : 'Extra Exp'}</th>
              <th className="px-3 py-2.5 text-end font-semibold whitespace-nowrap">{isUr ? 'صبح جیب' : 'Pocket Morning'}</th>
              <th className="px-3 py-2.5 text-end font-semibold whitespace-nowrap">{isUr ? 'رات جیب' : 'Pocket Night'}</th>
              <th className="px-3 py-2.5 text-end font-semibold whitespace-nowrap">{isUr ? 'فرق' : 'Difference'}</th>
              <th className="px-3 py-2.5 text-end font-semibold whitespace-nowrap">{isUr ? 'ایزی پیسہ' : 'EasyPaisa'}</th>
              <th className="px-3 py-2.5 text-end font-semibold whitespace-nowrap">{isUr ? 'دکان فروخت' : 'Shop Sale'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={11} className="px-4 py-12 text-center text-sm text-slate-400">
                  {isUr
                    ? 'کوئی روزنامچہ ریکارڈ نہیں ملا۔ اوپر "آج شامل کریں" پر کلک کریں۔'
                    : 'No Cashbook records found. Tap "Add Today" above to start.'}
                </td>
              </tr>
            ) : (
              filteredRows.map((r) => {
                const wd = getWeekdayLabel(r.day.date, isUr);
                const isTodayRow = r.day.date === today;
                return (
                  <tr
                    key={r.day.id || r.day.date}
                    onClick={() => openDayModal(r.day.date)}
                    className={`cursor-pointer transition-colors hover:bg-teal-50/60 dark:hover:bg-slate-800/60 ${
                      isTodayRow ? 'bg-teal-50/30 dark:bg-teal-950/20' : ''
                    }`}
                  >
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{r.day.date}</div>
                      <div className="text-[10px] text-slate-500">{wd}</div>
                    </td>
                    <td className="px-3 py-2.5 max-w-[240px]">
                      <div className="truncate text-slate-800 dark:text-slate-200" title={r.itemsSupplierLabel || r.day.note || ''}>
                        {r.itemsSupplierLabel || '—'}
                      </div>
                      {r.day.note && r.day.note !== r.itemsSupplierLabel && (
                        <div className="text-[10px] text-slate-400 truncate" title={r.day.note}>
                          {r.day.note}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-end font-mono tabular-nums whitespace-nowrap">{formatMoney(r.expenses, cur)}</td>
                    <td className="px-3 py-2.5 text-end font-mono tabular-nums whitespace-nowrap text-indigo-700 dark:text-indigo-400">{formatMoney(r.supplier, cur)}</td>
                    <td className="px-3 py-2.5 text-end font-mono tabular-nums whitespace-nowrap font-semibold">{formatMoney(r.outflow, cur)}</td>
                    <td className="px-3 py-2.5 text-end font-mono tabular-nums whitespace-nowrap text-amber-700 dark:text-amber-400">{formatMoney(r.extraExp, cur)}</td>
                    <td className="px-3 py-2.5 text-end font-mono tabular-nums whitespace-nowrap">{formatMoney(r.pocketMorning, cur)}</td>
                    <td className="px-3 py-2.5 text-end font-mono tabular-nums whitespace-nowrap">{formatMoney(r.pocketNight, cur)}</td>
                    <td className={`px-3 py-2.5 text-end font-mono tabular-nums whitespace-nowrap font-bold ${r.difference >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {r.difference >= 0 ? '+' : ''}{formatMoney(r.difference, cur)}
                    </td>
                    <td className="px-3 py-2.5 text-end font-mono tabular-nums whitespace-nowrap text-emerald-700 dark:text-emerald-400">{formatMoney(r.easypaisa, cur)}</td>
                    <td className="px-3 py-2.5 text-end font-mono tabular-nums whitespace-nowrap font-bold text-teal-700 dark:text-teal-300">
                      {formatMoney(r.shopSale, cur)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Day Entry / Edit Modal — ONLY opens when user taps Add Today, Edit Today, or a date row */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
            {/* Modal Header */}
            <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {data.roznamcha.some((r) => r.date === editDate)
                    ? (isUr ? 'روزنامچہ میں ترمیم' : 'Edit Cashbook Day')
                    : (isUr ? 'نیا روزنامچہ اندراج' : 'Add Cashbook Day')}
                </h3>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => openDayModal(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs font-mono"
                />
                <span className="text-xs font-medium text-teal-700 dark:text-teal-400">
                  {getWeekdayLabel(editDate, isUr)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Pocket Morning / Night / EasyPaisa / Bank */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <MathInput
                    label={isUr ? 'صبح جیب (Pocket Morning)' : 'Pocket at Morning'}
                    value={pocketMorning}
                    onChange={setPocketMorning}
                    prefix={cur}
                  />
                  {prevNightHint && (
                    <button
                      type="button"
                      onClick={() => setPocketMorning(prevNightHint.amount)}
                      className="mt-1 text-[10px] text-teal-700 dark:text-teal-400 hover:underline font-mono"
                    >
                      {isUr
                        ? `گزشتہ رات (${prevNightHint.date}): ${formatMoney(prevNightHint.amount, cur)}`
                        : `Prev night (${prevNightHint.date}): ${formatMoney(prevNightHint.amount, cur)}`}
                    </button>
                  )}
                </div>
                <MathInput
                  label={isUr ? 'رات جیب (Pocket Night)' : 'Pocket at Night'}
                  value={pocketNight}
                  onChange={setPocketNight}
                  prefix={cur}
                />
                <MathInput
                  label={isUr ? 'ایزی پیسہ (EasyPaisa)' : 'EasyPaisa'}
                  value={easypaisa}
                  onChange={setEasypaisa}
                  prefix={cur}
                />
                <MathInput
                  label={isUr ? 'بینک / دیگر آؤٹ فلو' : 'Bank / Other Outflow'}
                  value={otherOutflow}
                  onChange={setOtherOutflow}
                  prefix={cur}
                />
              </div>

              {/* Daily Expense Items (Editable + Smart Food/Masham Detection) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
                    <UtensilsCrossed className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                    {isUr ? 'آئٹمز اور روزانہ کے اخراجات' : 'Daily Expense Items'}
                  </h4>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {isUr ? 'مشام:' : 'Food/Masham:'} {formatMoney(modalMashamTotal, cur)}
                    </span>
                    <span className="font-bold">
                      {isUr ? 'کل اخراجات:' : 'Shop Exp:'} {formatMoney(activeShopExp, cur)}
                    </span>
                    <span className="text-amber-700 dark:text-amber-400">
                      {isUr ? 'اضافی:' : 'Extra:'} {formatMoney(activeExtraExp, cur)}
                    </span>
                  </div>
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useAutoExpenses}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setUseAutoExpenses(checked);
                      if (!checked) {
                        setManualShopExp(modalAutoShop);
                        setManualExtraExp(modalAutoExtra);
                      }
                    }}
                    className="accent-teal-700"
                  />
                  <span>
                    {isUr
                      ? 'آئٹمز کے ٹوٹل سے خودکار جمع رکھیں'
                      : 'Auto-total Expenses & Extra Exp from itemized entries below'}
                  </span>
                </label>

                {!useAutoExpenses && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <MathInput label={isUr ? 'دکان اخراجات (مجموعی)' : 'Expenses (Manual Total)'} value={manualShopExp} onChange={setManualShopExp} prefix={cur} />
                    <MathInput label={isUr ? 'اضافی خرچہ (مجموعی)' : 'Extra Exp (Manual Total)'} value={manualExtraExp} onChange={setManualExtraExp} prefix={cur} />
                  </div>
                )}

                {/* Add Expense Item Row */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      value={expTitle}
                      onChange={(e) => {
                        setExpTitle(e.target.value);
                        if (!e.target.value.trim()) setExpManualCat(false);
                      }}
                      placeholder={isUr ? 'مثلاً سبزی، پیاز، گوشت، چائے...' : 'e.g. Sabzi, Pyaz, Gosht, Tea...'}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                    />
                    {expTitle.trim() && smartMatch.isAutoDetected && (
                      <p className="mt-1 text-[10px] text-teal-700 dark:text-teal-400 flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        {getExpenseCategoryLabel(smartMatch.category, lang)} ({smartMatch.matchedKeyword})
                      </p>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <MathInput value={expAmount} onChange={setExpAmount} prefix={cur} placeholder={isUr ? 'رقم' : 'Amount'} />
                  </div>
                  <select
                    value={expCategory}
                    onChange={(e) => {
                      setExpCategory(e.target.value);
                      setExpManualCat(true);
                    }}
                    className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{getExpenseCategoryLabel(c, lang)}</option>
                    ))}
                  </select>
                  <select
                    value={expScope}
                    onChange={(e) => setExpScope(e.target.value as 'shop' | 'extra')}
                    className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                  >
                    <option value="shop">{isUr ? 'دکان' : 'Expense'}</option>
                    <option value="extra">{isUr ? 'اضافی / تنخواہ' : 'Extra Exp'}</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddModalExpense}
                    className="sm:col-span-1 inline-flex items-center justify-center rounded-lg bg-teal-700 hover:bg-teal-800 px-2.5 py-1.5 text-xs font-semibold text-white"
                    title={isUr ? 'شامل کریں' : 'Add'}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {modalExpenses.length > 0 && (
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    {modalExpenses.map((e) => {
                      if (editingExpId === e.id) {
                        return (
                          <div key={e.id} className="p-2 bg-teal-50/50 dark:bg-teal-950/20 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                            <input type="text" value={editExpTitle} onChange={(ev) => setEditExpTitle(ev.target.value)} className="sm:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs" />
                            <div className="sm:col-span-2"><MathInput value={editExpAmount} onChange={setEditExpAmount} prefix={cur} /></div>
                            <select value={editExpCategory} onChange={(ev) => setEditExpCategory(ev.target.value)} className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs">
                              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{getExpenseCategoryLabel(c, lang)}</option>)}
                            </select>
                            <select value={editExpScope} onChange={(ev) => setEditExpScope(ev.target.value as 'shop' | 'extra')} className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs">
                              <option value="shop">{isUr ? 'دکان' : 'Expense'}</option>
                              <option value="extra">{isUr ? 'اضافی' : 'Extra'}</option>
                            </select>
                            <div className="sm:col-span-1 flex justify-end gap-1">
                              <button type="button" onClick={() => handleSaveModalExpEdit(e)} className="rounded bg-teal-700 p-1 text-white"><Check className="w-3.5 h-3.5" /></button>
                              <button type="button" onClick={() => setEditingExpId(null)} className="rounded border border-slate-300 p-1"><X className="w-3.5 h-3.5" /></button>
                            </div>
                          </div>
                        );
                      }
                      return (
                        <div key={e.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-medium truncate">{e.title}</span>
                            <span className="text-[10px] text-slate-500">{getExpenseCategoryLabel(e.category, lang)}</span>
                            {e.scope === 'extra' && <span className="text-[10px] text-amber-600">{isUr ? 'اضافی' : 'Extra'}</span>}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono font-semibold">{formatMoney(e.amount, cur)}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingExpId(e.id);
                                setEditExpTitle(e.title);
                                setEditExpAmount(e.amount);
                                setEditExpCategory(e.category);
                                setEditExpScope(e.scope);
                              }}
                              className="text-teal-700 dark:text-teal-400"
                              aria-label="Edit item"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => softDelete('expense', e.id)}
                              className="text-rose-600"
                              aria-label="Delete item"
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

              {/* Supplier Payments Section (Editable) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
                    <Truck className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                    {isUr ? 'سپلائر ادائیگیاں' : 'Supplier Payments'}
                  </h4>
                  <span className="text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-400">
                    {isUr ? 'کل سپلائر:' : 'Total Supplier:'} {formatMoney(activeSupplierPaid, cur)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    list="cashbook-suppliers"
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    placeholder={isUr ? 'سپلائر کا نام...' : 'Supplier name...'}
                    className="sm:col-span-5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                  />
                  <datalist id="cashbook-suppliers">
                    {supplierOptions.map((name) => <option key={name} value={name} />)}
                  </datalist>
                  <div className="sm:col-span-3">
                    <MathInput value={supAmt} onChange={setSupAmt} prefix={cur} placeholder={isUr ? 'رقم' : 'Amount'} />
                  </div>
                  <input
                    type="text"
                    value={supNote}
                    onChange={(e) => setSupNote(e.target.value)}
                    placeholder={isUr ? 'نوٹ (اختیاری)' : 'Note (optional)'}
                    className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddSupplierPayment}
                    className="sm:col-span-1 inline-flex items-center justify-center rounded-lg bg-indigo-700 hover:bg-indigo-800 px-2.5 py-1.5 text-xs font-semibold text-white"
                    title={isUr ? 'سپلائر ادائیگی شامل کریں' : 'Add supplier payment'}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {supplierPayments.length > 0 && (
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    {supplierPayments.map((sp) => {
                      if (editingSupId === sp.id) {
                        return (
                          <div key={sp.id} className="p-2 bg-indigo-50/50 dark:bg-indigo-950/20 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                            <input type="text" value={editSupName} onChange={(ev) => setEditSupName(ev.target.value)} className="sm:col-span-5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs" />
                            <div className="sm:col-span-3"><MathInput value={editSupAmt} onChange={setEditSupAmt} prefix={cur} /></div>
                            <input type="text" value={editSupNote} onChange={(ev) => setEditSupNote(ev.target.value)} className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs" />
                            <div className="sm:col-span-1 flex justify-end gap-1">
                              <button type="button" onClick={handleSaveSupplierEdit} className="rounded bg-indigo-700 p-1 text-white"><Check className="w-3.5 h-3.5" /></button>
                              <button type="button" onClick={() => setEditingSupId(null)} className="rounded border border-slate-300 p-1"><X className="w-3.5 h-3.5" /></button>
                            </div>
                          </div>
                        );
                      }
                      return (
                        <div key={sp.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span className="font-medium">{sp.name}</span>
                            {sp.note && <span className="text-[11px] text-slate-400"> · {sp.note}</span>}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-400">{formatMoney(sp.amount, cur)}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSupId(sp.id);
                                setEditSupName(sp.name);
                                setEditSupAmt(sp.amount);
                                setEditSupNote(sp.note || '');
                              }}
                              className="text-teal-700 dark:text-teal-400"
                              aria-label="Edit supplier payment"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setSupplierPayments((prev) => prev.filter((x) => x.id !== sp.id))}
                              className="text-rose-600"
                              aria-label="Delete supplier payment"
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

              {/* Live Calculated Summary Strip */}
              <div className="grid grid-cols-3 gap-3 rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/70 dark:bg-teal-950/30 p-3.5 text-xs">
                <div>
                  <span className="block text-[11px] text-slate-600 dark:text-slate-400">{isUr ? 'کل آؤٹ فلو' : 'Total Outflow'}</span>
                  <span className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">{formatMoney(modalOutflow, cur)}</span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-600 dark:text-slate-400">{isUr ? 'فرق (رات − صبح)' : 'Difference'}</span>
                  <span className={`font-mono text-base font-bold ${modalDiff >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {modalDiff >= 0 ? '+' : ''}{formatMoney(modalDiff, cur)}
                  </span>
                </div>
                <div className="text-end">
                  <span className="block text-[11px] text-teal-800 dark:text-teal-300 font-semibold">{isUr ? 'دکان فروخت' : 'Shop Sale'}</span>
                  <span className="font-mono text-xl font-extrabold text-teal-900 dark:text-teal-100">{formatMoney(modalShopSale, cur)}</span>
                </div>
              </div>

              {/* Closing Note + Quick Links + Save */}
              <div className="space-y-3">
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={isUr ? 'اس دن کا نوٹ (اختیاری)...' : 'Closing note for this day (optional)...'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {setModalOpen(false); navigateTo('expenses', {date: editDate});}}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Link2 className="w-3 h-3 text-teal-700 dark:text-teal-400" />
                      {isUr ? 'اخراجات' : 'Expenses'} ({modalExpenses.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {setModalOpen(false); navigateTo('diary', {date: editDate});}}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Link2 className="w-3 h-3 text-teal-700 dark:text-teal-400" />
                      {isUr ? 'ڈائری' : 'Diary'} ({data.diary.filter((d) => d.date === editDate).length})
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium"
                    >
                      {isUr ? 'منسوخ کریں' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveModal}
                      className="rounded-lg bg-teal-700 hover:bg-teal-800 px-6 py-2 text-xs font-bold text-white"
                    >
                      {isUr ? 'محفوظ کریں' : 'Save Day'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
