export type ThemeMode =
  | 'sapphire'
  | 'emerald'
  | 'paper'
  | 'teal'
  | 'midnight'
  | 'obsidian'
  | 'plum'
  | 'carbon'
  | 'light'
  | 'dark';

export type CanonicalThemeId =
  | 'sapphire'
  | 'emerald'
  | 'paper'
  | 'teal'
  | 'midnight'
  | 'obsidian'
  | 'plum'
  | 'carbon';

export interface ThemeMeta {
  id: CanonicalThemeId;
  nameEn: string;
  nameUr: string;
  descEn: string;
  descUr: string;
  isDark: boolean;
  swatches: {
    canvas: string;
    surface: string;
    border: string;
    accent: string;
    accentSoft: string;
    text: string;
  };
}

export const THEME_LIST: ThemeMeta[] = [
  {
    id: 'sapphire',
    nameEn: 'Classic Blue',
    nameUr: 'کلاسک بلیو',
    descEn: 'Clean banking blue — crisp & balanced',
    descUr: 'صاف بینکنگ نیلا — جدید اور متوازن',
    isDark: false,
    swatches: {
      canvas: '#f4f6fa',
      surface: '#ffffff',
      border: '#d6dce6',
      accent: '#1d4ed8',
      accentSoft: '#eff6ff',
      text: '#0f172a',
    },
  },
  {
    id: 'emerald',
    nameEn: 'Emerald Biz',
    nameUr: 'ایمرالڈ بزنس',
    descEn: 'Fresh commerce green for daily ledgers',
    descUr: 'روزمرہ کھاتہ کے لیے تازہ سبز رنگ',
    isDark: false,
    swatches: {
      canvas: '#f4f7f5',
      surface: '#ffffff',
      border: '#d4ddd7',
      accent: '#047857',
      accentSoft: '#ecfdf5',
      text: '#111c17',
    },
  },
  {
    id: 'paper',
    nameEn: 'Warm Ivory',
    nameUr: 'وارم پیپر',
    descEn: 'Soft eye-care ledger paper & bronze',
    descUr: 'آنکھوں کے لیے آرام دہ کریم اور کانسی',
    isDark: false,
    swatches: {
      canvas: '#f8f5ef',
      surface: '#fffdfa',
      border: '#ddd5c7',
      accent: '#b45309',
      accentSoft: '#fef3c7',
      text: '#29221a',
    },
  },
  {
    id: 'teal',
    nameEn: 'Ocean Teal',
    nameUr: 'اوشن ٹیل',
    descEn: 'Refined cool slate with deep teal',
    descUr: 'ہلکا سلیٹ اور گہرا فیروزی رنگ',
    isDark: false,
    swatches: {
      canvas: '#f3f8f8',
      surface: '#ffffff',
      border: '#cfe0df',
      accent: '#0f766e',
      accentSoft: '#f0fdfa',
      text: '#0f1f1e',
    },
  },
  {
    id: 'midnight',
    nameEn: 'Midnight Navy',
    nameUr: 'مڈ نائٹ نیوی',
    descEn: 'Deep navy night mode with crisp blue',
    descUr: 'گہرا نیوی ڈارک موڈ اور روشن بلیو',
    isDark: true,
    swatches: {
      canvas: '#0b1120',
      surface: '#111a2e',
      border: '#23314d',
      accent: '#2563eb',
      accentSoft: '#172554',
      text: '#f1f5f9',
    },
  },
  {
    id: 'obsidian',
    nameEn: 'Obsidian Green',
    nameUr: 'اوبسیڈین گرین',
    descEn: 'Balanced dark slate with calm emerald',
    descUr: 'گہرا سلیٹ اور پرسکون ایمرالڈ رنگ',
    isDark: true,
    swatches: {
      canvas: '#0d1412',
      surface: '#141f1c',
      border: '#243631',
      accent: '#059669',
      accentSoft: '#064e3b',
      text: '#ecf3f0',
    },
  },
  {
    id: 'plum',
    nameEn: 'Royal Indigo',
    nameUr: 'رائل انڈیگو',
    descEn: 'Modern dark graphite with indigo',
    descUr: 'جدید گہرا گریفائٹ اور انڈیگو رنگ',
    isDark: true,
    swatches: {
      canvas: '#0f0e1a',
      surface: '#181629',
      border: '#2d2948',
      accent: '#4f46e5',
      accentSoft: '#1e1b4b',
      text: '#eef2ff',
    },
  },
  {
    id: 'carbon',
    nameEn: 'Carbon Gold',
    nameUr: 'کاربن گولڈ',
    descEn: 'Matte charcoal with warm amber accent',
    descUr: 'میٹ چارکول اور گرم گولڈن امبر رنگ',
    isDark: true,
    swatches: {
      canvas: '#121110',
      surface: '#1c1a17',
      border: '#332e27',
      accent: '#b45309',
      accentSoft: '#451a03',
      text: '#faf6f0',
    },
  },
];

export const DEFAULT_LIGHT_THEME: CanonicalThemeId = 'sapphire';
export const DEFAULT_DARK_THEME: CanonicalThemeId = 'midnight';

export function resolveThemeId(raw?: string | null): CanonicalThemeId {
  if (!raw || raw === 'light') return DEFAULT_LIGHT_THEME;
  if (raw === 'dark') return DEFAULT_DARK_THEME;
  const found = THEME_LIST.find((t) => t.id === raw);
  return found ? found.id : DEFAULT_LIGHT_THEME;
}

export function getThemeMeta(raw?: string | null): ThemeMeta {
  const id = resolveThemeId(raw);
  return THEME_LIST.find((t) => t.id === id) || THEME_LIST[0];
}

export function isDarkTheme(raw?: string | null): boolean {
  return getThemeMeta(raw).isDark;
}

export function toggleLightDarkTheme(raw?: string | null): CanonicalThemeId {
  const current = getThemeMeta(raw);
  if (current.isDark) {
    if (current.id === 'obsidian') return 'emerald';
    if (current.id === 'carbon') return 'paper';
    if (current.id === 'plum') return 'sapphire';
    return DEFAULT_LIGHT_THEME;
  }
  if (current.id === 'emerald') return 'obsidian';
  if (current.id === 'paper') return 'carbon';
  if (current.id === 'teal') return 'obsidian';
  return DEFAULT_DARK_THEME;
}
