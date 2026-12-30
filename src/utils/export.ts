import * as XLSX from 'xlsx';

function safeFilePart(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_').slice(0, 80) || 'Export';
}

function safeSheetName(name: string): string {
  return (name.replace(/[\\/?*[\]:]+/g, '_').trim() || 'Sheet1').slice(0, 31);
}

export function exportToExcel(filename: string, sheets: {name: string; rows: Record<string, unknown>[]}[]) {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  for (const sheet of sheets) {
    let sName = safeSheetName(sheet.name);
    let idx = 2;
    while (usedNames.has(sName)) {
      const suffix = `_${idx++}`;
      sName = `${safeSheetName(sheet.name).slice(0, 31 - suffix.length)}${suffix}`;
    }
    usedNames.add(sName);
    const safeRows = sheet.rows.length > 0 ? sheet.rows : [{Info: 'No records'}];
    const ws = XLSX.utils.json_to_sheet(safeRows);
    XLSX.utils.book_append_sheet(wb, ws, sName);
  }
  const cleanName = safeFilePart(filename.replace(/\.xlsx$/i, ''));
  XLSX.writeFile(wb, `${cleanName}.xlsx`);
}

export function triggerPrint(pdfTitle?: string) {
  if (typeof window === 'undefined') return;
  const prevTitle = document.title;
  if (pdfTitle) {
    document.title = safeFilePart(pdfTitle);
    const restore = () => {
      document.title = prevTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    setTimeout(restore, 4000);
  }
  window.print();
}

export function downloadJsonFile(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildPaymentReminderText(opts: {
  shopName: string;
  partyName: string;
  balance: number;
  currency: string;
  dueDate?: string;
  language: 'en' | 'ur';
}): string {
  const amt = `${opts.currency} ${opts.balance.toLocaleString('en-US')}`;
  if (opts.language === 'ur') {
    return `السلام علیکم ${opts.partyName}!\n${opts.shopName} کے کھاتہ کے مطابق آپ کے ذمہ ${amt} واجب الادا ہیں۔${
      opts.dueDate ? `\nآخری تاریخ: ${opts.dueDate}` : ''
    }\nبرائے مہربانی جلد ادائیگی فرمائیں۔ شکریہ!`;
  }
  return `Assalam-o-Alaikum ${opts.partyName},\nThis is a friendly reminder from ${opts.shopName}. Your pending Khata balance is ${amt}.${
    opts.dueDate ? ` Due date: ${opts.dueDate}.` : ''
  }\nKindly arrange payment at your earliest convenience. Thank you!`;
}

export function sanitizePhoneForWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `92${digits.slice(1)}`;
  return digits;
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function makeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function getDeviceName(): string {
  if (typeof navigator === 'undefined') return 'Web Device';
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'Android Phone';
  if (/iphone|ipad/i.test(ua)) return 'iPhone / iPad';
  if (/windows/i.test(ua)) return 'Windows PC';
  if (/macintosh/i.test(ua)) return 'MacBook / Mac';
  if (/linux/i.test(ua)) return 'Linux PC';
  return 'Web Browser';
}
