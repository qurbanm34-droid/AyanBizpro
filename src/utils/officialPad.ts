import type {BusinessProfile, Expense, Invoice, LedgerEntry, Party, RestockOrder, RoznamchaDay} from '../types/erp';
import {APP_BRAND} from '../config/branding';
import {formatMoney} from './mathEval';
import {todayIso} from './export';

function esc(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isSafeImgUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(url.trim());
}

function buildInvoiceLookup(invoices?: Invoice[]): Map<string, Invoice> {
  const map = new Map<string, Invoice>();
  if (!invoices) return map;
  for (const inv of invoices) {
    if (inv.number) map.set(inv.number.trim().toLowerCase(), inv);
    if (inv.id) map.set(inv.id.trim().toLowerCase(), inv);
  }
  return map;
}

function renderEntryDetailsHtml(
  e: LedgerEntry,
  invoiceMap: Map<string, Invoice>,
  currency: string,
  isUr: boolean,
  compact = false,
): string {
  const matched = e.billRef ? invoiceMap.get(e.billRef.trim().toLowerCase()) : undefined;
  const noteLine = `<div style="font-weight:600;color:#0f172a;line-height:1.2;">${esc(e.note)}${e.billRef ? ` <span style="color:#0f766e;font-family:monospace;font-weight:700;">[${esc(e.billRef)}]</span>` : ''}</div>`;

  if (matched && matched.items && matched.items.length > 0) {
    const itemsInline = matched.items
      .map(
        (it) =>
          `<span style="white-space:nowrap;">${esc(it.name)} <span style="font-family:monospace;color:#475569;">×${it.qty} (${esc(formatMoney(it.lineTotal, currency))})</span></span>`,
      )
      .join(' <span style="color:#94a3b8;">·</span> ');
    const metaExtras = [
      matched.discount > 0 ? `${isUr ? 'رعایت' : 'Disc'}: -${formatMoney(matched.discount, currency)}` : '',
      matched.taxEnabled && matched.taxAmount > 0 ? `${isUr ? 'ٹیکس' : 'Tax'}: ${formatMoney(matched.taxAmount, currency)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    return `
      ${noteLine}
      <div style="margin-top:1px;font-size:${compact ? '8px' : '8.5px'};color:#334155;line-height:1.28;">
        <span style="font-weight:700;color:#0f766e;">${isUr ? 'اشیاء:' : 'Items:'}</span> ${itemsInline}${metaExtras ? ` <span style="color:#64748b;font-family:monospace;">| ${esc(metaExtras)}</span>` : ''}
      </div>
    `;
  }

  if (e.billNotes && e.billNotes.trim()) {
    const singleLine = e.billNotes.replace(/\s*\n+\s*/g, ' · ').trim();
    return `
      ${noteLine}
      <div style="font-size:${compact ? '8px' : '8.5px'};color:#475569;margin-top:1px;line-height:1.25;">${esc(singleLine)}</div>
    `;
  }

  return noteLine;
}

function estimateEntryHeightPx(
  e: LedgerEntry,
  invoiceMap: Map<string, Invoice>,
  compact = false,
): number {
  const base = compact ? 18 : 21;
  const noteChars = (e.note || '').length + (e.billRef || '').length;
  let extra = noteChars > 62 ? Math.ceil((noteChars - 62) / 62) * 11 : 0;

  const matched = e.billRef ? invoiceMap.get(e.billRef.trim().toLowerCase()) : undefined;
  if (matched && matched.items && matched.items.length > 0) {
    const approxChars = matched.items.reduce((s, it) => s + (it.name || '').length + 14, 0);
    const lines = Math.max(1, Math.ceil(approxChars / 86));
    extra += lines * 11 + 2;
  } else if (e.billNotes && e.billNotes.trim()) {
    const flatLen = e.billNotes.replace(/\s*\n+\s*/g, ' · ').length;
    const lines = Math.max(1, Math.ceil(flatLen / 86));
    extra += lines * 11 + 2;
  }
  return base + extra;
}

function getStatus(kind: 'customer' | 'supplier', balance: number) {
  const rounded = Math.round(balance * 100) / 100;
  if (Math.abs(rounded) < 0.005) return {state: 'settled' as const, amount: 0};
  if (kind === 'customer') {
    return rounded > 0
      ? {state: 'receivable' as const, amount: rounded}
      : {state: 'payable' as const, amount: Math.abs(rounded)};
  }
  return rounded > 0
    ? {state: 'payable' as const, amount: rounded}
    : {state: 'receivable' as const, amount: Math.abs(rounded)};
}

function statusMeta(state: 'receivable' | 'payable' | 'settled', isUr: boolean) {
  if (state === 'receivable') {
    return {color: '#be123c', bg: '#fff1f2', label: isUr ? 'وصول طلب (لینا ہے)' : 'Receivable'};
  }
  if (state === 'payable') {
    return {color: '#047857', bg: '#ecfdf5', label: isUr ? 'واجب الادا (دینا ہے)' : 'Payable'};
  }
  return {color: '#475569', bg: '#f1f5f9', label: isUr ? 'حساب برابر' : 'Settled'};
}

function padHeaderHtml(opts: {
  business: BusinessProfile;
  docTitle: string;
  docSubtitle?: string;
  refNo?: string;
  dateStr?: string;
  isUr: boolean;
  compact?: boolean;
}): string {
  const {business, docTitle, docSubtitle, refNo, dateStr, isUr, compact} = opts;
  const logoSize = compact ? '46px' : '66px';
  const logoImg = business.logoDataUrl
    ? `<img src="${business.logoDataUrl}" alt="${esc(business.name)}" style="width:${logoSize};height:${logoSize};object-fit:contain;border:1.5px solid #0f766e;border-radius:7px;padding:2px;background:#ffffff;flex-shrink:0;image-rendering:auto;" />`
    : `<div style="width:${logoSize};height:${logoSize};border-radius:7px;background:#0f766e;color:#ffffff;font-weight:800;font-size:${compact ? '19px' : '26px'};display:flex;align-items:center;justify-content:center;flex-shrink:0;">${esc(business.name.slice(0, 1).toUpperCase())}</div>`;

  const contactLine = [
    business.address ? esc(business.address) : '',
    business.phone ? `Tel: ${esc(business.phone)}` : '',
    business.ownerName ? `${isUr ? 'مالک:' : 'Prop:'} ${esc(business.ownerName)}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');

  return `
    <div style="background:#0f172a;color:#ffffff;padding:4px 12px;display:flex;justify-content:space-between;align-items:center;font-size:9.5px;letter-spacing:0.3px;">
      <span style="font-weight:700;">${esc(business.businessType || (isUr ? 'آفیشل بزنس پیڈ' : 'OFFICIAL BUSINESS LETTERHEAD'))}</span>
      <span style="font-family:monospace;">${esc(dateStr || todayIso())}${refNo ? `  ·  ${esc(refNo)}` : ''}</span>
    </div>
    <div style="padding:${compact ? '6px 12px' : '10px 12px 9px'};border-bottom:2.5px double #0f766e;background:#f8fafc;display:flex;justify-content:space-between;align-items:center;gap:10px;">
      <div style="display:flex;align-items:center;gap:10px;min-width:0;">
        ${logoImg}
        <div style="min-width:0;">
          <div style="font-size:${compact ? '16px' : '20px'};font-weight:800;color:#0f172a;line-height:1.12;">${esc(business.name)}</div>
          ${contactLine ? `<div style="font-size:${compact ? '9.5px' : '10.5px'};color:#334155;margin-top:2px;font-weight:500;">${contactLine}</div>` : ''}
        </div>
      </div>
      <div style="text-align:${isUr ? 'left' : 'right'};flex-shrink:0;border:1.5px solid #0f766e;background:#ffffff;padding:${compact ? '4px 9px' : '5px 11px'};border-radius:5px;">
        <div style="font-size:${compact ? '10.5px' : '11.5px'};font-weight:800;color:#0f766e;text-transform:uppercase;letter-spacing:0.4px;">${esc(docTitle)}</div>
        ${docSubtitle ? `<div style="font-size:9px;color:#475569;margin-top:1px;font-weight:600;">${esc(docSubtitle)}</div>` : ''}
      </div>
    </div>
  `;
}

function padFooterHtml(opts: {
  business: BusinessProfile;
  isUr: boolean;
  pageNum: number;
  totalPages: number;
  includeSignatures?: boolean;
  signatureDataUrl?: string;
  signerName?: string;
}): string {
  const {business, isUr, pageNum, totalPages, includeSignatures, signatureDataUrl, signerName} = opts;
  const hasSig = isSafeImgUrl(signatureDataUrl);
  const sigBlock = includeSignatures
    ? `
      <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:40px;margin-top:10px;padding:0 14px 3px;">
        <div style="flex:1;text-align:center;">
          <div style="height:30px;"></div>
          <div style="border-top:1px dashed #64748b;padding-top:3px;font-size:9.5px;color:#334155;font-weight:600;">
            ${isUr ? 'دستخط گاہک / وصول کنندہ' : 'Customer / Receiver Signature'}
          </div>
        </div>
        <div style="flex:1;text-align:center;">
          <div style="min-height:30px;display:flex;align-items:flex-end;justify-content:center;padding-bottom:2px;">
            ${hasSig ? `<img src="${signatureDataUrl}" alt="Signature" style="max-height:54px;max-width:195px;object-fit:contain;display:block;image-rendering:auto;" />` : ''}
          </div>
          <div style="border-top:1px solid #0f172a;padding-top:3px;font-size:9.5px;color:#0f172a;font-weight:700;">
            ${isUr ? 'دستخط مالک / مجاز افسر اور مہر' : 'Authorized Signature & Stamp'}
          </div>
          ${signerName ? `<div style="font-size:8.5px;color:#475569;margin-top:1px;">${esc(signerName)}</div>` : ''}
        </div>
      </div>
    `
    : '';

  return `
    ${sigBlock}
    <div style="margin-top:6px;background:#f1f5f9;border-top:1.5px solid #0f172a;padding:5px 12px;display:flex;justify-content:space-between;align-items:center;font-size:9.5px;color:#334155;">
      <div style="display:flex;align-items:center;gap:5px;">
        <img src="${APP_BRAND.logoUrl}" alt="${esc(APP_BRAND.name)}" style="width:15px;height:15px;border-radius:3px;object-fit:contain;" />
        <span>${isUr ? 'تیار کردہ:' : 'Powered by'} <strong style="color:#0f172a;">${esc(APP_BRAND.name)}</strong></span>
      </div>
      <span style="font-weight:600;">${esc(business.invoiceFooter || business.name)}</span>
      <span style="font-family:monospace;font-weight:700;color:#0f172a;">${isUr ? `صفحہ ${pageNum} / ${totalPages}` : `Page ${pageNum} / ${totalPages}`}</span>
    </div>
  `;
}

function wrapPage(innerHtml: string, isUr: boolean, landscape = false): string {
  const width = landscape ? '1122px' : '794px';
  return `
    <div dir="${isUr ? 'rtl' : 'ltr'}" style="width:${width};background:#ffffff;color:#0f172a;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;box-sizing:border-box;padding:6px;">
      <div style="border:1.5px solid #0f172a;border-radius:3px;background:#ffffff;overflow:hidden;">
        ${innerHtml}
      </div>
    </div>
  `;
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  if (arr.length === 0) return [[]];
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export function buildSinglePartyPadPages(opts: {
  business: BusinessProfile;
  party: Party;
  entries: LedgerEntry[];
  currency: string;
  isUr: boolean;
  invoices?: Invoice[];
  signatureDataUrl?: string;
  signerName?: string;
}): string[] {
  const {business, party, entries, currency, isUr, invoices, signatureDataUrl, signerName} = opts;
  const invoiceMap = buildInvoiceLookup(invoices);
  const st = getStatus(party.kind, party.balance);
  const meta = statusMeta(st.state, isUr);
  const totalCredit = entries.filter((e) => e.type === 'credit').reduce((s, e) => s + e.amount, 0);
  const totalPayment = entries.filter((e) => e.type === 'payment').reduce((s, e) => s + e.amount, 0);

  // Smart full-page A4 height-based packing (~94-97% page fill so 5 pages collapse cleanly to ~2-3 full pages)
  const chunks: LedgerEntry[][] = [];
  const startIndices: number[] = [];
  if (entries.length === 0) {
    chunks.push([]);
    startIndices.push(0);
  } else {
    let idx = 0;
    let pageNum = 0;
    while (idx < entries.length) {
      const budgetPx = pageNum === 0 ? 790 : 885;
      let usedPx = 0;
      const pageEntries: LedgerEntry[] = [];
      startIndices.push(idx);
      while (idx < entries.length) {
        const h = estimateEntryHeightPx(entries[idx], invoiceMap, false);
        if (pageEntries.length > 0 && usedPx + h > budgetPx) break;
        pageEntries.push(entries[idx]);
        usedPx += h;
        idx++;
      }
      chunks.push(pageEntries);
      pageNum++;
    }
  }

  const totalPages = chunks.length;
  const alignStart = isUr ? 'right' : 'left';
  const alignEnd = isUr ? 'left' : 'right';

  return chunks.map((chunk, pageIdx) => {
    const isFirst = pageIdx === 0;
    const isLast = pageIdx === totalPages - 1;
    const startIndex = startIndices[pageIdx] ?? 0;

    const partyCard = isFirst
      ? `
        <div style="margin:7px 10px 5px;border:1.5px solid #cbd5e1;border-radius:5px;padding:7px 11px;background:#ffffff;display:flex;justify-content:space-between;align-items:center;gap:10px;">
          <div>
            <div style="font-size:9px;color:#0f766e;font-weight:700;text-transform:uppercase;">
              ${party.kind === 'customer' ? (isUr ? 'گاہک کھاتہ' : 'Customer Account') : (isUr ? 'سپلائر کھاتہ' : 'Supplier Account')}
            </div>
            <div style="font-size:16px;font-weight:800;color:#0f172a;margin-top:1px;">${esc(party.name)}</div>
            <div style="font-size:10px;color:#475569;margin-top:1px;">
              ${[party.phone, party.address, party.dueDate ? `${isUr ? 'آخری تاریخ:' : 'Due:'} ${party.dueDate}` : ''].filter(Boolean).map(esc).join('  ·  ') || '—'}
            </div>
          </div>
          <div style="text-align:${alignEnd};background:${meta.bg};border:1.5px solid ${meta.color};border-radius:5px;padding:4px 10px;">
            <div style="font-size:9px;font-weight:700;color:${meta.color};">${meta.label}</div>
            <div style="font-size:17px;font-weight:800;font-family:monospace;color:${meta.color};">${esc(formatMoney(st.amount, currency))}</div>
          </div>
        </div>
        <div style="margin:0 10px 6px;display:flex;gap:6px;font-size:10px;">
          <div style="flex:1;border:1px solid #cbd5e1;border-radius:4px;padding:4px 8px;background:#f8fafc;display:flex;justify-content:space-between;align-items:center;">
            <span style="color:#475569;font-size:9.5px;">${party.kind === 'customer' ? (isUr ? 'کل ادھار / بل' : 'Total Credit') : (isUr ? 'کل بل' : 'Total Bills')}</span>
            <span style="font-weight:800;font-family:monospace;font-size:11.5px;color:#be123c;">${esc(formatMoney(totalCredit, currency))}</span>
          </div>
          <div style="flex:1;border:1px solid #cbd5e1;border-radius:4px;padding:4px 8px;background:#f8fafc;display:flex;justify-content:space-between;align-items:center;">
            <span style="color:#475569;font-size:9.5px;">${party.kind === 'customer' ? (isUr ? 'کل وصولی' : 'Total Received') : (isUr ? 'کل ادائیگی' : 'Total Paid')}</span>
            <span style="font-weight:800;font-family:monospace;font-size:11.5px;color:#047857;">${esc(formatMoney(totalPayment, currency))}</span>
          </div>
          <div style="flex:1;border:1px solid #cbd5e1;border-radius:4px;padding:4px 8px;background:#f8fafc;display:flex;justify-content:space-between;align-items:center;">
            <span style="color:#475569;font-size:9.5px;">${isUr ? 'کل اندراجات' : 'Entries'}</span>
            <span style="font-weight:800;font-family:monospace;font-size:11.5px;color:#0f172a;">${entries.length}</span>
          </div>
        </div>
      `
      : `
        <div style="margin:5px 10px 4px;font-size:10.5px;font-weight:700;color:#0f172a;border-bottom:1px solid #cbd5e1;padding-bottom:2px;">
          ${esc(party.name)} — ${isUr ? 'تفصیلی اندراجات (جاری)' : 'Detailed Entries (Continued)'}
        </div>
      `;

    const rowsHtml =
      chunk.length === 0
        ? `<tr><td colspan="6" style="padding:18px;text-align:center;color:#64748b;border:1px solid #cbd5e1;">${isUr ? 'کوئی اندراج موجود نہیں۔' : 'No ledger entries recorded.'}</td></tr>`
        : chunk
            .map((e, idx) => {
              const bSt = getStatus(party.kind, e.balanceAfter);
              const bMeta = statusMeta(bSt.state, isUr);
              const rowBg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
              return `
                <tr style="background:${rowBg};">
                  <td style="padding:3px 4px;border:1px solid #cbd5e1;font-family:monospace;font-size:9px;color:#475569;text-align:center;">${startIndex + idx + 1}</td>
                  <td style="padding:3px 5px;border:1px solid #cbd5e1;font-family:monospace;font-size:9px;white-space:nowrap;color:#0f172a;">${esc(e.date)}</td>
                  <td style="padding:3px 5px;border:1px solid #cbd5e1;font-size:9px;font-weight:700;white-space:nowrap;color:${e.type === 'credit' ? '#be123c' : '#047857'};">
                    ${e.type === 'credit' ? (isUr ? 'ادھار' : 'Credit') : (isUr ? 'ادائیگی' : 'Payment')}
                  </td>
                  <td style="padding:3px 6px;border:1px solid #cbd5e1;font-size:9px;color:#0f172a;">
                    ${renderEntryDetailsHtml(e, invoiceMap, currency, isUr)}
                  </td>
                  <td style="padding:3px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:9px;font-weight:700;white-space:nowrap;color:${e.type === 'credit' ? '#be123c' : '#047857'};">
                    ${e.type === 'credit' ? '+' : '-'}${esc(formatMoney(e.amount, currency))}
                  </td>
                  <td style="padding:3px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:9px;font-weight:700;white-space:nowrap;color:${bMeta.color};">
                    ${esc(formatMoney(bSt.amount, currency))}
                  </td>
                </tr>
              `;
            })
            .join('');

    const content = `
      <div>
        ${padHeaderHtml({
          business,
          docTitle: isUr ? 'کھاتہ اسٹیٹمنٹ' : 'ACCOUNT STATEMENT',
          docSubtitle: isFirst ? party.name : `${isUr ? 'صفحہ' : 'Pg'} ${pageIdx + 1}/${totalPages}`,
          refNo: party.phone || undefined,
          isUr,
          compact: !isFirst,
        })}
        ${partyCard}
        <div style="padding:0 10px;">
          <table style="width:100%;border-collapse:collapse;font-size:9.5px;">
            <thead>
              <tr style="background:#0f172a;color:#ffffff;">
                <th style="padding:4.5px 4px;border:1px solid #0f172a;width:26px;">#</th>
                <th style="padding:4.5px 5px;border:1px solid #0f172a;text-align:${alignStart};width:70px;">${isUr ? 'تاریخ' : 'Date'}</th>
                <th style="padding:4.5px 5px;border:1px solid #0f172a;text-align:${alignStart};width:56px;">${isUr ? 'قسم' : 'Type'}</th>
                <th style="padding:4.5px 6px;border:1px solid #0f172a;text-align:${alignStart};">${isUr ? 'تفصیل / اشیاء' : 'Details / Items'}</th>
                <th style="padding:4.5px 5px;border:1px solid #0f172a;text-align:${alignEnd};width:82px;">${isUr ? 'رقم' : 'Amount'}</th>
                <th style="padding:4.5px 5px;border:1px solid #0f172a;text-align:${alignEnd};width:82px;">${isUr ? 'بقایا' : 'Balance'}</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
      ${padFooterHtml({business, isUr, pageNum: pageIdx + 1, totalPages, includeSignatures: isLast, signatureDataUrl, signerName})}
    `;

    return wrapPage(content, isUr);
  });
}

export function buildAllPartiesDetailedPadPages(opts: {
  business: BusinessProfile;
  kind: 'customer' | 'supplier';
  parties: Party[];
  allEntries: LedgerEntry[];
  currency: string;
  isUr: boolean;
  invoices?: Invoice[];
  signatureDataUrl?: string;
  signerName?: string;
}): string[] {
  const {business, kind, parties, allEntries, currency, isUr, invoices, signatureDataUrl, signerName} = opts;
  const invoiceMap = buildInvoiceLookup(invoices);
  const alignStart = isUr ? 'right' : 'left';
  const alignEnd = isUr ? 'left' : 'right';

  const entriesByParty = new Map<string, LedgerEntry[]>();
  for (const e of allEntries) {
    const list = entriesByParty.get(e.partyId);
    if (list) list.push(e);
    else entriesByParty.set(e.partyId, [e]);
  }

  let totalReceivable = 0;
  let totalPayable = 0;
  for (const p of parties) {
    const st = getStatus(p.kind, p.balance);
    if (st.state === 'receivable') totalReceivable += st.amount;
    else if (st.state === 'payable') totalPayable += st.amount;
  }

  const rawBodies: {html: string; isLast?: boolean}[] = [];

  // 1) Summary Index pages (packed tightly — up to 40 parties per full A4 page!)
  const summaryChunks = chunkArray(parties, 40);
  summaryChunks.forEach((pChunk, sIdx) => {
    const startNo = sIdx * 40;
    const rows = pChunk
      .map((p, i) => {
        const list = entriesByParty.get(p.id) || [];
        const credit = list.filter((x) => x.type === 'credit').reduce((s, x) => s + x.amount, 0);
        const paid = list.filter((x) => x.type === 'payment').reduce((s, x) => s + x.amount, 0);
        const st = getStatus(p.kind, p.balance);
        const meta = statusMeta(st.state, isUr);
        return `
          <tr style="background:${i % 2 === 0 ? '#ffffff' : '#f8fafc'};">
            <td style="padding:3px 5px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;font-size:9px;color:#475569;">${startNo + i + 1}</td>
            <td style="padding:3px 6px;border:1px solid #cbd5e1;font-size:9.5px;font-weight:700;color:#0f172a;">
              ${esc(p.name)}
              ${p.phone ? `<span style="font-weight:400;color:#64748b;font-family:monospace;font-size:8.5px;"> · ${esc(p.phone)}</span>` : ''}
            </td>
            <td style="padding:3px 5px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;font-size:9px;">${list.length}</td>
            <td style="padding:3px 6px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:9px;color:#be123c;">${esc(formatMoney(credit, currency))}</td>
            <td style="padding:3px 6px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:9px;color:#047857;">${esc(formatMoney(paid, currency))}</td>
            <td style="padding:3px 6px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:9px;font-weight:800;color:${meta.color};">${esc(formatMoney(st.amount, currency))}</td>
          </tr>
        `;
      })
      .join('');

    rawBodies.push({
      html: `
        ${sIdx === 0 ? `
          <div style="margin:7px 10px 6px;display:flex;gap:6px;font-size:10px;">
            <div style="flex:1;background:#fff1f2;border:1.5px solid #be123c;border-radius:5px;padding:5px 8px;display:flex;justify-content:space-between;align-items:center;">
              <span style="font-size:9.5px;color:#9f1239;font-weight:600;">${isUr ? 'کل وصول طلب' : 'Total Receivable'}</span>
              <span style="font-size:13px;font-weight:800;font-family:monospace;color:#be123c;">${esc(formatMoney(totalReceivable, currency))}</span>
            </div>
            <div style="flex:1;background:#ecfdf5;border:1.5px solid #047857;border-radius:5px;padding:5px 8px;display:flex;justify-content:space-between;align-items:center;">
              <span style="font-size:9.5px;color:#065f46;font-weight:600;">${isUr ? 'کل واجب الادا' : 'Total Payable'}</span>
              <span style="font-size:13px;font-weight:800;font-family:monospace;color:#047857;">${esc(formatMoney(totalPayable, currency))}</span>
            </div>
            <div style="flex:1;background:#f8fafc;border:1.5px solid #0f172a;border-radius:5px;padding:5px 8px;display:flex;justify-content:space-between;align-items:center;">
              <span style="font-size:9.5px;color:#334155;font-weight:600;">${isUr ? 'مجموعی صاف حساب' : 'Net Position'}</span>
              <span style="font-size:13px;font-weight:800;font-family:monospace;color:#0f172a;">${esc(formatMoney(Math.abs(totalReceivable - totalPayable), currency))}</span>
            </div>
          </div>
        ` : ''}
        <div style="padding:0 10px;">
          <div style="font-size:10px;font-weight:800;color:#0f766e;margin:2px 0 4px;">
            ${isUr ? `خلاصہ فہرست (${parties.length} کھاتے)` : `SUMMARY INDEX (${parties.length} Accounts)`}
          </div>
          <table style="width:100%;border-collapse:collapse;">
            <thead>
              <tr style="background:#0f172a;color:#ffffff;font-size:9.5px;">
                <th style="padding:4px 5px;border:1px solid #0f172a;width:26px;">#</th>
                <th style="padding:4px 6px;border:1px solid #0f172a;text-align:${alignStart};">${isUr ? 'نام اور فون' : 'Account Name & Phone'}</th>
                <th style="padding:4px 5px;border:1px solid #0f172a;width:48px;">${isUr ? 'اندراجات' : 'Entries'}</th>
                <th style="padding:4px 6px;border:1px solid #0f172a;text-align:${alignEnd};width:84px;">${isUr ? 'کل ادھار' : 'Total Credit'}</th>
                <th style="padding:4px 6px;border:1px solid #0f172a;text-align:${alignEnd};width:84px;">${isUr ? 'کل ادائیگی' : 'Total Paid'}</th>
                <th style="padding:4px 6px;border:1px solid #0f172a;text-align:${alignEnd};width:88px;">${isUr ? 'بقایا' : 'Balance'}</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `,
    });
  });

  // 2) Full entry-by-entry detail for EVERY customer/supplier (packed full-page ~930px per A4 page!)
  const MAX_PAGE_PX = 930;
  let curBlocks: string[] = [];
  let curPx = 0;

  const flushDetailPage = () => {
    if (curBlocks.length === 0) return;
    rawBodies.push({
      html: `<div style="padding:6px 10px 0;display:flex;flex-direction:column;gap:7px;">${curBlocks.join('')}</div>`,
    });
    curBlocks = [];
    curPx = 0;
  };

  for (const p of parties) {
    const pEntries = (entriesByParty.get(p.id) || []).slice();
    const st = getStatus(p.kind, p.balance);
    const meta = statusMeta(st.state, isUr);
    const totalCredit = pEntries.filter((x) => x.type === 'credit').reduce((s, x) => s + x.amount, 0);
    const totalPaid = pEntries.filter((x) => x.type === 'payment').reduce((s, x) => s + x.amount, 0);

    // Split a very long party across full A4 chunks using actual estimated pixel heights
    const entryChunks: LedgerEntry[][] = [];
    if (pEntries.length === 0) {
      entryChunks.push([]);
    } else {
      let ei = 0;
      while (ei < pEntries.length) {
        const sub: LedgerEntry[] = [];
        let subPx = 46; // party card header + table header
        const avail = curPx === 0 ? MAX_PAGE_PX : Math.max(220, MAX_PAGE_PX - curPx - 10);
        while (ei < pEntries.length) {
          const rh = estimateEntryHeightPx(pEntries[ei], invoiceMap, true);
          if (sub.length > 0 && subPx + rh > avail) break;
          sub.push(pEntries[ei]);
          subPx += rh;
          ei++;
        }
        entryChunks.push(sub);
      }
    }

    entryChunks.forEach((eChunk, cIdx) => {
      const chunkPx =
        46 +
        (eChunk.length === 0
          ? 24
          : eChunk.reduce((s, e) => s + estimateEntryHeightPx(e, invoiceMap, true), 0));
      if (curPx > 0 && curPx + chunkPx + 8 > MAX_PAGE_PX) {
        flushDetailPage();
      }
      const rows =
        eChunk.length === 0
          ? `<tr><td colspan="5" style="padding:6px 8px;border:1px solid #cbd5e1;color:#64748b;font-size:10px;text-align:center;">${isUr ? 'کوئی اندراج نہیں (ابتدائی/محفوظ بیلنس)' : 'No ledger entries (saved/opening balance)'}</td></tr>`
          : eChunk
              .map((e, ri) => {
                const bSt = getStatus(p.kind, e.balanceAfter);
                return `
                  <tr style="background:${ri % 2 === 0 ? '#ffffff' : '#f8fafc'};">
                    <td style="padding:2.5px 5px;border:1px solid #cbd5e1;font-family:monospace;font-size:8.5px;white-space:nowrap;">${esc(e.date)}</td>
                    <td style="padding:2.5px 5px;border:1px solid #cbd5e1;font-size:8.5px;font-weight:700;white-space:nowrap;color:${e.type === 'credit' ? '#be123c' : '#047857'};">
                      ${e.type === 'credit' ? (isUr ? 'ادھار' : 'Credit') : (isUr ? 'ادائیگی' : 'Payment')}
                    </td>
                    <td style="padding:2.5px 6px;border:1px solid #cbd5e1;font-size:8.5px;color:#0f172a;">
                      ${renderEntryDetailsHtml(e, invoiceMap, currency, isUr, true)}
                    </td>
                    <td style="padding:2.5px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:8.5px;font-weight:700;white-space:nowrap;color:${e.type === 'credit' ? '#be123c' : '#047857'};">
                      ${e.type === 'credit' ? '+' : '-'}${esc(formatMoney(e.amount, currency))}
                    </td>
                    <td style="padding:2.5px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:8.5px;font-weight:700;white-space:nowrap;">
                      ${esc(formatMoney(bSt.amount, currency))}
                    </td>
                  </tr>
                `;
              })
              .join('');

      curBlocks.push(`
        <div style="border:1px solid #0f172a;border-radius:3px;overflow:hidden;">
          <div style="background:#f1f5f9;border-bottom:1px solid #0f172a;padding:4px 8px;display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <div>
              <span style="font-size:10.5px;font-weight:800;color:#0f172a;">${esc(p.name)}${cIdx > 0 ? (isUr ? ' (جاری)' : ' (Cont.)') : ''}</span>
              <span style="font-size:8.5px;color:#475569;font-family:monospace;">${p.phone ? `  ·  ${esc(p.phone)}` : ''}${p.address ? `  ·  ${esc(p.address)}` : ''}</span>
            </div>
            <div style="font-size:9px;font-family:monospace;font-weight:700;white-space:nowrap;">
              <span style="color:#be123c;">${isUr ? 'ادھار:' : 'Cr:'} ${esc(formatMoney(totalCredit, currency))}</span>
              <span style="color:#047857;margin:0 5px;">${isUr ? 'ادائیگی:' : 'Pd:'} ${esc(formatMoney(totalPaid, currency))}</span>
              <span style="color:${meta.color};border:1px solid ${meta.color};background:${meta.bg};padding:0.5px 5px;border-radius:3px;">${isUr ? 'بقایا:' : 'Bal:'} ${esc(formatMoney(st.amount, currency))}</span>
            </div>
          </div>
          <table style="width:100%;border-collapse:collapse;">
            <thead>
              <tr style="background:#0f766e;color:#ffffff;font-size:8.5px;">
                <th style="padding:3px 5px;border:1px solid #0f766e;text-align:${alignStart};width:66px;">${isUr ? 'تاریخ' : 'Date'}</th>
                <th style="padding:3px 5px;border:1px solid #0f766e;text-align:${alignStart};width:50px;">${isUr ? 'قسم' : 'Type'}</th>
                <th style="padding:3px 6px;border:1px solid #0f766e;text-align:${alignStart};">${isUr ? 'تفصیل / اشیاء' : 'Details / Items'}</th>
                <th style="padding:3px 5px;border:1px solid #0f766e;text-align:${alignEnd};width:74px;">${isUr ? 'رقم' : 'Amount'}</th>
                <th style="padding:3px 5px;border:1px solid #0f766e;text-align:${alignEnd};width:74px;">${isUr ? 'بقایا' : 'Balance'}</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `);
      curPx += chunkPx + 7;
    });
  }
  flushDetailPage();

  const totalPages = rawBodies.length;
  return rawBodies.map((b, idx) =>
    wrapPage(
      `
        <div>
          ${padHeaderHtml({
            business,
            docTitle:
              kind === 'customer'
                ? isUr ? 'مکمل گاہک کھاتہ رپورٹ' : 'FULL CUSTOMERS LEDGER'
                : isUr ? 'مکمل سپلائر کھاتہ رپورٹ' : 'FULL SUPPLIERS LEDGER',
            docSubtitle: `${parties.length} ${isUr ? 'کھاتے' : 'Accounts'}`,
            isUr,
            compact: idx > 0,
          })}
          ${b.html}
        </div>
        ${padFooterHtml({business, isUr, pageNum: idx + 1, totalPages, includeSignatures: idx === totalPages - 1, signatureDataUrl, signerName})}
      `,
      isUr,
    ),
  );
}

const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_UR = ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'];

export function getWeekdayLabel(isoDate: string, isUr: boolean): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  if (Number.isNaN(dt.getTime())) return '';
  const day = dt.getDay();
  return isUr ? WEEKDAYS_UR[day] : WEEKDAYS_EN[day];
}

export interface CashbookPdfRow {
  day: RoznamchaDay;
  itemsSupplierLabel: string;
  expenses: number;
  supplier: number;
  outflow: number;
  extraExp: number;
  pocketMorning: number;
  pocketNight: number;
  difference: number;
  easypaisa: number;
  shopSale: number;
  dayItems?: Expense[];
}

export function buildCashbookPadPages(opts: {
  business: BusinessProfile;
  rows: CashbookPdfRow[];
  rangeLabel: string;
  currency: string;
  isUr: boolean;
  signatureDataUrl?: string;
  signerName?: string;
}): string[] {
  const {business, rows, rangeLabel, currency, isUr, signatureDataUrl, signerName} = opts;
  const alignStart = isUr ? 'right' : 'left';
  const alignEnd = isUr ? 'left' : 'right';

  const totals = rows.reduce(
    (acc, r) => ({
      expenses: acc.expenses + r.expenses,
      supplier: acc.supplier + r.supplier,
      outflow: acc.outflow + r.outflow,
      extraExp: acc.extraExp + r.extraExp,
      diff: acc.diff + r.difference,
      easypaisa: acc.easypaisa + r.easypaisa,
      shopSale: acc.shopSale + r.shopSale,
    }),
    {expenses: 0, supplier: 0, outflow: 0, extraExp: 0, diff: 0, easypaisa: 0, shopSale: 0},
  );

  // Landscape A4 fits ~18 detailed rows on page 1, ~24 on subsequent pages
  const firstPageSize = 18;
  const nextPageSize = 24;
  const chunks: CashbookPdfRow[][] = [];
  if (rows.length === 0) {
    chunks.push([]);
  } else {
    chunks.push(rows.slice(0, firstPageSize));
    let i = firstPageSize;
    while (i < rows.length) {
      chunks.push(rows.slice(i, i + nextPageSize));
      i += nextPageSize;
    }
  }

  const totalPages = chunks.length;

  return chunks.map((chunk, pIdx) => {
    const isFirst = pIdx === 0;
    const isLast = pIdx === totalPages - 1;

    const kpiStrip = isFirst
      ? `
        <div style="margin:10px 14px 8px;display:flex;gap:8px;font-size:10px;">
          <div style="flex:1;border:1.5px solid #cbd5e1;border-radius:5px;padding:6px 10px;background:#f8fafc;">
            <div style="color:#475569;font-weight:700;">${isUr ? `کل اخراجات (${rows.length} دن)` : `Total Expenses / ${rows.length} Days`}</div>
            <div style="font-size:14px;font-weight:800;font-family:monospace;color:#0f172a;margin-top:1px;">${esc(formatMoney(totals.expenses, currency))}</div>
          </div>
          <div style="flex:1;border:1.5px solid #cbd5e1;border-radius:5px;padding:6px 10px;background:#f8fafc;">
            <div style="color:#475569;font-weight:700;">${isUr ? 'سپلائر ادائیگی' : 'Total Supplier Paid'}</div>
            <div style="font-size:14px;font-weight:800;font-family:monospace;color:#1d4ed8;margin-top:1px;">${esc(formatMoney(totals.supplier, currency))}</div>
          </div>
          <div style="flex:1;border:1.5px solid ${totals.diff >= 0 ? '#047857' : '#be123c'};border-radius:5px;padding:6px 10px;background:${totals.diff >= 0 ? '#ecfdf5' : '#fff1f2'};">
            <div style="color:${totals.diff >= 0 ? '#065f46' : '#9f1239'};font-weight:700;">${isUr ? 'مجموعی فرق' : 'Net Difference'}</div>
            <div style="font-size:14px;font-weight:800;font-family:monospace;color:${totals.diff >= 0 ? '#047857' : '#be123c'};margin-top:1px;">${totals.diff >= 0 ? '+' : ''}${esc(formatMoney(totals.diff, currency))}</div>
          </div>
          <div style="flex:1;border:1.5px solid #0f766e;border-radius:5px;padding:6px 10px;background:#f0fdfa;">
            <div style="color:#115e59;font-weight:700;">${isUr ? 'کل دکان فروخت' : 'Total Shop Sale'}</div>
            <div style="font-size:14px;font-weight:800;font-family:monospace;color:#0f766e;margin-top:1px;">${esc(formatMoney(totals.shopSale, currency))}</div>
          </div>
        </div>
      `
      : '';

    const bodyRows =
      chunk.length === 0
        ? `<tr><td colspan="11" style="padding:18px;text-align:center;color:#64748b;border:1px solid #cbd5e1;">${isUr ? 'اس مدت میں کوئی ریکارڈ موجود نہیں۔' : 'No records in this range.'}</td></tr>`
        : chunk
            .map((r, i) => {
              const bg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
              const wd = getWeekdayLabel(r.day.date, isUr);
              const diffColor = r.difference >= 0 ? '#047857' : '#be123c';
              return `
                <tr style="background:${bg};font-size:9px;">
                  <td style="padding:4px 5px;border:1px solid #cbd5e1;font-family:monospace;white-space:nowrap;">
                    <div style="font-weight:700;color:#0f172a;">${esc(r.day.date)}</div>
                    <div style="font-size:8px;color:#64748b;">${esc(wd)}</div>
                  </td>
                  <td style="padding:4px 5px;border:1px solid #cbd5e1;color:#0f172a;max-width:210px;word-break:break-word;">
                    ${esc(r.itemsSupplierLabel || r.day.note || '—')}
                  </td>
                  <td style="padding:4px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;white-space:nowrap;">${esc(formatMoney(r.expenses, currency))}</td>
                  <td style="padding:4px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;white-space:nowrap;color:#1d4ed8;">${esc(formatMoney(r.supplier, currency))}</td>
                  <td style="padding:4px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;white-space:nowrap;font-weight:700;">${esc(formatMoney(r.outflow, currency))}</td>
                  <td style="padding:4px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;white-space:nowrap;color:#b45309;">${esc(formatMoney(r.extraExp, currency))}</td>
                  <td style="padding:4px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;white-space:nowrap;">${esc(formatMoney(r.pocketMorning, currency))}</td>
                  <td style="padding:4px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;white-space:nowrap;">${esc(formatMoney(r.pocketNight, currency))}</td>
                  <td style="padding:4px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;white-space:nowrap;font-weight:700;color:${diffColor};">${r.difference >= 0 ? '+' : ''}${esc(formatMoney(r.difference, currency))}</td>
                  <td style="padding:4px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;white-space:nowrap;color:#059669;">${esc(formatMoney(r.easypaisa, currency))}</td>
                  <td style="padding:4px 5px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;white-space:nowrap;font-weight:800;color:#0f766e;">${esc(formatMoney(r.shopSale, currency))}</td>
                </tr>
              `;
            })
            .join('');

    const totalRow =
      isLast && rows.length > 0
        ? `
          <tr style="background:#0f172a;color:#ffffff;font-size:9px;font-weight:800;">
            <td colspan="2" style="padding:5px 6px;border:1px solid #0f172a;text-align:${alignStart};">
              ${isUr ? `مجموعی کل (${rows.length} دن)` : `GRAND TOTAL (${rows.length} Days)`}
            </td>
            <td style="padding:5px;border:1px solid #0f172a;text-align:${alignEnd};font-family:monospace;">${esc(formatMoney(totals.expenses, currency))}</td>
            <td style="padding:5px;border:1px solid #0f172a;text-align:${alignEnd};font-family:monospace;">${esc(formatMoney(totals.supplier, currency))}</td>
            <td style="padding:5px;border:1px solid #0f172a;text-align:${alignEnd};font-family:monospace;">${esc(formatMoney(totals.outflow, currency))}</td>
            <td style="padding:5px;border:1px solid #0f172a;text-align:${alignEnd};font-family:monospace;">${esc(formatMoney(totals.extraExp, currency))}</td>
            <td colspan="2" style="padding:5px;border:1px solid #0f172a;text-align:center;">—</td>
            <td style="padding:5px;border:1px solid #0f172a;text-align:${alignEnd};font-family:monospace;">${totals.diff >= 0 ? '+' : ''}${esc(formatMoney(totals.diff, currency))}</td>
            <td style="padding:5px;border:1px solid #0f172a;text-align:${alignEnd};font-family:monospace;">${esc(formatMoney(totals.easypaisa, currency))}</td>
            <td style="padding:5px;border:1px solid #0f172a;text-align:${alignEnd};font-family:monospace;">${esc(formatMoney(totals.shopSale, currency))}</td>
          </tr>
        `
        : '';

    return wrapPage(
      `
        <div>
          ${padHeaderHtml({
            business,
            docTitle: isUr ? 'روزنامچہ رپورٹ' : 'DAILY CASHBOOK REPORT',
            docSubtitle: rangeLabel,
            isUr,
          })}
          ${kpiStrip}
          <div style="padding:0 14px 8px;">
            <table style="width:100%;border-collapse:collapse;">
              <thead>
                <tr style="background:#0f766e;color:#ffffff;font-size:8.5px;">
                  <th style="padding:5px 4px;border:1px solid #0f766e;text-align:${alignStart};">${isUr ? 'تاریخ / دن' : 'Date / Day'}</th>
                  <th style="padding:5px 4px;border:1px solid #0f766e;text-align:${alignStart};">${isUr ? 'اشیاء / سپلائر' : 'Items / Supplier'}</th>
                  <th style="padding:5px 4px;border:1px solid #0f766e;text-align:${alignEnd};">${isUr ? 'اخراجات' : 'Expenses'}</th>
                  <th style="padding:5px 4px;border:1px solid #0f766e;text-align:${alignEnd};">${isUr ? 'سپلائر' : 'Supplier'}</th>
                  <th style="padding:5px 4px;border:1px solid #0f766e;text-align:${alignEnd};">${isUr ? 'آؤٹ فلو' : 'Outflow'}</th>
                  <th style="padding:5px 4px;border:1px solid #0f766e;text-align:${alignEnd};">${isUr ? 'اضافی خرچہ' : 'Extra Exp'}</th>
                  <th style="padding:5px 4px;border:1px solid #0f766e;text-align:${alignEnd};">${isUr ? 'صبح جیب' : 'Pocket Morning'}</th>
                  <th style="padding:5px 4px;border:1px solid #0f766e;text-align:${alignEnd};">${isUr ? 'رات جیب' : 'Pocket Night'}</th>
                  <th style="padding:5px 4px;border:1px solid #0f766e;text-align:${alignEnd};">${isUr ? 'فرق' : 'Diff'}</th>
                  <th style="padding:5px 4px;border:1px solid #0f766e;text-align:${alignEnd};">${isUr ? 'ایزی پیسہ' : 'EasyPaisa'}</th>
                  <th style="padding:5px 4px;border:1px solid #0f766e;text-align:${alignEnd};">${isUr ? 'دکان فروخت' : 'Shop Sale'}</th>
                </tr>
              </thead>
              <tbody>
                ${bodyRows}
                ${totalRow}
              </tbody>
            </table>
          </div>
        </div>
        ${padFooterHtml({business, isUr, pageNum: pIdx + 1, totalPages, includeSignatures: isLast, signatureDataUrl, signerName})}
      `,
      isUr,
      true,
    );
  });
}

export function buildRestockOrderPadPages(opts: {
  business: BusinessProfile;
  order: RestockOrder;
  currency: string;
  isUr: boolean;
  signatureDataUrl?: string;
  signerName?: string;
}): string[] {
  const {business, order, currency, isUr, signatureDataUrl, signerName} = opts;
  const alignStart = isUr ? 'right' : 'left';
  const alignEnd = isUr ? 'left' : 'right';
  const isReceived = order.status === 'received';

  const totalOrdered = order.items.reduce((s, i) => s + i.orderQty * i.unitCost, 0);
  const totalReceived = order.items.reduce((s, i) => {
    const didReceive = i.received !== false;
    const qty = typeof i.receivedQty === 'number' ? i.receivedQty : i.orderQty;
    return s + (didReceive ? qty * i.unitCost : 0);
  }, 0);

  const chunks = chunkArray(order.items, 22);
  const totalPages = chunks.length;

  return chunks.map((chunk, pIdx) => {
    const isFirst = pIdx === 0;
    const isLast = pIdx === totalPages - 1;
    const startIdx = pIdx * 22;

    const metaCard = isFirst
      ? `
        <div style="margin:12px 16px 8px;border:1.5px solid #cbd5e1;border-radius:6px;padding:10px 14px;background:#ffffff;display:flex;justify-content:space-between;align-items:center;gap:12px;">
          <div>
            <div style="font-size:10px;color:#0f766e;font-weight:700;text-transform:uppercase;">
              ${isUr ? 'سپلائر' : 'Supplier'}
            </div>
            <div style="font-size:17px;font-weight:800;color:#0f172a;margin-top:2px;">${esc(order.supplierName)}</div>
            <div style="font-size:10.5px;color:#475569;margin-top:2px;font-family:monospace;">
              ${esc(order.number)} · ${esc(String(order.createdAt || todayIso()).slice(0, 10))}
              ${order.receivedAt ? ` · ${isUr ? 'وصول:' : 'Received:'} ${esc(String(order.receivedAt).slice(0, 10))}` : ''}
            </div>
            ${order.note ? `<div style="font-size:10px;color:#334155;margin-top:3px;"><strong>${isUr ? 'نوٹ:' : 'Note:'}</strong> ${esc(order.note)}</div>` : ''}
          </div>
          <div style="text-align:${alignEnd};background:${isReceived ? '#ecfdf5' : '#fef3c7'};border:1.5px solid ${isReceived ? '#047857' : '#b45309'};border-radius:6px;padding:6px 12px;">
            <div style="font-size:10px;font-weight:800;color:${isReceived ? '#047857' : '#b45309'};">
              ${isReceived ? (isUr ? 'موصول شدہ' : 'RECEIVED') : (isUr ? 'آرڈر شدہ' : 'ORDERED')}
            </div>
            <div style="font-size:17px;font-weight:800;font-family:monospace;color:${isReceived ? '#047857' : '#0f172a'};">
              ${esc(formatMoney(isReceived ? totalReceived : totalOrdered, currency))}
            </div>
          </div>
        </div>
      `
      : `
        <div style="margin:8px 16px 6px;font-size:11px;font-weight:700;color:#0f172a;border-bottom:1px solid #cbd5e1;padding-bottom:4px;">
          ${esc(order.number)} — ${esc(order.supplierName)} (${isUr ? 'جاری' : 'Cont.'})
        </div>
      `;

    const rowsHtml =
      chunk.length === 0
        ? `<tr><td colspan="${isReceived ? 7 : 6}" style="padding:18px;text-align:center;color:#64748b;border:1px solid #cbd5e1;">${isUr ? 'کوئی آئٹم منتخب نہیں۔' : 'No items selected.'}</td></tr>`
        : chunk
            .map((it, idx) => {
              const didReceive = it.received !== false;
              const recQty = typeof it.receivedQty === 'number' ? it.receivedQty : it.orderQty;
              const lineTotal = (isReceived ? (didReceive ? recQty : 0) : it.orderQty) * it.unitCost;
              const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
              return `
                <tr style="background:${!didReceive && isReceived ? '#fff1f2' : bg};font-size:10px;">
                  <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;color:#475569;">${startIdx + idx + 1}</td>
                  <td style="padding:5px 7px;border:1px solid #cbd5e1;color:#0f172a;">
                    <div style="font-weight:700;">${esc(it.name)}</div>
                    ${it.sku ? `<div style="font-size:8.5px;color:#64748b;font-family:monospace;">${esc(it.sku)}</div>` : ''}
                  </td>
                  <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;color:#475569;">${it.currentQty}</td>
                  <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;font-weight:700;">${it.orderQty}</td>
                  ${
                    isReceived
                      ? `<td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;font-weight:800;color:${didReceive && recQty > 0 ? '#047857' : '#be123c'};">${didReceive ? recQty : (isUr ? 'نہیں ملا' : '0 (Missing)')}</td>`
                      : ''
                  }
                  <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;">${esc(formatMoney(it.unitCost, currency))}</td>
                  <td style="padding:5px 7px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-weight:700;">${esc(formatMoney(lineTotal, currency))}</td>
                </tr>
              `;
            })
            .join('');

    const totalStrip = isLast
      ? `
        <div style="margin:8px 16px 0;display:flex;justify-content:flex-end;">
          <div style="min-width:250px;border:1.5px solid #0f172a;border-radius:4px;overflow:hidden;font-size:11px;">
            <div style="display:flex;justify-content:space-between;padding:5px 10px;background:#f8fafc;border-bottom:1px solid #cbd5e1;">
              <span>${isUr ? 'آرڈر شدہ کل تخمینہ' : 'Ordered Total (Est.)'}</span>
              <span style="font-family:monospace;font-weight:700;">${esc(formatMoney(totalOrdered, currency))}</span>
            </div>
            ${
              isReceived
                ? `
                  <div style="display:flex;justify-content:space-between;padding:6px 10px;background:#0f766e;color:#ffffff;font-weight:800;">
                    <span>${isUr ? 'حقیقی موصول شدہ کل' : 'Actual Received Total'}</span>
                    <span style="font-family:monospace;">${esc(formatMoney(totalReceived, currency))}</span>
                  </div>
                `
                : `
                  <div style="display:flex;justify-content:space-between;padding:6px 10px;background:#0f172a;color:#ffffff;font-weight:800;">
                    <span>${isUr ? 'کل آئٹمز' : 'Total Items'}</span>
                    <span style="font-family:monospace;">${order.items.length}</span>
                  </div>
                `
            }
          </div>
        </div>
      `
      : '';

    return wrapPage(
      `
        <div>
          ${padHeaderHtml({
            business,
            docTitle: isReceived
              ? (isUr ? 'اسٹاک وصولی رسید' : 'STOCK RECEIVING RECEIPT')
              : (isUr ? 'ریسٹاک پرچیز آرڈر' : 'RESTOCK PURCHASE ORDER'),
            docSubtitle: order.number,
            refNo: order.supplierName,
            dateStr: String(order.createdAt || todayIso()).slice(0, 10),
            isUr,
          })}
          ${metaCard}
          <div style="padding:0 16px;">
            <table style="width:100%;border-collapse:collapse;">
              <thead>
                <tr style="background:#0f172a;color:#ffffff;font-size:10px;">
                  <th style="padding:6px 5px;border:1px solid #0f172a;width:28px;">#</th>
                  <th style="padding:6px 7px;border:1px solid #0f172a;text-align:${alignStart};">${isUr ? 'آئٹم / کوڈ' : 'Item / SKU'}</th>
                  <th style="padding:6px 5px;border:1px solid #0f172a;width:60px;">${isUr ? 'موجودہ' : 'Stock'}</th>
                  <th style="padding:6px 5px;border:1px solid #0f172a;width:68px;">${isUr ? 'آرڈر مقدار' : 'Order Qty'}</th>
                  ${isReceived ? `<th style="padding:6px 5px;border:1px solid #0f172a;width:78px;">${isUr ? 'موصول مقدار' : 'Received Qty'}</th>` : ''}
                  <th style="padding:6px 6px;border:1px solid #0f172a;text-align:${alignEnd};width:82px;">${isUr ? 'ریٹ' : 'Unit Cost'}</th>
                  <th style="padding:6px 7px;border:1px solid #0f172a;text-align:${alignEnd};width:90px;">${isUr ? 'کل رقم' : 'Total'}</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
          ${totalStrip}
        </div>
        ${padFooterHtml({business, isUr, pageNum: pIdx + 1, totalPages, includeSignatures: isLast, signatureDataUrl, signerName})}
      `,
      isUr,
    );
  });
}
