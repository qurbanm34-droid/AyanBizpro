import React, {useEffect, useRef, useState} from 'react';
import {Check, Moon, Palette, Sun} from 'lucide-react';
import {THEME_LIST, resolveThemeId, type ThemeMeta} from '../config/themes';
import {useERP} from '../store/ERPContext';

interface ThemePickerProps {
  variant?: 'popover' | 'grid';
}

const ThemeMiniPreview: React.FC<{theme: ThemeMeta; active: boolean}> = ({theme, active}) => {
  const s = theme.swatches;
  return (
    <div
      className="relative h-12 w-full rounded-lg overflow-hidden border transition-colors"
      style={{backgroundColor: s.canvas, borderColor: active ? s.accent : s.border}}
      aria-hidden="true"
    >
      {/* Mini sidebar */}
      <div
        className="absolute inset-y-0 start-0 w-1/4 border-e"
        style={{backgroundColor: s.surface, borderColor: s.border}}
      >
        <div
          className="mx-1.5 mt-2 h-1.5 rounded-sm"
          style={{backgroundColor: s.accent}}
        />
        <div
          className="mx-1.5 mt-1.5 h-1 rounded-sm opacity-45"
          style={{backgroundColor: s.text}}
        />
        <div
          className="mx-1.5 mt-1 h-1 rounded-sm opacity-30"
          style={{backgroundColor: s.text}}
        />
      </div>
      {/* Mini content area */}
      <div className="absolute inset-y-0 end-0 w-3/4 p-1.5 flex flex-col justify-between">
        <div
          className="h-4 rounded-sm border flex items-center justify-between px-1.5"
          style={{backgroundColor: s.surface, borderColor: s.border}}
        >
          <div className="h-1 w-8 rounded-sm opacity-65" style={{backgroundColor: s.text}} />
          <div className="h-2 w-4 rounded-sm" style={{backgroundColor: s.accent}} />
        </div>
        <div className="flex gap-1">
          <div
            className="h-4 flex-1 rounded-sm border"
            style={{backgroundColor: s.surface, borderColor: s.border}}
          />
          <div
            className="h-4 flex-1 rounded-sm border"
            style={{backgroundColor: s.accentSoft, borderColor: s.border}}
          />
        </div>
      </div>
    </div>
  );
};

export const ThemePicker: React.FC<ThemePickerProps> = ({variant = 'popover'}) => {
  const {settings, updateSettings} = useERP();
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);

  const activeId = resolveThemeId(settings.theme);
  const isUr = settings.language === 'ur';

  useEffect(() => {
    if (!open || variant !== 'popover') return;
    const onDocClick = (ev: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, variant]);

  if (variant === 'grid') {
    const lightThemes = THEME_LIST.filter((t) => !t.isDark);
    const darkThemes = THEME_LIST.filter((t) => t.isDark);

    const renderGroup = (title: string, icon: React.ReactNode, items: ThemeMeta[]) => (
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
          {icon}
          <span>{title}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {items.map((th) => {
            const active = activeId === th.id;
            return (
              <button
                key={th.id}
                type="button"
                onClick={() => updateSettings({theme: th.id})}
                className={`group text-start rounded-xl border p-2.5 transition-colors space-y-2 ${
                  active
                    ? 'border-teal-700 bg-teal-50/70 dark:bg-teal-950/50 dark:border-teal-400'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <ThemeMiniPreview theme={th} active={active} />
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {isUr ? th.nameUr : th.nameEn}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                      {isUr ? th.descUr : th.descEn}
                    </p>
                  </div>
                  {active && (
                    <span className="shrink-0 mt-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-teal-700 text-white">
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );

    return (
      <div className="space-y-4">
        {renderGroup(
          isUr ? 'لائٹ تھیمز (روشن)' : 'Light Themes',
          <Sun className="w-3.5 h-3.5 text-amber-600" />,
          lightThemes,
        )}
        {renderGroup(
          isUr ? 'ڈارک تھیمز (رات کے لیے)' : 'Dark Themes',
          <Moon className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />,
          darkThemes,
        )}
      </div>
    );
  }

  return (
    <div ref={popRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`h-9 w-9 flex items-center justify-center rounded-lg border transition-colors ${
          open
            ? 'border-teal-700 bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-500'
            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
        aria-label={isUr ? 'تھیم منتخب کریں' : 'Choose color theme'}
        title={isUr ? 'تھیم اور رنگ تبدیل کریں' : 'Choose Theme & Colors'}
      >
        <Palette className="w-4 h-4" />
      </button>

      {open && (
        <div
          className="no-print absolute top-11 end-0 z-50 w-72 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-3 space-y-2.5"
          dir={isUr ? 'rtl' : 'ltr'}
        >
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {isUr ? 'تھیم منتخب کریں' : 'Choose Theme'}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {THEME_LIST.length} {isUr ? 'رنگ' : 'presets'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {THEME_LIST.map((th) => {
              const active = activeId === th.id;
              return (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => {
                    updateSettings({theme: th.id});
                    setOpen(false);
                  }}
                  className={`flex items-center gap-2 rounded-lg border px-2 py-2 text-start transition-colors ${
                    active
                      ? 'border-teal-700 bg-teal-50/70 dark:bg-teal-950/50 dark:border-teal-400'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span
                    className="h-5 w-5 shrink-0 rounded-full border flex items-center justify-center"
                    style={{
                      backgroundColor: th.swatches.accent,
                      borderColor: th.swatches.border,
                    }}
                    aria-hidden="true"
                  >
                    {active && <Check className="w-3 h-3 text-white" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {isUr ? th.nameUr : th.nameEn}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {th.isDark ? (isUr ? 'ڈارک' : 'Dark') : (isUr ? 'لائٹ' : 'Light')}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
