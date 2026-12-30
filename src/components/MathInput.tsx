import React, {useEffect, useMemo, useState} from 'react';
import {evaluateMathExpression, isMathExpression} from '../utils/mathEval';

interface MathInputProps {
  value: number;
  onChange: (val: number) => void;
  placeholder?: string;
  label?: string;
  className?: string;
  inputClassName?: string;
  prefix?: string;
  disabled?: boolean;
  min?: number;
  allowNegative?: boolean;
  id?: string;
}

/**
 * Inline Auto-Calculator numeric input:
 * Typing expressions like "10-5", "100+50", "25*4", "500/4", "1000-15%"
 * shows the live calculated output RIGHT BESIDE the input (outside the box).
 */
export const MathInput: React.FC<MathInputProps> = ({
  value,
  onChange,
  placeholder = '0 or 100+50',
  label,
  className = '',
  inputClassName = '',
  prefix,
  disabled = false,
  min,
  allowNegative = false,
  id,
}) => {
  const [text, setText] = useState<string>(value === 0 ? '' : String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(value === 0 ? '' : String(value));
    }
  }, [value, focused]);

  const evalResult = useMemo(() => evaluateMathExpression(text), [text]);
  const showPreview = isMathExpression(text) && text.trim().length > 0;

  const commit = (raw: string) => {
    if (!raw.trim()) {
      onChange(0);
      setText('');
      return;
    }
    const calc = evaluateMathExpression(raw);
    if (calc !== null) {
      let next = calc;
      if (!allowNegative && next < 0) next = 0;
      if (min !== undefined && next < min) next = min;
      onChange(next);
      setText(next === 0 ? '' : String(next));
    }
  };

  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
          {label}
        </label>
      )}
      <div className="flex items-center gap-2 min-w-0">
        <div className="relative flex-1 min-w-0">
          {prefix && (
            <span className="pointer-events-none absolute inset-y-0 start-0 flex items-center ps-3 text-xs font-mono text-slate-500 dark:text-slate-400">
              {prefix}
            </span>
          )}
          <input
            id={id}
            type="text"
            inputMode="decimal"
            disabled={disabled}
            value={text}
            placeholder={placeholder}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              commit(text);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit(text);
                (e.target as HTMLInputElement).blur();
              }
            }}
            onChange={(e) => {
              const nextRaw = e.target.value;
              setText(nextRaw);
              if (!nextRaw.trim()) {
                onChange(0);
                return;
              }
              const parsed = evaluateMathExpression(nextRaw);
              if (parsed !== null && !isMathExpression(nextRaw)) {
                let n = parsed;
                if (!allowNegative && n < 0) n = 0;
                if (min !== undefined && n < min) n = min;
                onChange(n);
              }
            }}
            className={`w-full rounded-lg border border-slate-300 bg-white py-2 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 ${
              prefix ? 'ps-9 pe-3' : 'px-3'
            } ${inputClassName}`}
          />
        </div>
        {showPreview && (
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => {
              e.preventDefault();
              commit(text);
            }}
            title="Click to apply calculated result"
            className={`shrink-0 rounded-md px-2 py-1 text-xs font-mono font-semibold tabular-nums whitespace-nowrap transition-colors ${
              evalResult !== null
                ? 'bg-teal-50 text-teal-800 hover:bg-teal-100 border border-teal-200 dark:bg-teal-950/70 dark:text-teal-300 dark:border-teal-800'
                : 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
            }`}
          >
            {evalResult !== null ? `= ${evalResult.toLocaleString('en-US', {maximumFractionDigits: 2})}` : '= ?'}
          </button>
        )}
      </div>
    </div>
  );
};
