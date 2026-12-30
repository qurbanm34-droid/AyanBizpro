import React, {useState} from 'react';
import {Download, Share2, WifiOff, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {useOnlineStatus} from '../hooks/useOnlineStatus';
import type {Language} from '../types/erp';
import {t} from '../utils/i18n';

export const PWAInstallButton: React.FC<{
  lang: Language;
  compact?: boolean;
  alwaysShowGuide?: boolean;
}> = ({lang, compact = false, alwaysShowGuide = false}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled && !alwaysShowGuide) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  if (!isInstallable && !isIOS && !alwaysShowGuide) return null;

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors whitespace-nowrap shrink-0 ${
          compact
            ? 'h-9 px-3 text-xs border border-teal-700/30 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-teal-500/30 dark:bg-teal-950/60 dark:text-teal-300 dark:hover:bg-teal-900/60'
            : 'erp-btn text-sm bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{t('installApp', lang)}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-slate-200 dark:bg-slate-900 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {lang === 'ur' ? 'موبائل اور پی سی پر انسٹال کریں' : 'Install IPKbizpro App'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                <p className="flex items-center gap-2">
                  <Share2 className="w-4 h-4 text-teal-600 shrink-0" />
                  <span>
                    {lang === 'ur'
                      ? '1. سفاری براؤزر میں Share بٹن دبائیں۔'
                      : '1. Tap the Share button in Safari toolbar.'}
                  </span>
                </p>
                <p>
                  {lang === 'ur'
                    ? '2. نیچے سکرول کر کے Add to Home Screen پر کلک کریں۔'
                    : '2. Scroll down and tap Add to Home Screen.'}
                </p>
              </div>
            ) : (
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'ur'
                  ? 'کروم یا ایج براؤزر کے ایڈریس بار میں Install آئیکن پر کلک کریں تاکہ IPKbizpro آف لائن ایپ کے طور پر انسٹال ہو جائے۔'
                  : 'Open the browser menu (or address bar install icon) in Chrome / Edge and click "Install IPKbizpro" to run it offline on PC or Android.'}
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg bg-slate-900 py-2.5 text-sm font-medium text-white hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              {lang === 'ur' ? 'ٹھیک ہے' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC<{lang: Language}> = ({lang}) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="no-print fixed bottom-20 md:bottom-4 start-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>{t('offlineMode', lang)}</span>
    </div>
  );
};
