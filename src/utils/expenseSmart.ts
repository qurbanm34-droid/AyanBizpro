import type {Expense} from '../types/erp';

export const FOOD_MASHAM_CATEGORY = 'Food / Masham';

export const EXPENSE_CATEGORIES = [
  FOOD_MASHAM_CATEGORY,
  'Tea / Refreshment',
  'Electricity / Bills',
  'Rent',
  'Salary',
  'Transport / Freight',
  'Maintenance',
  'Packaging',
  'Marketing',
  'Personal / Extra',
  'Other',
] as const;

export type ExpenseCategoryName = (typeof EXPENSE_CATEGORIES)[number];

const CATEGORY_LABELS_UR: Record<string, string> = {
  'Food / Masham': 'کھانا / مشام (سبزی، گوشت)',
  'Tea / Refreshment': 'چائے / ریفریشمنٹ',
  'Electricity / Bills': 'بجلی / بلز',
  Rent: 'کرایہ',
  Salary: 'تنخواہ / مزدوری',
  'Transport / Freight': 'ٹرانسپورٹ / پٹرول',
  Maintenance: 'مرمت / صفائی',
  Packaging: 'پیکنگ / شاپر',
  Marketing: 'مارکیٹنگ / اشتہار',
  'Personal / Extra': 'ذاتی / گھر / اضافی',
  Other: 'دیگر اخراجات',
};

export function getExpenseCategoryLabel(category: string, lang: 'en' | 'ur'): string {
  if (lang === 'ur') {
    return CATEGORY_LABELS_UR[category] || category;
  }
  return category;
}

interface SmartRule {
  category: ExpenseCategoryName;
  scopeHint?: 'shop' | 'extra';
  keywords: string[];
}

