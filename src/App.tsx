import React, {useMemo, useState} from 'react';
import {
  Home,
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
  Menu,
  X,
  Sun,
  Moon,
  Bell,
  Lock,
  Cloud,
  CloudOff,
} from 'lucide-react';
import {ERPProvider, useERP} from './store/ERPContext';
import {APP_BRAND} from './config/branding';
import {ErrorBoundary} from './components/ErrorBoundary';
import {AppLockScreen} from './components/AppLockScreen';
import {StartupAuthGate} from './components/StartupAuthGate';
import {ThemePicker} from './components/ThemePicker';
import {isDarkTheme, toggleLightDarkTheme} from './config/themes';
import {OfflineIndicator, PWAInstallButton} from './components/PWAComponents';
import {DashboardView} from './modules/DashboardView';
import {POSView} from './modules/POSView';
import {StockView} from './modules/StockView';
import {PurchasesView} from './modules/PurchasesView';
import {KhataView} from './modules/KhataView';
import {CashBankView} from './modules/CashBankView';
import {ExpensesView} from './modules/ExpensesView';
import {RoznamchaView} from './modules/RoznamchaView';
import {ReportsView} from './modules/ReportsView';
import {DiaryView} from './modules/DiaryView';
import {AIAssistantView} from './modules/AIAssistantView';
import {TrashView} from './modules/TrashView';
import {SettingsView} from './modules/SettingsView';
import type {ModuleId} from './types/erp';
import {moduleLabel, t} from './utils/i18n';
import {todayIso} from './utils/export';

const NAV_ITEMS: {id: ModuleId; icon: React.FC<{className?: string}>}[] = [
  {id: 'dashboard', icon: Home},
  {id: 'pos', icon: ShoppingCart},
  {id: 'stock', icon: Package},
  {id: 'khata', icon: BookOpen},
  {id: 'purchases', icon: Truck},
  {id: 'roznamcha', icon: CalendarCheck2},
  {id: 'expenses', icon: Receipt},
  {id: 'cashbank', icon: Landmark},
  {id: 'reports', icon: BarChart3},
  {id: 'diary', icon: NotebookPen},
  {id: 'ai', icon: Bot},
  {id: 'trash', icon: Trash2},
  {id: 'settings', icon: Settings},
];

const MOBILE_BOTTOM_TABS: {id: ModuleId; icon: React.FC<{className?: string}>}[] = [
  {id: 'dashboard', icon: Home},
  {id: 'pos', icon: ShoppingCart},
  {id: 'stock', icon: Package},
  {id: 'khata', icon: BookOpen},
];

