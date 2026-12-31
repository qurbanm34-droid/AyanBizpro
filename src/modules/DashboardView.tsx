import React, {useMemo, useState} from 'react';
import {
  ShoppingCart,
  Package,
  BookOpen,
  Truck,
  Landmark,
  Receipt,
  CalendarCheck2,
  BarChart3,
  NotebookPen,
  Bot,
  Trash2,
  Settings,
  Search,
  ArrowLeftRight,
  SlidersHorizontal,
} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import type {ModuleId, UiScale} from '../types/erp';
import {formatMoney} from '../utils/mathEval';
import {moduleLabel, t} from '../utils/i18n';
import {todayIso} from '../utils/export';

const MODULE_META: Record<
  Exclude<ModuleId, 'dashboard'>,
  {icon: React.FC<{className?: string}>; descEn: string; descUr: string; tint: string}
> = {
  pos: {icon: ShoppingCart, descEn: 'Fast billing & returns', descUr: 'فوری بلنگ اور واپسی', tint: 'text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60'},
  stock: {icon: Package, descEn: 'Inventory & barcodes', descUr: 'اسٹاک اور بارکوڈز', tint: 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800/80'},
  khata: {icon: BookOpen, descEn: 'Customer & supplier ledger', descUr: 'کسٹمر و سپلائر کھاتہ', tint: 'text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60'},
  purchases: {icon: Truck, descEn: 'Supplier bills & returns', descUr: 'خریداری بل اور واپسی', tint: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50'},
  roznamcha: {icon: CalendarCheck2, descEn: 'Daily cashbook & sale', descUr: 'روزنامچہ اور سیل', tint: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50'},
  expenses: {icon: Receipt, descEn: 'Shop & salary expenses', descUr: 'دکان اور تنخواہ اخراجات', tint: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50'},
  cashbank: {icon: Landmark, descEn: 'Accounts & transfers', descUr: 'کیش، بینک اور ٹرانسفر', tint: 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800/80'},
  reports: {icon: BarChart3, descEn: 'Profit, Excel & PDF', descUr: 'منافع، ایکسل اور پی ڈی ایف', tint: 'text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60'},
  diary: {icon: NotebookPen, descEn: 'Notes, voice & photos', descUr: 'نوٹس، وائس اور تصاویر', tint: 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800/80'},
  ai: {icon: Bot, descEn: 'Smart assistant & OCR', descUr: 'اسمارٹ اسسٹنٹ اور او سی آر', tint: 'text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60'},
  trash: {icon: Trash2, descEn: 'Deleted items & restore', descUr: 'حذف شدہ ریکارڈ بحالی', tint: 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/80'},
  settings: {icon: Settings, descEn: 'Profiles, sync & lock', descUr: 'پروفائل، سنک اور لاک', tint: 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800/80'},
};

export const DashboardView: React.FC = () => {
  const {
    settings,
    updateSettings,
    activeBusiness,
    data,
    setActiveModule,
    globalSearch,
    setGlobalSearch,
  } = useERP();
  const [customizeMode, setCustomizeMode] = useState(false);

  const lang = settings.language;
  const cur = activeBusiness.currencySymbol;
  const today = todayIso();

  const metrics = useMemo(() => {
    const todayInvoices = data.invoices.filter((i) => i.date === today);
    const todaySales = todayInvoices.reduce((s, i) => s + (i.kind === 'return' ? -i.total : i.total), 0);
    const todayProfit = todayInvoices.reduce((s, i) => s + (i.kind === 'return' ? -i.profit : i.profit), 0);
    const cashInHand = data.accounts.reduce((s, a) => s + a.balance, 0);
    const udharReceivable = data.parties
      .filter((p) => p.kind === 'customer' && p.balance > 0)
      .reduce((s, p) => s + p.balance, 0);
    const supplierPayable = data.parties
      .filter((p) => p.kind === 'supplier' && p.balance > 0)
      .reduce((s, p) => s + p.balance, 0);
    const lowStockCount = data.products.filter((p) => !p.archived && p.stockQty <= p.minStock).length;
    const stockValue = data.products
      .filter((p) => !p.archived)
      .reduce((s, p) => s + Math.max(0, p.stockQty) * p.costPrice, 0);
    const todayExpenses = data.expenses.filter((e) => e.date === today).reduce((s, e) => s + e.amount, 0);
    return {todaySales, todayProfit, cashInHand, udharReceivable, supplierPayable, lowStockCount, stockValue, todayExpenses};
  }, [data, today]);

  const searchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return null;
    return {
      products: data.products.filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode.includes(q)).slice(0, 5),
      parties: data.parties.filter((p) => p.name.toLowerCase().includes(q) || p.phone.includes(q)).slice(0, 5),
      invoices: data.invoices.filter((i) => i.number.toLowerCase().includes(q) || i.partyName.toLowerCase().includes(q)).slice(0, 5),
      diary: data.diary.filter((d) => d.title.toLowerCase().includes(q) || d.body.toLowerCase().includes(q)).slice(0, 3),
    };
  }, [globalSearch, data]);

  const cardSizeClass =
    settings.cardLayoutSize === 'sm'
      ? 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2.5'
      : settings.cardLayoutSize === 'lg'
        ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4'
        : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3';

  const moveModule = (idx: number, dir: -1 | 1) => {
    const order = [...settings.moduleOrder];
    const target = idx + dir;
    if (target < 0 || target >= order.length) return;
    [order[idx], order[target]] = [order[target], order[idx]];
    updateSettings({moduleOrder: order});
  };

  return (
    <div className="space-y-6">
      {/* Global Search + Adjustable Layout/Font Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto w-4 h-4 text-slate-400" />
          <input
            type="search"
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            placeholder={t('searchPlaceholder', lang)}
            className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ps-10 pe-4 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
            {(['compact', 'normal', 'large', 'xlarge'] as UiScale[]).map((sc) => (
              <button
                key={sc}
                type="button"
                onClick={() => updateSettings({uiScale: sc})}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  settings.uiScale === sc
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {sc === 'compact' ? 'A-' : sc === 'normal' ? 'A' : sc === 'large' ? 'A+' : 'A++'}
              </button>
            ))}
          </div>
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
            {(['sm', 'md', 'lg'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => updateSettings({cardLayoutSize: sz})}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md uppercase transition-colors ${
                  settings.cardLayoutSize === sz
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setCustomizeMode((c) => !c)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              customizeMode
                ? 'border-teal-700 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                : 'border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{customizeMode ? 'Done' : 'Arrange'}</span>
          </button>
        </div>
      </div>

      {/* Global Search Results */}
      {searchResults && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Search Results · "{globalSearch}"
            </h2>
            <button type="button" onClick={() => setGlobalSearch('')} className="text-xs text-teal-700 dark:text-teal-400 hover:underline">
              Clear
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1.5">Products ({searchResults.products.length})</p>
              {searchResults.products.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveModule('stock')}
                  className="w-full text-start px-2.5 py-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between"
                >
                  <span className="truncate font-medium">{p.name}</span>
                  <span className="text-xs font-mono tabular-nums text-slate-500 ms-2">{formatMoney(p.salePrice, cur)}</span>
                </button>
              ))}
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1.5">Khata Parties ({searchResults.parties.length})</p>
              {searchResults.parties.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveModule('khata')}
                  className="w-full text-start px-2.5 py-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between"
                >
                  <span className="truncate font-medium">{p.name}</span>
                  <span className="text-xs font-mono tabular-nums text-slate-500 ms-2">{formatMoney(p.balance, cur)}</span>
                </button>
              ))}
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1.5">Invoices ({searchResults.invoices.length})</p>
              {searchResults.invoices.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => setActiveModule('pos')}
                  className="w-full text-start px-2.5 py-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between"
                >
                  <span className="truncate font-medium">{i.number} · {i.partyName}</span>
                  <span className="text-xs font-mono tabular-nums text-slate-500 ms-2">{formatMoney(i.total, cur)}</span>
                </button>
              ))}
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1.5">Diary ({searchResults.diary.length})</p>
              {searchResults.diary.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setActiveModule('diary')}
                  className="w-full text-start px-2.5 py-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <p className="truncate font-medium">{d.title}</p>
                  <p className="text-xs text-slate-500">{d.date}</p>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Adjustable Square Quick-Action & Module Cards (Top as requested) */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('quickActions', lang)}
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {activeBusiness.name} · {activeBusiness.ownerName}
          </span>
        </div>
        <div className={`grid ${cardSizeClass}`}>
          {settings.moduleOrder.map((modId, idx) => {
            if (modId === 'dashboard') return null;
            const meta = MODULE_META[modId];
            if (!meta) return null;
            const Icon = meta.icon;
            return (
              <div
                key={modId}
                className="relative group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-colors hover:border-teal-600/60 dark:hover:border-teal-500/60"
              >
                <button
                  type="button"
                  onClick={() => setActiveModule(modId)}
                  className={`erp-card-btn w-full h-full flex flex-col items-start justify-between p-4 text-start rounded-2xl ${
                    settings.cardLayoutSize === 'sm' ? 'p-3 min-h-[84px]' : ''
                  }`}
                >
                  <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${meta.tint}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="mt-3 w-full">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 leading-snug truncate">
                      {moduleLabel(modId, lang)}
                    </p>
                    {settings.cardLayoutSize !== 'sm' && (
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {lang === 'ur' ? meta.descUr : meta.descEn}
                      </p>
                    )}
                  </div>
                </button>
                {customizeMode && (
                  <div className="absolute top-2 end-2 flex items-center gap-1 rounded-lg bg-slate-900/90 p-1 text-white">
                    <button
                      type="button"
                      onClick={() => moveModule(idx, -1)}
                      className="p-1 hover:bg-white/20 rounded"
                      title="Move earlier"
                    >
                      <ArrowLeftRight className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveModule(idx, 1)}
                      className="px-1.5 text-[10px] font-mono hover:bg-white/20 rounded"
                      title="Move later"
                    >
                      →
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Financial Overview BELOW Quick Actions */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('financialOverview', lang)}
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{today}</span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {[
            {label: t('todaySales', lang), value: formatMoney(metrics.todaySales, cur), sub: `${data.invoices.filter((i) => i.date === today).length} bills`, onClick: () => setActiveModule('pos')},
            {label: t('todayProfit', lang), value: formatMoney(metrics.todayProfit, cur), sub: `Expenses: ${formatMoney(metrics.todayExpenses, cur)}`, onClick: () => setActiveModule('reports')},
            {label: t('cashInHand', lang), value: formatMoney(metrics.cashInHand, cur), sub: `${data.accounts.length} accounts`, onClick: () => setActiveModule('cashbank')},
            {label: t('udharReceivable', lang), value: formatMoney(metrics.udharReceivable, cur), sub: `${data.parties.filter((p) => p.kind === 'customer').length} customers`, onClick: () => setActiveModule('khata')},
            {label: t('supplierPayable', lang), value: formatMoney(metrics.supplierPayable, cur), sub: `${data.parties.filter((p) => p.kind === 'supplier').length} suppliers`, onClick: () => setActiveModule('purchases')},
            {label: t('stockValue', lang), value: formatMoney(metrics.stockValue, cur), sub: `${data.products.filter((p) => !p.archived).length} items`, onClick: () => setActiveModule('stock')},
            {label: t('lowStockAlerts', lang), value: String(metrics.lowStockCount), sub: metrics.lowStockCount > 0 ? 'Needs restock' : 'All stocked', onClick: () => setActiveModule('stock'), warn: metrics.lowStockCount > 0},
            {label: t('roznamcha', lang), value: formatMoney(data.roznamcha.find((r) => r.date === today)?.calculatedSale || 0, cur), sub: data.roznamcha.find((r) => r.date === today) ? (lang === 'ur' ? 'آج محفوظ' : 'Saved today') : (lang === 'ur' ? 'روزنامچہ کھولیں' : 'Open Cashbook'), onClick: () => setActiveModule('roznamcha')},
          ].map((stat) => (
            <button
              key={stat.label}
              type="button"
              onClick={stat.onClick}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-start transition-colors hover:border-teal-600/50 dark:hover:border-teal-500/50"
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">{stat.label}</p>
              <p className={`mt-1.5 text-xl font-bold font-mono tabular-nums truncate ${stat.warn ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'}`}>
                {stat.value}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">{stat.sub}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Recent Activity */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent Bills</h3>
          <button
            type="button"
            onClick={() => setActiveModule('pos')}
            className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
          >
            {t('newSale', lang)}
          </button>
        </div>
        {data.invoices.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {lang === 'ur' ? 'ابھی کوئی بل نہیں بنا۔ نیا بل بنانے یا اسٹاک شامل کرنے کے لیے اوپر کلک کریں۔' : 'No invoices yet. Add products in Stock or create your first bill in POS Sale.'}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => setActiveModule('stock')} className="erp-btn rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                {t('addProduct', lang)}
              </button>
              <button type="button" onClick={() => setActiveModule('pos')} className="erp-btn rounded-lg bg-teal-700 text-sm font-medium text-white hover:bg-teal-800">
                {t('newSale', lang)}
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-2.5 text-start font-medium">Bill</th>
                  <th className="px-4 py-2.5 text-start font-medium">Customer</th>
                  <th className="px-4 py-2.5 text-start font-medium">Date</th>
                  <th className="px-4 py-2.5 text-end font-medium">Total</th>
                  <th className="px-4 py-2.5 text-end font-medium">Udhar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.invoices.slice(0, 6).map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-2.5 font-mono text-xs font-medium">{inv.number} · {inv.kind === 'return' ? 'Return' : 'Sale'}</td>
                    <td className="px-4 py-2.5">{inv.partyName}</td>
                    <td className="px-4 py-2.5 text-xs font-mono text-slate-500">{inv.date}</td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums font-medium">{formatMoney(inv.total, cur)}</td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums text-amber-700 dark:text-amber-400">{inv.udharAmount > 0 ? formatMoney(inv.udharAmount, cur) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