const SMART_RULES: SmartRule[] = [
  {
    category: FOOD_MASHAM_CATEGORY,
    keywords: [
      // Roman Urdu / Pakistani kitchen & Masham terms
      'masham', 'mashaam', 'mashm', 'sabzi', 'sabziyan', 'subzi', 'sabji',
      'pyaz', 'piyaz', 'peyaz', 'piaaz', 'onion', 'onions',
      'pataty', 'patate', 'patato', 'potato', 'potatoes', 'aloo', 'aaloo', 'alu',
      'mirch', 'mirchi', 'mirchain', 'chilli', 'chili', 'green chili', 'red chili',
      'salaad', 'salad', 'kheera', 'khira', 'cucumber',
      'tamatar', 'tamater', 'tomato', 'tomatoes',
      'gosht', 'gosh', 'goshat', 'meat', 'beef', 'mutton', 'bakra', 'bada gosht', 'chota gosht',
      'chicken', 'murghi', 'murgi', 'qeema', 'keema', 'kaleji', 'paye', 'machli', 'fish',
      'anda', 'ande', 'egg', 'eggs',
      'daal', 'dal', 'chana', 'lobia', 'rajma', 'chawal', 'rice',
      'atta', 'aata', 'flour', 'maida', 'besan', 'roti', 'rotian', 'naan', 'paratha', 'bread',
      'khana', 'khurak', 'khaana', 'food', 'lunch', 'dinner', 'nashta', 'breakfast', 'meal',
      'hotel', 'tadka', 'salan', 'karahi', 'biryani', 'pulao',
      'masala', 'masale', 'namak', 'salt', 'haldi', 'zeera',
      'lehsan', 'lahsan', 'garlic', 'adrak', 'ginger', 'dhania', 'podina', 'limo', 'lemon',
      'ghee', 'cooking oil', 'dalda', 'dahi', 'yogurt', 'paneer',
      'kitchen', 'rasoi', 'bhindi', 'tinda', 'gobi', 'gobhi', 'matar', 'palak', 'saag', 'kadoo', 'kaddu', 'baingan', 'gajar', 'mooli',
      'fruit', 'phal', 'seb', 'kela', 'aam',
      // Urdu script
      'مشام', 'سبزی', 'پیاز', 'آلو', 'پٹاٹے', 'مرچ', 'سلاد', 'کھیرا', 'ٹماٹر',
      'گوشت', 'چکن', 'مرغی', 'قیمہ', 'مچھلی', 'انڈہ', 'انڈے',
      'دال', 'چاول', 'آٹا', 'روٹی', 'نان', 'پراٹھا', 'کھانا', 'خوراک', 'ناشتہ',
      'سالن', 'مسالہ', 'نمک', 'لہسن', 'ادرک', 'دھنیا', 'پودینہ', 'گھی', 'دہی', 'کچن', 'پھل', 'بھنڈی', 'گوبھی', 'مٹر', 'پالک',
    ],
  },
  {
    category: 'Tea / Refreshment',
    keywords: [
      'chai', 'chaye', 'tea', 'doodh', 'dudh', 'milk', 'cheeni', 'chini', 'sugar',
      'patti', 'qehwa', 'kahwa', 'coffee', 'biscuit', 'biskit', 'rusk', 'cake', 'samosa', 'pakora', 'jalebi',
      'paani', 'pani', 'water', 'bottle', 'pepsi', 'cola', 'coke', 'sprite', 'drink', 'cold drink', 'juice', 'lassi', 'ice', 'baraf',
      'refreshment', 'snack', 'snacks', 'nashta chai', 'nimko', 'chips',
      'چائے', 'دودھ', 'چینی', 'پتی', 'کافی', 'پانی', 'بسکٹ', 'بوتل', 'سموسہ', 'پکوڑے', 'برف', 'جوس', 'لسی',
    ],
  },
  {
    category: 'Salary',
    scopeHint: 'extra',
    keywords: [
      'salary', 'salaries', 'tankhwah', 'tankha', 'tanqah', 'wages', 'wage', 'ujrat', 'mazdoori', 'majdoori',
      'payroll', 'stipend', 'staff pay', 'worker pay', 'allowance', 'bonus',
      'تنخواہ', 'مزدوری', 'اجرت',
    ],
  },
  {
    category: 'Electricity / Bills',
    keywords: [
      'bijli', 'electric', 'electricity', 'bill', 'bills', 'wapda', 'lesco', 'ke', 'iesco', 'mepco', 'pesco', 'fesco',
      'gas', 'sui gas', 'sngpl', 'ssgc', 'water bill',
      'internet', 'wifi', 'broadband', 'ptcl', 'fiber', 'nayatel', 'stormfiber',
      'jazz', 'zong', 'telenor', 'ufone', 'sim', 'mobile load', 'easyload', 'recharge', 'package', 'balance',
      'بجلی', 'بل', 'گیس', 'انٹرنیٹ', 'وائی فائی', 'موبائل لوڈ', 'بیلنس',
    ],
  },
  {
    category: 'Rent',
    keywords: [
      'rent', 'kiraya', 'karaya', 'lease', 'shop rent', 'dukan kiraya', 'godown rent',
      'کرایہ', 'دکان کرایہ',
    ],
  },
  {
    category: 'Transport / Freight',
    keywords: [
      'petrol', 'diesel', 'fuel', 'cng', 'gasoline', 'bike', 'motorcycle', 'car', 'gari', 'gaari',
      'rickshaw', 'raksha', 'taxi', 'uber', 'careem', 'indrive', 'loader', 'mazda', 'truck', 'cargo',
      'freight', 'transport', 'carriage', 'delivery', 'rider', 'bardaana', 'rent car', 'oil change', 'puncture', 'tyre', 'tire', 'fare',
      'پٹرول', 'پیٹرول', 'ڈیزل', 'گاڑی', 'رکشہ', 'ٹرانسپورٹ', 'ڈلیوری', 'لوڈر', 'کرایہ گاڑی', 'پنچر',
    ],
  },
  {
    category: 'Maintenance',
    keywords: [
      'repair', 'repairing', 'mistri', 'electrician', 'plumber', 'carpenter', 'welder', 'maintenance',
      'safai', 'safaai', 'jharoo', 'jharu', 'cleaner', 'sweep', 'soap', 'surf', 'detergent', 'harpic', 'phenyl',
      'paint', 'hardware', 'bulb', 'light', 'wire', 'switch', 'fan', 'ac', 'freezer', 'fridge', 'lock', 'tala', 'key', 'chabi',
      'مرمت', 'مستری', 'صفائی', 'جھاڑو', 'صابن', 'سرف', 'بلب', 'پنکھا', 'تالا',
    ],
  },
  {
    category: 'Packaging',
    keywords: [
      'shopper', 'shoper', 'shopping bag', 'bag', 'bags', 'polythene', 'lifafa',
      'box', 'boxes', 'carton', 'cartoon', 'tape', 'packing', 'packaging', 'wrapper', 'foil', 'paper', 'tissue', 'roll', 'sticker', 'label',
      'شاپر', 'لفافہ', 'بیگ', 'ڈبہ', 'کارٹن', 'ٹیپ', 'پیکنگ', 'کاغذ', 'ٹشو',
    ],
  },
  {
    category: 'Marketing',
    keywords: [
      'ad', 'ads', 'advertisement', 'banner', 'flex', 'poster', 'flyer', 'pamphlet',
      'visiting card', 'business card', 'signboard', 'board', 'marketing', 'promotion', 'facebook', 'boost', 'tiktok',
      'بینر', 'فلیکس', 'پوسٹر', 'اشتہار', 'مارکیٹنگ', 'کارڈ',
    ],
  },
  {
    category: 'Personal / Extra',
    scopeHint: 'extra',
    keywords: [
      'ghar', 'home', 'house', 'personal', 'zaati', 'zati', 'family', 'bache', 'school', 'fee', 'fees',
      'medicine', 'dawai', 'dawa', 'doctor', 'hospital', 'clinic', 'pharmacy',
      'sadqa', 'sadaqah', 'charity', 'zakat', 'khairat', 'extra', 'owner', 'drawing', 'pocket',
      'گھر', 'ذاتی', 'فیملی', 'اسکول', 'فیس', 'دوائی', 'ڈاکٹر', 'ہسپتال', 'صدقہ', 'زکوٰۃ', 'خیرات',
    ],
  },
];

