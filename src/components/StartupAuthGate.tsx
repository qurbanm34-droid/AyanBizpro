import React from 'react';
import {Sun, Moon, Cloud, MonitorSmartphone, Link2, UserPlus, LogIn, ArrowRight} from 'lucide-react';
import {APP_BRAND} from '../config/branding';
import {useERP} from '../store/ERPContext';
import {ServerAuthPanel} from './ServerAuthPanel';
import {ThemePicker} from './ThemePicker';
import {isDarkTheme, toggleLightDarkTheme} from '../config/themes';

interface StartupAuthGateProps {
  onContinueOffline: () => void;
}

export const StartupAuthGate: React.FC<StartupAuthGateProps> = ({onContinueOffline}) => {
  const {settings, updateSettings, loginWithGoogle, toast} = useERP();
  const lang = settings.language;
  const isUr = lang === 'ur';

  return (
    <div
      dir={isUr ? 'rtl' : 'ltr'}
      className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col"
    >
      {/* Top Bar */}
      <header className="h-14 px-4 md:px-8 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={APP_BRAND.logoUrl}
            alt={APP_BRAND.name}
            className="w-9 h-9 rounded-xl object-contain shrink-0"
          />
          <div className="min-w-0">
            <span className="font-display font-extrabold text-base tracking-tight block leading-tight">
              {APP_BRAND.name}
            </span>
            <span className="text-[11px] text-slate-500 block leading-tight truncate">
              {isUr ? 'بزنس اکاؤنٹ، کھاتہ اور ملٹی ڈیوائس سنک' : 'Business Accounting & Multi-Device Sync'}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => updateSettings({language: lang === 'en' ? 'ur' : 'en'})}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {lang === 'en' ? 'اردو' : 'EN'}
          </button>
          <ThemePicker variant="popover" />
          <button
            type="button"
            onClick={() => updateSettings({theme: toggleLightDarkTheme(settings.theme)})}
            className="h-9 w-9 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label={isUr ? 'لائٹ یا ڈارک موڈ تبدیل کریں' : 'Toggle light or dark mode'}
          >
            {isDarkTheme(settings.theme) ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Centered Registration / Device Linking View */}
      <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-6 md:py-10 space-y-5">
        <div className="text-center space-y-1.5">
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {isUr
              ? 'خوش آمدید — رجسٹریشن یا ڈیوائس لنک کریں'
              : 'Welcome — Register Your Shop or Link a Device'}
          </h1>
          <p className="text-xs md:text-sm text-slate-600 dark:text-slate-400 max-w-2xl mx-auto">
            {isUr
              ? 'نیا کاروبار رجسٹر کریں، اپنے موجودہ اکاؤنٹ میں سائن ان کریں، یا PC کو موبائل اور موبائل کو موبائل سے لنک کوڈ / QR کے ذریعے فوری جوڑیں۔'
              : 'Create a new business account, sign in to an existing shop, or link PC ↔ Mobile and Mobile ↔ Mobile instantly using a Link Code or QR.'}
          </p>
        </div>

        {/* 3 Clear Path Highlights */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-start gap-2.5">
            <UserPlus className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-slate-900 dark:text-slate-100">
                {isUr ? '1. نیا کاروبار رجسٹر' : '1. Register New Shop'}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {isUr ? 'اپنی دکان کا مین اکاؤنٹ بنائیں اور لنک کوڈ حاصل کریں۔' : 'Create your main owner account and get a Link Code.'}
              </p>
            </div>
          </div>
          <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/50 dark:bg-teal-950/30 p-3 flex items-start gap-2.5">
            <Link2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-teal-900 dark:text-teal-200">
                {isUr ? '2. ڈیوائس لنک (PC ↔ Mobile)' : '2. Link Device (PC ↔ Mobile)'}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                {isUr ? 'موبائل کو کمپیوٹر یا دوسرے موبائل سے کوڈ / QR سے جوڑیں۔' : 'Connect PC ↔ Mobile or Mobile ↔ Mobile via Code or QR.'}
              </p>
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-start gap-2.5">
            <LogIn className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-slate-900 dark:text-slate-100">
                {isUr ? '3. موجودہ اکاؤنٹ سائن ان' : '3. Existing Sign In'}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {isUr ? 'یوزرنیم، پاس ورڈ یا Google سے لاگ ان کریں۔' : 'Log in with username/password or Google account.'}
              </p>
            </div>
          </div>
        </div>

        {/* Full Registration, Sign In & Device Link Panel (defaults to Register tab!) */}
        <ServerAuthPanel defaultTab="register" />

        {/* Secondary Sync Options: Google Sign-In & Explicit Offline Start */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
          <button
            type="button"
            onClick={() => void loginWithGoogle()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold"
          >
            <Cloud className="w-4 h-4 text-teal-700" />
            {isUr ? 'Google کے ساتھ سائن ان / کلاؤڈ سنک' : 'Sign In with Google (Cloud Sync)'}
          </button>

          <button
            type="button"
            onClick={onContinueOffline}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-400"
          >
            <MonitorSmartphone className="w-3.5 h-3.5" />
            <span>{isUr ? 'ابھی اکاؤنٹ کے بغیر آف لائن استعمال کریں' : 'Continue offline without an account'}</span>
            <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
          </button>
        </div>
      </main>

      {toast && (
        <div
          className={`fixed bottom-5 end-4 z-50 rounded-xl px-4 py-2.5 text-xs font-medium text-white shadow-lg ${
            toast.tone === 'error' ? 'bg-rose-600' : toast.tone === 'success' ? 'bg-teal-700' : 'bg-slate-900'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
};
