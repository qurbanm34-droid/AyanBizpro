import React from 'react';
import {RotateCcw, Trash2} from 'lucide-react';
import {useERP} from '../store/ERPContext';

export const TrashView: React.FC = () => {
  const {data, restoreFromTrash, permanentlyDeleteTrash} = useERP();

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-semibold">Recycle Bin ({data.trash.length})</h3>
          <p className="text-xs text-slate-500">Soft-deleted records with full deleter & device audit info. Restore anytime.</p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              <th className="px-4 py-2.5 text-start font-medium">Item</th>
              <th className="px-4 py-2.5 text-start font-medium">Module</th>
              <th className="px-4 py-2.5 text-start font-medium">Deleted By / Device</th>
              <th className="px-4 py-2.5 text-start font-medium">Time</th>
              <th className="px-4 py-2.5 text-end font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.trash.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-400">Recycle Bin is empty.</td></tr>
            ) : (
              data.trash.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-2.5 font-medium">{t.label}</td>
                  <td className="px-4 py-2.5 capitalize text-xs text-slate-500">{t.entityType}</td>
                  <td className="px-4 py-2.5 text-xs">{t.deletedBy} · {t.deletedDevice}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{t.deletedAt.slice(0, 16).replace('T', ' ')}</td>
                  <td className="px-4 py-2.5 text-end space-x-2 whitespace-nowrap">
                    <button type="button" onClick={() => restoreFromTrash(t.id)} className="inline-flex items-center gap-1 rounded bg-teal-700 px-2.5 py-1 text-xs font-medium text-white">
                      <RotateCcw className="w-3 h-3" /> Restore
                    </button>
                    <button type="button" onClick={() => permanentlyDeleteTrash(t.id)} className="inline-flex items-center gap-1 rounded border border-rose-300 dark:border-rose-900 px-2.5 py-1 text-xs font-medium text-rose-600">
                      <Trash2 className="w-3 h-3" /> Remove
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