export interface SmartCategoryMatch {
  category: ExpenseCategoryName;
  matchedKeyword: string | null;
  scopeHint?: 'shop' | 'extra';
  isAutoDetected: boolean;
}

export function detectSmartExpenseCategory(text: string): SmartCategoryMatch {
  const raw = (text || '').trim().toLowerCase();
  if (!raw) {
    return {category: 'Other', matchedKeyword: null, isAutoDetected: false};
  }

  for (const rule of SMART_RULES) {
    for (const kw of rule.keywords) {
      const k = kw.toLowerCase();
      // Multi-word or Urdu script: direct substring match
      if (k.includes(' ') || /[\u0600-\u06FF]/.test(k)) {
        if (raw.includes(k)) {
          return {
            category: rule.category,
            matchedKeyword: kw,
            scopeHint: rule.scopeHint,
            isAutoDetected: true,
          };
        }
      } else {
        // Latin word: match word boundary or common plural/suffixes so "ad" doesn't match "salad"
        const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
        if (re.test(raw)) {
          return {
            category: rule.category,
            matchedKeyword: kw,
            scopeHint: rule.scopeHint,
            isAutoDetected: true,
          };
        }
      }
    }
  }

  return {category: 'Other', matchedKeyword: null, isAutoDetected: false};
}

export interface MonthlyCategoryStat {
  category: string;
  total: number;
  count: number;
  pct: number;
}

export interface MonthlyItemStat {
  label: string;
  category: string;
  total: number;
  count: number;
  pct: number;
}

