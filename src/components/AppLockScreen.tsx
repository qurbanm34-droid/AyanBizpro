import React, {useState} from 'react';
import {Lock, Delete} from 'lucide-react';
import {useERP} from '../store/ERPContext';
import {hashPin} from '../utils/crypto';

export const AppLockScreen: React.FC = () => {
  const {settings, activeBusiness, setIsLocked} = useERP();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const handleDigit = (d: string) => {
    if (pin.length >= 6) return;
    setError('');
    setPin((p) => p + d);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pin) return;
    const h = await hashPin(pin);
    if (h === settings.pinHash) {
      setIsLocked(false);
      setPin('');
      setError('');
    } else {
      setError(settings.language === 'ur' ? 'غلط پن کوڈ، دوبارہ کوشش کریں' : 'Incorrect PIN. Try again.');
      setPin('');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-950 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xs rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm text-center"
      >
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
          <Lock className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">{activeBusiness.name}</h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {settings.language === 'ur' ? 'جاری رکھنے کے لیے پن درج کریں' : 'Enter App Lock PIN to unlock'}
        </p>

        <div className="my-5 flex justify-center gap-2.5">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <span
              key={idx}
              className={`h-3.5 w-3.5 rounded-full border transition-colors ${
                idx < pin.length
                  ? 'bg-teal-700 border-teal-700 dark:bg-teal-400 dark:border-teal-400'
                  : 'border-slate-300 dark:border-slate-700'
              }`}
            />
          ))}
        </div>

        {error && <p className="mb-3 text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}

        <div className="grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => handleDigit(d)}
              className="h-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-lg font-mono font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setPin((p) => p.slice(0, -1))}
            className="h-12 flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Backspace"
          >
            <Delete className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="h-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-lg font-mono font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            0
          </button>
          <button
            type="submit"
            className="h-12 rounded-xl bg-teal-700 text-sm font-semibold text-white hover:bg-teal-800"
          >
            OK
          </button>
        </div>
      </form>
    </div>
  );
};
