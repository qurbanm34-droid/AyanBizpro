import React from 'react';
import {ArrowUpDown, Search, X} from 'lucide-react';

export type SortOption =
  | 'date_desc'
  | 'date_asc'
  | 'amount_desc'
  | 'amount_asc'
  | 'name_asc'
  | 'name_desc';

interface SortLabels {
  amountDesc?: string;
  amountAsc?: string;
  dateDesc?: string;
  dateAsc?: string;
  nameAsc?: string;
  nameDesc?: string;
}

interface SortBarProps {
  value: SortOption;
  onChange: (next: SortOption) => void;
  lang?: 'en' | 'ur';
  search?: string;
  onSearchChange?: (s: string) => void;
  searchPlaceholder?: string;
  hideAmount?: boolean;
  hideDate?: boolean;
  labels?: SortLabels;
  compact?: boolean;
  className?: string;
}

export const SortBar: React.FC<SortBarProps> = ({
  value,
  onChange,
  lang = 'en',
  search,
  onSearchChange,
  searchPlaceholder,
  hideAmount = false,
  hideDate = false,
  labels,
  compact = false,
  className = '',
}) => {
  const isUr = lang === 'ur';
  const options: {value: SortOption; label: string}[] = [];

  if (!hideDate) {
    options.push(
      {value: 'date_desc', label: labels?.dateDesc || (isUr ? 'نئی تاریخ پہلے' : 'Date: Newest')},
      {value: 'date_asc', label: labels?.dateAsc || (isUr ? 'پرانی تاریخ پہلے' : 'Date: Oldest')},
    );
  }
  if (!hideAmount) {
    options.push(
      {value: 'amount_desc', label: labels?.amountDesc || (isUr ? 'بڑی رقم پہلے' : 'Highest Amount')},
      {value: 'amount_asc', label: labels?.amountAsc || (isUr ? 'چھوٹی رقم پہلے' : 'Lowest Amount')},
    );
  }
  options.push(
    {value: 'name_asc', label: labels?.nameAsc || (isUr ? 'نام: بڑھتی ترتیب' : 'Name: A–Z')},
    {value: 'name_desc', label: labels?.nameDesc || (isUr ? 'نام: گھٹتی ترتیب' : 'Name: Z–A')},
  );

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {onSearchChange !== undefined && (
        <div className="relative flex-1 min-w-[140px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder || (isUr ? 'تلاش کریں...' : 'Search...')}
            className={`w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 ps-8 pe-7 ${
              compact ? 'py-1 text-[11px]' : 'py-1.5 text-xs'
            }`}
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute end-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
      <label className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 shrink-0">
        <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" />
        <select
          value={value}
          onChange={(e) => onChange(e.target.value as SortOption)}
          aria-label={isUr ? 'ترتیب' : 'Sort order'}
          className={`bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none ${
            compact ? 'text-[11px]' : 'text-xs'
          }`}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} className="bg-white dark:bg-slate-900">
              {opt.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
};

function toSortableString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    const ms = val < 1e12 ? val * 1000 : val;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? '' : val.toISOString();
  }
  if (typeof val === 'object') {
    const obj = val as {seconds?: number; _seconds?: number};
    const sec = typeof obj.seconds === 'number' ? obj.seconds : typeof obj._seconds === 'number' ? obj._seconds : null;
    if (sec !== null) {
      const d = new Date(sec * 1000);
      return Number.isNaN(d.getTime()) ? '' : d.toISOString();
    }
  }
  return String(val);
}

function toSortableNumber(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : 0;
}

export function sortItems<T>(
  items: T[],
  sortBy: SortOption,
  accessors: {
    date?: (item: T) => unknown;
    amount?: (item: T) => unknown;
    name?: (item: T) => unknown;
  },
): T[] {
  const arr = [...items];
  const getDate = (item: T) => toSortableString(accessors.date ? accessors.date(item) : '');
  const getAmount = (item: T) => toSortableNumber(accessors.amount ? accessors.amount(item) : 0);
  const getName = (item: T) => (accessors.name ? String(accessors.name(item) ?? '') : '');

  arr.sort((a, b) => {
    switch (sortBy) {
      case 'date_desc':
        return getDate(b).localeCompare(getDate(a)) || getName(a).localeCompare(getName(b));
      case 'date_asc':
        return getDate(a).localeCompare(getDate(b)) || getName(a).localeCompare(getName(b));
      case 'amount_desc':
        return getAmount(b) - getAmount(a) || getDate(b).localeCompare(getDate(a));
      case 'amount_asc':
        return getAmount(a) - getAmount(b) || getDate(b).localeCompare(getDate(a));
      case 'name_asc':
        return getName(a).localeCompare(getName(b), undefined, {sensitivity: 'base'}) || getDate(b).localeCompare(getDate(a));
      case 'name_desc':
        return getName(b).localeCompare(getName(a), undefined, {sensitivity: 'base'}) || getDate(b).localeCompare(getDate(a));
      default:
        return 0;
    }
  });
  return arr;
}
