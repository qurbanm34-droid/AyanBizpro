const API_BASE_KEY = 'ipkbizpro_api_base_url';

export function getApiBase(): string {
  try {
    const saved = (localStorage.getItem(API_BASE_KEY) || '').trim().replace(/\/+$/, '');
    if (saved && /^https?:\/\//i.test(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  const envBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (envBase && /^https?:\/\//i.test(envBase)) return envBase;
  return '';
}

export function setApiBase(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (!clean) {
      localStorage.removeItem(API_BASE_KEY);
    } else if (/^https?:\/\//i.test(clean)) {
      localStorage.setItem(API_BASE_KEY, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export function buildApiUrl(path: string): string {
  const base = getApiBase();
  if (!base) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function isStandaloneOfflineShell(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  const host = window.location.hostname;
  return (
    proto === 'file:' ||
    proto === 'capacitor:' ||
    proto === 'ionic:' ||
    host === 'localhost' && !window.location.port
  );
}

export interface ApiFetchResult<T> {
  ok: boolean;
  status: number;
  data: T;
  nonJson?: boolean;
  error?: string;
}

export async function apiFetchJson<T = Record<string, unknown>>(
  path: string,
  options?: RequestInit,
  lang: 'en' | 'ur' = 'en',
): Promise<ApiFetchResult<T>> {
  const url = buildApiUrl(path);
  let res: Response;
  try {
    res = await fetch(url, options);
  } catch {
    return {
      ok: false,
      status: 0,
      data: {} as T,
      error:
        lang === 'ur'
          ? 'سرور سے رابطہ نہیں ہو سکا۔ اگر آپ آف لائن یا APK/EXE میں ہیں تو نیچے "سرور URL" سیٹ کریں یا آف لائن کام جاری رکھیں۔'
          : 'Could not reach the sync server. If you are offline or using APK/EXE, set the Server URL below or continue offline.',
    };
  }

  const text = await res.text();
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const trimmed = text.trim();
  const looksLikeHtml = trimmed.startsWith('<!') || trimmed.startsWith('<html') || contentType.includes('text/html');

  if (looksLikeHtml || (!trimmed && !contentType.includes('application/json'))) {
    return {
      ok: false,
      status: res.status,
      data: {} as T,
      nonJson: true,
      error:
        lang === 'ur'
          ? 'اس ایپ/ڈومین پر بیک اینڈ سرور موجود نہیں۔ ملٹی ڈیوائس لاگ ان اور سنک کے لیے نیچے اپنا لائیو سرور URL (https://...) درج کریں۔'
          : 'No backend sync server found at this address (received HTML instead of JSON). If using APK/EXE or static hosting, enter your live Server URL (https://...) below.',
    };
  }

  if (!trimmed) {
    return {
      ok: res.ok,
      status: res.status,
      data: {} as T,
      error: res.ok
        ? undefined
        : lang === 'ur'
          ? `سرور ایرر (${res.status})`
          : `Server error (${res.status})`,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T & {error?: string};
    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
      error: res.ok ? undefined : parsed?.error || (lang === 'ur' ? `درخواست ناکام (${res.status})` : `Request failed (${res.status})`),
    };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: {} as T,
      nonJson: true,
      error:
        lang === 'ur'
          ? 'سرور سے درست ڈیٹا (JSON) نہیں ملا۔ براہ کرم سرور URL اور انٹرنیٹ چیک کریں۔'
          : 'Server returned an unexpected non-JSON response. Please check your Server URL and connection.',
    };
  }
}
