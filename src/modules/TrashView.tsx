import React from 'react';
import {Download, Printer, RotateCcw, Trash2, Lock} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {PrintBrandHeader, PrintBrandFooter} from '../components/PrintBrandHeader';
import {exportToExcel, todayIso, triggerPrint} from '../utils/export';

export const TrashView: React.FC = () => {
  const {data, activeBusiness, restoreFromTrash, permanentlyDeleteTrash, permissions, settings} = useERP();
  const isUr = settings.language === 'ur';

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {!permissions.canRestoreTrash && (
            <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-amber-800 dark:text-amber-300 font-medium">
              <Lock className="w-3 h-3" />
              {isUr
                ? 'صرف مین یوزر یا اجازت یافتہ یوزر حذف شدہ اشیاء بحال کر سکتا ہے'
                : 'Restore restricted by Main User'}
            </span>
          )}
        </div>
        {permissions.canExportData && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                exportToExcel(`${activeBusiness.name}_RecycleBin_${todayIso()}.xlsx`, [
                  {
                    name: 'Recycle Bin',
                    rows: data.trash.map((t) => ({
                      Item: t.label,
                      Module: t.entityType,
                      DeletedBy: t.deletedBy,
                      Device: t.deletedDevice,
                      DeletedAt: String(t.deletedAt || '').slice(0, 16).replace('T', ' '),
                    })),
                  },
                ])
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" /> {isUr ? 'ایکسل' : 'Excel'}
            </button>
            <button
              type="button"
              onClick={() => triggerPrint(`${activeBusiness.name}_RecycleBin_${todayIso()}`)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
            >
              <Printer className="w-3.5 h-3.5" /> {isUr ? 'پرنٹ / پی ڈی ایف' : 'Print / PDF'}
            </button>
          </div>
        )}
      </div>

      <div className="print-sheet rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="px-4 pt-3">
          <PrintBrandHeader
            business={activeBusiness}
            title={isUr ? 'ری سائیکل بن (حذف شدہ ریکارڈ)' : 'Recycle Bin Report'}
            subtitle={`${data.trash.length} ${isUr ? 'اشیاء' : 'items'}`}
            lang={settings.language}
          />
        </div>
        <div className="no-print px-4 py-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-semibold">
            {isUr ? `حذف شدہ اشیاء (${data.trash.length})` : `Recycle Bin (${data.trash.length})`}
          </h3>
          <p className="text-xs text-slate-500">
            {isUr
              ? 'حذف کرنے والے صارف اور ڈیوائس کے مکمل نام کے ساتھ محفوظ ریکارڈ۔ بحال کرنے کے لیے مین یوزر کی اجازت لازمی ہے۔'
              : 'Soft-deleted records with full deleter user & device audit info. Restore & permanent delete are controlled by the Main User.'}
          </p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              <th className="px-4 py-2.5 text-start font-medium">{isUr ? 'آئٹم' : 'Item'}</th>
              <th className="px-4 py-2.5 text-start font-medium">{isUr ? 'حصہ' : 'Module'}</th>
              <th className="px-4 py-2.5 text-start font-medium">{isUr ? 'حذف کرنے والا صارف / آلہ' : 'Deleted By / Device'}</th>
              <th className="px-4 py-2.5 text-start font-medium">{isUr ? 'وقت' : 'Time'}</th>
              <th className="no-print px-4 py-2.5 text-end font-medium">{isUr ? 'عمل' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.trash.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                  {isUr ? 'کوئی حذف شدہ ریکارڈ موجود نہیں۔' : 'Recycle Bin is empty.'}
                </td>
              </tr>
            ) : (
              data.trash.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-2.5 font-medium">{t.label}</td>
                  <td className="px-4 py-2.5 capitalize text-xs text-slate-500">{t.entityType}</td>
                  <td className="px-4 py-2.5 text-xs">
                    <span className="font-semibold text-rose-700 dark:text-rose-400">{t.deletedBy || '—'}</span>
                    {t.deletedDevice ? <span className="text-slate-500"> · {t.deletedDevice}</span> : null}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{String(t.deletedAt || '').slice(0, 16).replace('T', ' ')}</td>
                  <td className="no-print px-4 py-2.5 text-end space-x-2 whitespace-nowrap">
                    {permissions.canRestoreTrash ? (
                      <button
                        type="button"
                        onClick={() => restoreFromTrash(t.id)}
                        className="inline-flex items-center gap-1 rounded bg-teal-700 px-2.5 py-1 text-xs font-medium text-white"
                      >
                        <RotateCcw className="w-3 h-3" /> {isUr ? 'بحال کریں' : 'Restore'}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 dark:bg-slate-800 px-2 py-1 text-[11px] text-slate-400">
                        <Lock className="w-3 h-3" /> {isUr ? 'اجازت نہیں' : 'No Restore'}
                      </span>
                    )}
                    {permissions.canPermanentDelete && (
                      <button
                        type="button"
                        onClick={() => permanentlyDeleteTrash(t.id)}
                        className="inline-flex items-center gap-1 rounded border border-rose-300 dark:border-rose-900 px-2.5 py-1 text-xs font-medium text-rose-600"
                      >
                        <Trash2 className="w-3 h-3" /> {isUr ? 'مکمل حذف' : 'Remove'}
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <div className="px-4 pb-3">
          <PrintBrandFooter business={activeBusiness} lang={settings.language} />
        </div>
      </div>
    </div>
  );
};