const AppShell: React.FC = () => {
  const {
    activeModule,
    setActiveModule,
    navigateTo,
    settings,
    updateSettings,
    activeBusiness,
    businesses,
    switchBusiness,
    data,
    user,
    syncState,
    serverUser,
    authReady,
    pendingSyncCount,
    loginWithGoogle,
    isLocked,
    setIsLocked,
    toast,
  } = useERP();

  const [moreOpen, setMoreOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [offlineBypass, setOfflineBypass] = useState<boolean>(() => {
    try {
      if (new URLSearchParams(window.location.search).get('joinCode')) return false;
      return localStorage.getItem('ipkbizpro_started_offline_v1') === '1';
    } catch {
      return false;
    }
  });

  // Reset offline bypass once user logs in so logging out later returns cleanly to Registration screen
  React.useEffect(() => {
    if (serverUser || user) {
      setOfflineBypass(false);
      try {
        localStorage.removeItem('ipkbizpro_started_offline_v1');
      } catch {
        // ignore
      }
    }
  }, [serverUser, user]);

  const lang = settings.language;

  React.useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get('joinCode')) {
        navigateTo('settings', {tab: 'sync'});
      }
    } catch {
      // ignore
    }
  }, [navigateTo]);

  const alerts = useMemo(() => {
    const list: {title: string; detail: string; module: ModuleId}[] = [];
    const today = todayIso();
    if (activeBusiness.notifications.lowStock) {
      const low = data.products.filter((p) => !p.archived && p.stockQty <= p.minStock);
      if (low.length > 0) {
        list.push({title: `${low.length} Low Stock Item(s)`, detail: low.slice(0, 3).map((x) => x.name).join(', '), module: 'stock'});
      }
    }
    if (activeBusiness.notifications.overdueUdhar) {
      const overdue = data.parties.filter((p) => p.kind === 'customer' && p.balance > 0 && p.dueDate && p.dueDate < today);
      if (overdue.length > 0) {
        list.push({title: `${overdue.length} Overdue Udhar`, detail: overdue.slice(0, 3).map((x) => x.name).join(', '), module: 'khata'});
      }
    }
    if (activeBusiness.notifications.supplierPayables) {
      const pay = data.parties.filter((p) => p.kind === 'supplier' && p.balance > 0);
      if (pay.length > 0) {
        list.push({title: `${pay.length} Supplier Payable(s)`, detail: 'Review supplier balances', module: 'purchases'});
      }
    }
    if (activeBusiness.notifications.failedSync && syncState === 'error') {
      list.push({title: 'Cloud Sync Needs Attention', detail: 'Working safely offline; tap to check sync settings', module: 'settings'});
    }
    return list;
  }, [activeBusiness.notifications, data.products, data.parties, syncState]);

  const hasJoinCodeInUrl = (() => {
    try {
      return Boolean(new URLSearchParams(window.location.search).get('joinCode'));
    } catch {
      return false;
    }
  })();

  if (authReady && !serverUser && !user && (!offlineBypass || hasJoinCodeInUrl)) {
    return (
      <StartupAuthGate
        onContinueOffline={() => {
          setOfflineBypass(true);
          try {
            localStorage.setItem('ipkbizpro_started_offline_v1', '1');
          } catch {
            // ignore
          }
        }}
      />
    );
  }

  if (isLocked && settings.pinEnabled && settings.pinHash) {
    return <AppLockScreen />;
  }

  const renderView = () => {
    switch (activeModule) {
      case 'dashboard': return <DashboardView />;
      case 'pos': return <POSView />;
      case 'stock': return <StockView />;
      case 'purchases': return <PurchasesView />;
      case 'khata': return <KhataView />;
      case 'cashbank': return <CashBankView />;
      case 'expenses': return <ExpensesView />;
      case 'roznamcha': return <RoznamchaView />;
      case 'reports': return <ReportsView />;
      case 'diary': return <DiaryView />;
      case 'ai': return <AIAssistantView />;
      case 'trash': return <TrashView />;
      case 'settings': return <SettingsView />;
      default: return <DashboardView />;
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden md:flex md:w-60 md:flex-col md:fixed md:inset-y-0 border-e border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 z-30">
        <div className="h-14 px-4 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
          <button type="button" onClick={() => setActiveModule('dashboard')} className="flex items-center gap-2.5 min-w-0">
            <img
              src={APP_BRAND.logoUrl}
              alt={APP_BRAND.name}
              className="w-8 h-8 rounded-lg object-contain shrink-0"
            />
            <span className="font-display font-extrabold text-base tracking-tight truncate whitespace-nowrap">
              {APP_BRAND.name}
            </span>
          </button>
        </div>

        {/* Multi-business selector */}
        <div className="p-3 border-b border-slate-100 dark:border-slate-800">
          <select
            value={activeBusiness.id}
            onChange={(e) => switchBusiness(e.target.value)}
            aria-label="Switch business"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs font-semibold truncate"
          >
            {businesses.filter((b) => !b.archived).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>

        <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {NAV_ITEMS.map(({id, icon: Icon}) => {
            const active = activeModule === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveModule(id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{moduleLabel(id, lang)}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <PWAInstallButton lang={lang} compact />
          {serverUser ? (
            <button
              type="button"
              onClick={() => navigateTo('settings', {tab: 'sync'})}
              className="w-full flex items-center justify-between gap-2 text-xs text-teal-700 dark:text-teal-400 px-2 py-1.5 rounded-lg bg-teal-50/70 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/50 truncate"
            >
              <span className="truncate font-mono">
                {serverUser.displayName || serverUser.username} ({serverUser.role})
              </span>
              {pendingSyncCount > 0 && <span className="font-mono text-[10px] text-amber-600 shrink-0">{pendingSyncCount}q</span>}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setOfflineBypass(false);
                try {
                  localStorage.removeItem('ipkbizpro_started_offline_v1');
                } catch {
                  // ignore
                }
              }}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-3 py-2 text-xs font-medium whitespace-nowrap"
            >
              <span>{lang === 'ur' ? 'رجسٹریشن / ڈیوائس لنک' : 'Register / Link Device'}</span>
            </button>
          )}
          {user ? (
            <button
              type="button"
              onClick={() => setActiveModule('settings')}
              className="w-full flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 truncate"
            >
              <Cloud className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{user.email}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={loginWithGoogle}
              className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <CloudOff className="w-3.5 h-3.5" />
              <span>{t('signInGoogle', lang)}</span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 md:ps-60">
        {/* Top Bar (compact 52px-56px height) */}
        <header className="no-print sticky top-0 z-20 h-14 flex items-center justify-between gap-4 px-4 md:px-6 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setActiveModule('dashboard')}
              className="md:hidden shrink-0"
              aria-label="Home"
            >
              <img
                src={APP_BRAND.logoUrl}
                alt={APP_BRAND.name}
                className="w-8 h-8 rounded-lg object-contain"
              />
            </button>
            <h1 className="text-base font-bold tracking-tight truncate whitespace-nowrap">
              {moduleLabel(activeModule, lang)}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hidden sm:flex">
              <PWAInstallButton lang={lang} compact />
            </div>
            <button
              type="button"
              onClick={() => updateSettings({language: lang === 'en' ? 'ur' : 'en'})}
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              title="Toggle English / Urdu"
            >
              {lang === 'en' ? 'اردو' : 'EN'}
            </button>
            <ThemePicker variant="popover" />
            <button
              type="button"
              onClick={() => updateSettings({theme: toggleLightDarkTheme(settings.theme)})}
              className="h-9 w-9 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label={lang === 'ur' ? 'لائٹ یا ڈارک موڈ تبدیل کریں' : 'Toggle light or dark mode'}
            >
              {isDarkTheme(settings.theme) ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setAlertsOpen((o) => !o)}
              className="relative h-9 w-9 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Alerts"
            >
              <Bell className="w-4 h-4" />
              {alerts.length > 0 && (
                <span className="absolute -top-1 -end-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-600 text-[10px] font-mono font-bold text-white flex items-center justify-center">
                  {alerts.length}
                </span>
              )}
            </button>
            {settings.pinEnabled && (
              <button
                type="button"
                onClick={() => setIsLocked(true)}
                className="h-9 w-9 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Lock App"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Alerts Popover */}
        {alertsOpen && (
          <div className="no-print fixed top-16 end-4 z-40 w-80 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-4 space-y-2">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm font-semibold">{t('alerts', lang)} ({alerts.length})</span>
              <button type="button" onClick={() => setAlertsOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            {alerts.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">Everything looks good.</p>
            ) : (
              alerts.map((a, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {setActiveModule(a.module); setAlertsOpen(false);}}
                  className="w-full text-start p-2.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">{a.title}</p>
                  <p className="text-xs text-slate-500 truncate">{a.detail}</p>
                </button>
              ))
            )}
          </div>
        )}

        {/* Active Module Content */}
        <main className="flex-1 p-4 md:p-6 pb-24 md:pb-8 max-w-[1440px] w-full mx-auto">
          {renderView()}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (5 evenly distributed thumb tabs) */}
      <nav className="no-print md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 h-16 pb-safe">
        {MOBILE_BOTTOM_TABS.map(({id, icon: Icon}) => {
          const active = activeModule === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveModule(id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${active ? 'text-teal-700 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'}`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-[64px]">{moduleLabel(id, lang)}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400"
        >
          <Menu className="w-5 h-5" />
          <span>{t('more', lang)}</span>
        </button>
      </nav>

      {/* Mobile "More" Drawer */}
      {moreOpen && (
        <div className="no-print md:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-end">
          <div className="w-full rounded-t-3xl bg-white dark:bg-slate-900 p-5 space-y-4 max-h-[85vh] overflow-y-auto pb-safe">
            <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm">{activeBusiness.name}</span>
              <button type="button" onClick={() => setMoreOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {NAV_ITEMS.filter((x) => !MOBILE_BOTTOM_TABS.some((m) => m.id === x.id)).map(({id, icon: Icon}) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {setActiveModule(id); setMoreOpen(false);}}
                  className={`flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl border text-xs font-medium ${
                    activeModule === id
                      ? 'border-teal-700 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="truncate max-w-full">{moduleLabel(id, lang)}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 justify-between items-center pt-2 border-t border-slate-100 dark:border-slate-800">
              <PWAInstallButton lang={lang} compact alwaysShowGuide />
              {!user && (
                <button type="button" onClick={loginWithGoogle} className="rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white">
                  {t('signInGoogle', lang)}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`no-print fixed bottom-20 md:bottom-5 end-4 z-50 rounded-xl px-4 py-2.5 text-xs font-medium text-white shadow-lg ${
            toast.tone === 'error' ? 'bg-rose-600' : toast.tone === 'success' ? 'bg-teal-700' : 'bg-slate-900'
          }`}
        >
          {toast.message}
        </div>
      )}

      <OfflineIndicator lang={lang} />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ERPProvider>
        <AppShell />
      </ERPProvider>
    </ErrorBoundary>
  );
}
