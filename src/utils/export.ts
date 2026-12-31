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

export function exportToCsv(filename: string, rows: Record<string, unknown>[]) {
  const cleanName = `${safeFilePart(filename.replace(/\.csv$/i, ''))}.csv`;
  const headers = rows.length > 0 ? Array.from(rows.reduce((set, r) => {
    Object.keys(r).forEach((k) => set.add(k));
    return set;
  }, new Set<string>())) : ['Info'];

  const escapeCsv = (val: unknown): string => {
    const s = String(val ?? '');
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const lines = [headers.map(escapeCsv).join(',')];
  if (rows.length === 0) {
    lines.push('No records');
  } else {
    for (const r of rows) {
      lines.push(headers.map((h) => escapeCsv(r[h])).join(','));
    }
  }
  // UTF-8 BOM ensures Excel opens Urdu/Unicode columns cleanly
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {type: 'text/csv;charset=utf-8;'});
  triggerBlobDownload(blob, cleanName);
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

async function waitForImagesQuick(root: HTMLElement, timeoutMs = 300): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img')).filter((img) => !img.complete);
  if (imgs.length === 0) return;
  await Promise.race([
    Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((res) => {
            img.addEventListener('load', () => res(), {once: true});
            img.addEventListener('error', () => res(), {once: true});
          }),
      ),
    ),
    new Promise<void>((res) => setTimeout(res, timeoutMs)),
  ]);
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function shareOrDownloadPdfBlob(
  blob: Blob,
  filename: string,
  shareTitle?: string,
): Promise<'shared' | 'downloaded'> {
  const cleanName = `${safeFilePart(filename.replace(/\.pdf$/i, ''))}.pdf`;
  try {
    const file = new File([blob], cleanName, {type: 'application/pdf'});
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({files: [file]})
    ) {
      await navigator.share({
        title: shareTitle || cleanName.replace(/\.pdf$/i, ''),
        files: [file],
      });
      return 'shared';
    }
  } catch (err) {
    // User cancelled share sheet — do not force duplicate download
    if (err instanceof Error && err.name === 'AbortError') {
      return 'shared';
    }
  }
  triggerBlobDownload(blob, cleanName);
  return 'downloaded';
}

export async function downloadElementAsPdf(
  element: HTMLElement | null,
  filename: string,
  opts?: {
    mode?: 'a4' | 'thermal80';
    orientation?: 'portrait' | 'landscape';
    marginMm?: number;
    share?: boolean;
    shareTitle?: string;
    onProgress?: (pct: number, label: string) => void;
  },
): Promise<Blob> {
  if (!element || typeof window === 'undefined') {
    throw new Error('Printable element is not available.');
  }
  opts?.onProgress?.(10, 'Preparing PDF...');
  const [{default: html2canvas}, {jsPDF}] = await Promise.all([
    import('html2canvas-pro'),
    import('jspdf'),
  ]);

  const mode = opts?.mode ?? 'a4';
  const orientation = opts?.orientation ?? 'portrait';
  const margin = opts?.marginMm ?? (mode === 'thermal80' ? 2.5 : 6);

  // Brief wait only for uncached images (do not stall on font loading)
  await waitForImagesQuick(element, 300);

  const rect = element.getBoundingClientRect();
  const wasHidden = rect.width === 0 || rect.height === 0;
  let captureTarget: HTMLElement = element;
  let tempWrapper: HTMLDivElement | null = null;

  if (wasHidden) {
    tempWrapper = document.createElement('div');
    tempWrapper.style.cssText = `position:fixed;left:-12000px;top:0;z-index:-1;background:#ffffff;width:${mode === 'thermal80' ? '320px' : orientation === 'landscape' ? '1100px' : '794px'};`;
    const cloned = element.cloneNode(true) as HTMLElement;
    cloned.style.display = 'block';
    cloned.style.visibility = 'visible';
    cloned.classList.remove('hidden');
    tempWrapper.appendChild(cloned);
    document.body.appendChild(tempWrapper);
    captureTarget = cloned;
  }

  try {
    opts?.onProgress?.(35, 'Rendering layout...');
    const canvas = await html2canvas(captureTarget, {
      scale: mode === 'thermal80' ? 2.2 : 2.0,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      removeContainer: true,
      windowWidth: captureTarget.scrollWidth || undefined,
    });

    opts?.onProgress?.(75, 'Building PDF...');
    // High-quality JPEG preserves sharp logos, signatures, and small text while staying fast & compact
    const imgData = canvas.toDataURL('image/jpeg', 0.96);
    const cleanName = `${safeFilePart(filename.replace(/\.pdf$/i, ''))}.pdf`;

    let pdf: InstanceType<typeof jsPDF>;
    if (mode === 'thermal80') {
      const pdfWidthMm = 80;
      const printableW = pdfWidthMm - margin * 2;
      const imgHeightMm = (canvas.height * printableW) / canvas.width;
      const pdfHeightMm = Math.max(95, imgHeightMm + margin * 2);
      pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: [pdfWidthMm, pdfHeightMm],
      });
      pdf.addImage(imgData, 'JPEG', margin, margin, printableW, imgHeightMm, undefined, 'FAST');
    } else {
      pdf = new jsPDF({
        orientation,
        unit: 'mm',
        format: 'a4',
      });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const printableW = pageWidth - margin * 2;
      const printableH = pageHeight - margin * 2;
      const imgHeightMm = (canvas.height * printableW) / canvas.width;

      let heightLeft = imgHeightMm;
      let position = margin;
      pdf.addImage(imgData, 'JPEG', margin, position, printableW, imgHeightMm, undefined, 'FAST');
      heightLeft -= printableH;

      while (heightLeft > 1) {
        pdf.addPage();
        position = margin - (imgHeightMm - heightLeft);
        pdf.addImage(imgData, 'JPEG', margin, position, printableW, imgHeightMm, undefined, 'FAST');
        heightLeft -= printableH;
      }
    }

    const blob = pdf.output('blob');
    opts?.onProgress?.(95, 'Finalizing...');
    if (opts?.share) {
      await shareOrDownloadPdfBlob(blob, cleanName, opts.shareTitle);
    } else {
      triggerBlobDownload(blob, cleanName);
    }
    opts?.onProgress?.(100, 'Done');
    return blob;
  } finally {
    if (tempWrapper && tempWrapper.parentNode) {
      tempWrapper.parentNode.removeChild(tempWrapper);
    }
  }
}