export interface MonthlyExpenseSummary {
  monthKey: string;
  monthTotal: number;
  shopTotal: number;
  extraTotal: number;
  mashamTotal: number;
  entryCount: number;
  byCategory: MonthlyCategoryStat[];
  topItems: MonthlyItemStat[];
  mashamItems: MonthlyItemStat[];
}

export function computeMonthlyExpenseSummary(
  expenses: Expense[],
  monthKey: string,
): MonthlyExpenseSummary {
  const inMonth = expenses.filter((e) => (e.date || '').slice(0, 7) === monthKey);
  let shopTotal = 0;
  let extraTotal = 0;
  let mashamTotal = 0;

  const catMap = new Map<string, {total: number; count: number}>();
  const itemMap = new Map<string, {label: string; category: string; total: number; count: number}>();
  const mashamItemMap = new Map<string, {label: string; category: string; total: number; count: number}>();

  for (const e of inMonth) {
    const amt = Number.isFinite(Number(e.amount)) ? Number(e.amount) : 0;
    if (e.scope === 'extra') extraTotal += amt;
    else shopTotal += amt;

    const smart = detectSmartExpenseCategory(`${e.title || ''} ${e.note || ''}`);
    const cat =
      e.category && e.category !== 'Other' && e.category !== 'General' && e.category !== 'Expense'
        ? e.category
        : smart.isAutoDetected
          ? smart.category
          : e.category || 'Other';

    if (cat === FOOD_MASHAM_CATEGORY || smart.category === FOOD_MASHAM_CATEGORY) {
      mashamTotal += amt;
    }

    const cPrev = catMap.get(cat) || {total: 0, count: 0};
    catMap.set(cat, {total: cPrev.total + amt, count: cPrev.count + 1});

    const cleanLabel = (e.title || cat || 'Expense').trim();
    const normKey = cleanLabel.toLowerCase().replace(/\s+/g, ' ');
    const iPrev = itemMap.get(normKey) || {label: cleanLabel, category: cat, total: 0, count: 0};
    itemMap.set(normKey, {
      ...iPrev,
      total: iPrev.total + amt,
      count: iPrev.count + 1,
    });

    if (cat === FOOD_MASHAM_CATEGORY || smart.category === FOOD_MASHAM_CATEGORY) {
      const mPrev = mashamItemMap.get(normKey) || {label: cleanLabel, category: FOOD_MASHAM_CATEGORY, total: 0, count: 0};
      mashamItemMap.set(normKey, {
        ...mPrev,
        total: mPrev.total + amt,
        count: mPrev.count + 1,
      });
    }
  }

  const monthTotal = Math.round((shopTotal + extraTotal) * 100) / 100;
  const pctOf = (val: number, base: number) => (base > 0 ? Math.round((val / base) * 1000) / 10 : 0);

  const byCategory: MonthlyCategoryStat[] = Array.from(catMap.entries())
    .map(([category, v]) => ({
      category,
      total: Math.round(v.total * 100) / 100,
      count: v.count,
      pct: pctOf(v.total, monthTotal),
    }))
    .sort((a, b) => b.total - a.total);

  const topItems: MonthlyItemStat[] = Array.from(itemMap.values())
    .map((v) => ({
      label: v.label,
      category: v.category,
      total: Math.round(v.total * 100) / 100,
      count: v.count,
      pct: pctOf(v.total, monthTotal),
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 12);

  const mashamItems: MonthlyItemStat[] = Array.from(mashamItemMap.values())
    .map((v) => ({
      label: v.label,
      category: FOOD_MASHAM_CATEGORY,
      total: Math.round(v.total * 100) / 100,
      count: v.count,
      pct: pctOf(v.total, mashamTotal),
    }))
    .sort((a, b) => b.total - a.total);

  return {
    monthKey,
    monthTotal,
    shopTotal: Math.round(shopTotal * 100) / 100,
    extraTotal: Math.round(extraTotal * 100) / 100,
    mashamTotal: Math.round(mashamTotal * 100) / 100,
    entryCount: inMonth.length,
    byCategory,
    topItems,
    mashamItems,
  };
}