export async function downloadHtmlPagesAsPdf(
  pageHtmlList: string[],
  filename: string,
  opts?: {
    orientation?: 'portrait' | 'landscape';
    marginMm?: number;
    share?: boolean;
    shareTitle?: string;
    onProgress?: (current: number, total: number) => void;
  },
): Promise<Blob> {
  if (typeof window === 'undefined' || pageHtmlList.length === 0) {
    throw new Error('No pages to export.');
  }
  const [{default: html2canvas}, {jsPDF}] = await Promise.all([
    import('html2canvas-pro'),
    import('jspdf'),
  ]);

  const orientation = opts?.orientation ?? 'portrait';
  const margin = opts?.marginMm ?? 5;
  const pagePxW = orientation === 'landscape' ? 1122 : 794;

  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
  });
  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();
  const printableW = pdfW - margin * 2;
  const printableH = pdfH - margin * 2;

  const sandbox = document.createElement('div');
  sandbox.style.cssText = `position:fixed;left:-12000px;top:0;width:${pagePxW}px;background:#ffffff;color:#0f172a;z-index:-1;`;
  document.body.appendChild(sandbox);

  const renderScale = pageHtmlList.length > 25 ? 1.6 : 2.0;
  const imgCompression = pageHtmlList.length > 25 ? 'FAST' : 'MEDIUM';

  try {
    let isFirstPdfPage = true;
    for (let i = 0; i < pageHtmlList.length; i++) {
      opts?.onProgress?.(i + 1, pageHtmlList.length);
      sandbox.innerHTML = pageHtmlList[i];
      await waitForImagesQuick(sandbox, 400);

      const canvas = await html2canvas(sandbox, {
        scale: renderScale,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        logging: false,
        removeContainer: true,
        width: pagePxW,
        windowWidth: pagePxW,
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.95);
      const imgHeightMm = (canvas.height * printableW) / canvas.width;

      if (!isFirstPdfPage) pdf.addPage();
      isFirstPdfPage = false;

      if (imgHeightMm <= printableH + 1) {
        pdf.addImage(imgData, 'JPEG', margin, margin, printableW, Math.min(imgHeightMm, printableH), undefined, imgCompression);
      } else {
        // Slice safely if a single section slightly exceeds 1 A4 sheet
        let heightLeft = imgHeightMm;
        let pos = margin;
        pdf.addImage(imgData, 'JPEG', margin, pos, printableW, imgHeightMm, undefined, imgCompression);
        heightLeft -= printableH;
        while (heightLeft > 1) {
          pdf.addPage();
          pos = margin - (imgHeightMm - heightLeft);
          pdf.addImage(imgData, 'JPEG', margin, pos, printableW, imgHeightMm, undefined, imgCompression);
          heightLeft -= printableH;
        }
      }

      // Yield briefly to UI thread so progress updates smoothly
      await new Promise((r) => setTimeout(r, 0));
    }

    const cleanName = `${safeFilePart(filename.replace(/\.pdf$/i, ''))}.pdf`;
    const blob = pdf.output('blob');
    if (opts?.share) {
      await shareOrDownloadPdfBlob(blob, cleanName, opts.shareTitle);
    } else {
      triggerBlobDownload(blob, cleanName);
    }
    return blob;
  } finally {
    if (sandbox.parentNode) sandbox.parentNode.removeChild(sandbox);
  }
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
