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
  const noteLine = `<div style="font-weight:600;color:#0f172a;">${esc(e.note)}${e.billRef ? ` <span style="color:#0f766e;font-family:monospace;">[${esc(e.billRef)}]</span>` : ''}</div>`;

  if (matched && matched.items && matched.items.length > 0) {
    const itemsHtml = matched.items
      .map(
        (it) => `
        <div style="display:flex;justify-content:space-between;gap:8px;padding:${compact ? '1px 0' : '2px 0'};border-bottom:1px dotted #e2e8f0;font-size:${compact ? '8.5px' : '9px'};color:#334155;">
          <span style="font-weight:600;">• ${esc(it.name)} <span style="font-family:monospace;color:#64748b;font-weight:400;">× ${it.qty} @ ${esc(formatMoney(it.unitPrice, currency))}</span></span>
          <span style="font-family:monospace;font-weight:700;color:#0f172a;white-space:nowrap;">${esc(formatMoney(it.lineTotal, currency))}</span>
        </div>`,
      )
      .join('');
    const metaExtras = [
      matched.discount > 0 ? `${isUr ? 'رعایت' : 'Disc'}: -${formatMoney(matched.discount, currency)}` : '',
      matched.taxEnabled && matched.taxAmount > 0 ? `${isUr ? 'ٹیکس' : 'Tax'}: ${formatMoney(matched.taxAmount, currency)}` : '',
      matched.paidCash + matched.paidBank > 0 ? `${isUr ? 'وصول' : 'Paid'}: ${formatMoney(matched.paidCash + matched.paidBank, currency)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    return `
      ${noteLine}
      <div style="margin-top:3px;padding:${compact ? '2px 5px' : '4px 6px'};background:#f8fafc;border:1px solid #cbd5e1;border-radius:3px;">
        <div style="font-size:${compact ? '8px' : '8.5px'};font-weight:700;color:#0f766e;margin-bottom:1px;">
          ${isUr ? 'خریداری شدہ اشیاء:' : 'Items Purchased:'}
        </div>
        ${itemsHtml}
        ${metaExtras ? `<div style="font-size:8px;color:#64748b;margin-top:2px;font-family:monospace;">${esc(metaExtras)}</div>` : ''}
      </div>
    `;
  }

  if (e.billNotes && e.billNotes.trim()) {
    return `
      ${noteLine}
      <div style="font-size:${compact ? '8.5px' : '9px'};color:#334155;margin-top:2px;white-space:pre-wrap;line-height:1.35;background:#f8fafc;border-left:2px solid #0f766e;padding:2px 6px;">${esc(e.billNotes)}</div>
    `;
  }

  return noteLine;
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
}): string {
  const {business, docTitle, docSubtitle, refNo, dateStr, isUr} = opts;
  const logoImg = business.logoDataUrl
    ? `<img src="${business.logoDataUrl}" alt="${esc(business.name)}" style="width:62px;height:62px;object-fit:contain;border:2px solid #0f766e;border-radius:8px;padding:3px;background:#ffffff;flex-shrink:0;" />`
    : `<div style="width:54px;height:54px;border-radius:8px;background:#0f766e;color:#ffffff;font-weight:800;font-size:24px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${esc(business.name.slice(0, 1).toUpperCase())}</div>`;

  const contactLine = [
    business.address ? esc(business.address) : '',
    business.phone ? `Tel: ${esc(business.phone)}` : '',
    business.ownerName ? `${isUr ? 'مالک:' : 'Prop:'} ${esc(business.ownerName)}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');

  return `
    <div style="background:#0f172a;color:#ffffff;padding:6px 16px;display:flex;justify-content:space-between;align-items:center;font-size:10px;letter-spacing:0.4px;">
      <span style="font-weight:700;">${esc(business.businessType || (isUr ? 'آفیشل بزنس پیڈ' : 'OFFICIAL BUSINESS LETTERHEAD'))}</span>
      <span style="font-family:monospace;">${esc(dateStr || todayIso())}${refNo ? `  ·  ${esc(refNo)}` : ''}</span>
    </div>
    <div style="padding:14px 16px 12px;border-bottom:3px double #0f766e;background:#f8fafc;display:flex;justify-content:space-between;align-items:center;gap:14px;">
      <div style="display:flex;align-items:center;gap:12px;min-width:0;">
        ${logoImg}
        <div style="min-width:0;">
          <div style="font-size:22px;font-weight:800;color:#0f172a;line-height:1.15;">${esc(business.name)}</div>
          ${contactLine ? `<div style="font-size:11px;color:#334155;margin-top:4px;font-weight:500;">${contactLine}</div>` : ''}
        </div>
      </div>
      <div style="text-align:${isUr ? 'left' : 'right'};flex-shrink:0;border:2px solid #0f766e;background:#ffffff;padding:6px 12px;border-radius:6px;">
        <div style="font-size:12px;font-weight:800;color:#0f766e;text-transform:uppercase;letter-spacing:0.5px;">${esc(docTitle)}</div>
        ${docSubtitle ? `<div style="font-size:10px;color:#475569;margin-top:2px;font-weight:600;">${esc(docSubtitle)}</div>` : ''}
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
      <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:40px;margin-top:16px;padding:0 16px 4px;">
        <div style="flex:1;text-align:center;">
          <div style="height:28px;"></div>
          <div style="border-top:1px dashed #64748b;padding-top:4px;font-size:10px;color:#334155;font-weight:600;">
            ${isUr ? 'دستخط گاہک / وصول کنندہ' : 'Customer / Receiver Signature'}
          </div>
        </div>
        <div style="flex:1;text-align:center;">
          <div style="min-height:28px;display:flex;align-items:flex-end;justify-content:center;padding-bottom:2px;">
            ${hasSig ? `<img src="${signatureDataUrl}" alt="Signature" style="max-height:46px;max-width:170px;object-fit:contain;display:block;" />` : ''}
          </div>
          <div style="border-top:1px solid #0f172a;padding-top:4px;font-size:10px;color:#0f172a;font-weight:700;">
            ${isUr ? 'دستخط مالک / مجاز افسر اور مہر' : 'Authorized Signature & Stamp'}
          </div>
          ${signerName ? `<div style="font-size:9px;color:#475569;margin-top:1px;">${esc(signerName)}</div>` : ''}
        </div>
      </div>
    `
    : '';

  return `
    ${sigBlock}
    <div style="margin-top:10px;background:#f1f5f9;border-top:2px solid #0f172a;padding:7px 16px;display:flex;justify-content:space-between;align-items:center;font-size:10px;color:#334155;">
      <div style="display:flex;align-items:center;gap:6px;">
        <img src="${APP_BRAND.logoUrl}" alt="${esc(APP_BRAND.name)}" style="width:16px;height:16px;border-radius:3px;object-fit:contain;" />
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
    <div dir="${isUr ? 'rtl' : 'ltr'}" style="width:${width};background:#ffffff;color:#0f172a;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;box-sizing:border-box;padding:12px;">
      <div style="border:2px solid #0f172a;border-radius:4px;background:#ffffff;overflow:hidden;">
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

  // Order entries oldest→newest OR keep provided order; keep provided order for user consistency
  const rowsPerFirstPage = 16;
  const rowsPerNextPage = 22;
  const chunks: LedgerEntry[][] = [];
  if (entries.length === 0) {
    chunks.push([]);
  } else {
    chunks.push(entries.slice(0, rowsPerFirstPage));
    let i = rowsPerFirstPage;
    while (i < entries.length) {
      chunks.push(entries.slice(i, i + rowsPerNextPage));
      i += rowsPerNextPage;
    }
  }

  const totalPages = chunks.length;
  const alignStart = isUr ? 'right' : 'left';
  const alignEnd = isUr ? 'left' : 'right';

  return chunks.map((chunk, pageIdx) => {
    const isFirst = pageIdx === 0;
    const isLast = pageIdx === totalPages - 1;
    const startIndex = pageIdx === 0 ? 0 : rowsPerFirstPage + (pageIdx - 1) * rowsPerNextPage;

    const partyCard = isFirst
      ? `
        <div style="margin:12px 16px 8px;border:1.5px solid #cbd5e1;border-radius:6px;padding:10px 14px;background:#ffffff;display:flex;justify-content:space-between;align-items:center;gap:12px;">
          <div>
            <div style="font-size:10px;color:#0f766e;font-weight:700;text-transform:uppercase;">
              ${party.kind === 'customer' ? (isUr ? 'گاہک کھاتہ' : 'Customer Account') : (isUr ? 'سپلائر کھاتہ' : 'Supplier Account')}
            </div>
            <div style="font-size:18px;font-weight:800;color:#0f172a;margin-top:2px;">${esc(party.name)}</div>
            <div style="font-size:11px;color:#475569;margin-top:2px;">
              ${[party.phone, party.address, party.dueDate ? `${isUr ? 'آخری تاریخ:' : 'Due:'} ${party.dueDate}` : ''].filter(Boolean).map(esc).join('  ·  ') || '—'}
            </div>
          </div>
          <div style="text-align:${alignEnd};background:${meta.bg};border:1.5px solid ${meta.color};border-radius:6px;padding:6px 12px;">
            <div style="font-size:10px;font-weight:700;color:${meta.color};">${meta.label}</div>
            <div style="font-size:20px;font-weight:800;font-family:monospace;color:${meta.color};">${esc(formatMoney(st.amount, currency))}</div>
          </div>
        </div>
        <div style="margin:0 16px 10px;display:flex;gap:8px;font-size:11px;">
          <div style="flex:1;border:1px solid #cbd5e1;border-radius:5px;padding:6px 10px;background:#f8fafc;">
            <div style="color:#475569;font-size:10px;">${party.kind === 'customer' ? (isUr ? 'کل ادھار / بل' : 'Total Credit / Bills') : (isUr ? 'کل واجب الادا بل' : 'Total Payable Bills')}</div>
            <div style="font-weight:800;font-family:monospace;font-size:13px;color:#be123c;margin-top:2px;">${esc(formatMoney(totalCredit, currency))}</div>
          </div>
          <div style="flex:1;border:1px solid #cbd5e1;border-radius:5px;padding:6px 10px;background:#f8fafc;">
            <div style="color:#475569;font-size:10px;">${party.kind === 'customer' ? (isUr ? 'کل وصولی' : 'Total Received') : (isUr ? 'کل ادائیگی' : 'Total Paid')}</div>
            <div style="font-weight:800;font-family:monospace;font-size:13px;color:#047857;margin-top:2px;">${esc(formatMoney(totalPayment, currency))}</div>
          </div>
          <div style="flex:1;border:1px solid #cbd5e1;border-radius:5px;padding:6px 10px;background:#f8fafc;">
            <div style="color:#475569;font-size:10px;">${isUr ? 'کل اندراجات' : 'Total Entries'}</div>
            <div style="font-weight:800;font-family:monospace;font-size:13px;color:#0f172a;margin-top:2px;">${entries.length}</div>
          </div>
        </div>
      `
      : `
        <div style="margin:8px 16px 6px;font-size:12px;font-weight:700;color:#0f172a;border-bottom:1px solid #cbd5e1;padding-bottom:4px;">
          ${esc(party.name)} — ${isUr ? 'تفصیلی اندراجات (جاری)' : 'Detailed Entries (Continued)'}
        </div>
      `;

    const rowsHtml =
      chunk.length === 0
        ? `<tr><td colspan="6" style="padding:20px;text-align:center;color:#64748b;border:1px solid #cbd5e1;">${isUr ? 'کوئی اندراج موجود نہیں۔' : 'No ledger entries recorded.'}</td></tr>`
        : chunk
            .map((e, idx) => {
              const bSt = getStatus(party.kind, e.balanceAfter);
              const bMeta = statusMeta(bSt.state, isUr);
              const rowBg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
              return `
                <tr style="background:${rowBg};">
                  <td style="padding:6px 7px;border:1px solid #cbd5e1;font-family:monospace;font-size:10px;color:#475569;text-align:center;">${startIndex + idx + 1}</td>
                  <td style="padding:6px 7px;border:1px solid #cbd5e1;font-family:monospace;font-size:10px;white-space:nowrap;color:#0f172a;">${esc(e.date)}</td>
                  <td style="padding:6px 7px;border:1px solid #cbd5e1;font-size:10px;font-weight:700;white-space:nowrap;color:${e.type === 'credit' ? '#be123c' : '#047857'};">
                    ${e.type === 'credit' ? (isUr ? 'ادھار' : 'Credit') : (isUr ? 'ادائیگی' : 'Payment')}
                  </td>
                  <td style="padding:6px 8px;border:1px solid #cbd5e1;font-size:10px;color:#0f172a;">
                    ${renderEntryDetailsHtml(e, invoiceMap, currency, isUr)}
                  </td>
                  <td style="padding:6px 7px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:10px;font-weight:700;white-space:nowrap;color:${e.type === 'credit' ? '#be123c' : '#047857'};">
                    ${e.type === 'credit' ? '+' : '-'}${esc(formatMoney(e.amount, currency))}
                  </td>
                  <td style="padding:6px 7px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:10px;font-weight:700;white-space:nowrap;color:${bMeta.color};">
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
        })}
        ${partyCard}
        <div style="padding:0 16px;">
          <table style="width:100%;border-collapse:collapse;font-size:11px;">
            <thead>
              <tr style="background:#0f172a;color:#ffffff;">
                <th style="padding:7px 6px;border:1px solid #0f172a;width:30px;">#</th>
                <th style="padding:7px 7px;border:1px solid #0f172a;text-align:${alignStart};width:82px;">${isUr ? 'تاریخ' : 'Date'}</th>
                <th style="padding:7px 7px;border:1px solid #0f172a;text-align:${alignStart};width:68px;">${isUr ? 'قسم' : 'Type'}</th>
                <th style="padding:7px 8px;border:1px solid #0f172a;text-align:${alignStart};">${isUr ? 'تفصیل / نوٹ' : 'Details / Bill Note'}</th>
                <th style="padding:7px 7px;border:1px solid #0f172a;text-align:${alignEnd};width:96px;">${isUr ? 'رقم' : 'Amount'}</th>
                <th style="padding:7px 7px;border:1px solid #0f172a;text-align:${alignEnd};width:96px;">${isUr ? 'بقایا' : 'Balance'}</th>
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

  // 1) Summary Index pages (up to 26 parties per page)
  const summaryChunks = chunkArray(parties, 26);
  summaryChunks.forEach((pChunk, sIdx) => {
    const startNo = sIdx * 26;
    const rows = pChunk
      .map((p, i) => {
        const list = entriesByParty.get(p.id) || [];
        const credit = list.filter((x) => x.type === 'credit').reduce((s, x) => s + x.amount, 0);
        const paid = list.filter((x) => x.type === 'payment').reduce((s, x) => s + x.amount, 0);
        const st = getStatus(p.kind, p.balance);
        const meta = statusMeta(st.state, isUr);
        return `
          <tr style="background:${i % 2 === 0 ? '#ffffff' : '#f8fafc'};">
            <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;font-size:10px;color:#475569;">${startNo + i + 1}</td>
            <td style="padding:5px 7px;border:1px solid #cbd5e1;font-size:10px;font-weight:700;color:#0f172a;">
              ${esc(p.name)}
              ${p.phone ? `<span style="font-weight:400;color:#64748b;font-family:monospace;font-size:9px;"> · ${esc(p.phone)}</span>` : ''}
            </td>
            <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;font-size:10px;">${list.length}</td>
            <td style="padding:5px 7px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:10px;color:#be123c;">${esc(formatMoney(credit, currency))}</td>
            <td style="padding:5px 7px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:10px;color:#047857;">${esc(formatMoney(paid, currency))}</td>
            <td style="padding:5px 7px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:10px;font-weight:800;color:${meta.color};">${esc(formatMoney(st.amount, currency))}</td>
          </tr>
        `;
      })
      .join('');

    rawBodies.push({
      html: `
        ${sIdx === 0 ? `
          <div style="margin:10px 16px;display:flex;gap:8px;font-size:11px;">
            <div style="flex:1;background:#fff1f2;border:1.5px solid #be123c;border-radius:6px;padding:7px 10px;">
              <div style="font-size:10px;color:#9f1239;font-weight:600;">${isUr ? 'کل وصول طلب' : 'Total Receivable'}</div>
              <div style="font-size:15px;font-weight:800;font-family:monospace;color:#be123c;">${esc(formatMoney(totalReceivable, currency))}</div>
            </div>
            <div style="flex:1;background:#ecfdf5;border:1.5px solid #047857;border-radius:6px;padding:7px 10px;">
              <div style="font-size:10px;color:#065f46;font-weight:600;">${isUr ? 'کل واجب الادا' : 'Total Payable'}</div>
              <div style="font-size:15px;font-weight:800;font-family:monospace;color:#047857;">${esc(formatMoney(totalPayable, currency))}</div>
            </div>
            <div style="flex:1;background:#f8fafc;border:1.5px solid #0f172a;border-radius:6px;padding:7px 10px;">
              <div style="font-size:10px;color:#334155;font-weight:600;">${isUr ? 'مجموعی صاف حساب' : 'Net Position'}</div>
              <div style="font-size:15px;font-weight:800;font-family:monospace;color:#0f172a;">${esc(formatMoney(Math.abs(totalReceivable - totalPayable), currency))}</div>
            </div>
          </div>
        ` : ''}
        <div style="padding:0 16px;">
          <div style="font-size:11px;font-weight:800;color:#0f766e;margin:4px 0 6px;">
            ${isUr ? `خلاصہ فہرست (${parties.length} کھاتے)` : `SUMMARY INDEX (${parties.length} Accounts)`}
          </div>
          <table style="width:100%;border-collapse:collapse;">
            <thead>
              <tr style="background:#0f172a;color:#ffffff;font-size:10px;">
                <th style="padding:6px;border:1px solid #0f172a;width:28px;">#</th>
                <th style="padding:6px 7px;border:1px solid #0f172a;text-align:${alignStart};">${isUr ? 'نام اور فون' : 'Account Name & Phone'}</th>
                <th style="padding:6px;border:1px solid #0f172a;width:54px;">${isUr ? 'اندراجات' : 'Entries'}</th>
                <th style="padding:6px 7px;border:1px solid #0f172a;text-align:${alignEnd};width:92px;">${isUr ? 'کل ادھار' : 'Total Credit'}</th>
                <th style="padding:6px 7px;border:1px solid #0f172a;text-align:${alignEnd};width:92px;">${isUr ? 'کل ادائیگی' : 'Total Paid'}</th>
                <th style="padding:6px 7px;border:1px solid #0f172a;text-align:${alignEnd};width:96px;">${isUr ? 'بقایا' : 'Balance'}</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `,
    });
  });

  // 2) Full entry-by-entry detail for EVERY customer/supplier (packed smartly ~24 lines per A4 page for speed!)
  const MAX_UNITS_PER_PAGE = 26;
  let curBlocks: string[] = [];
  let curUnits = 0;

  const flushDetailPage = () => {
    if (curBlocks.length === 0) return;
    rawBodies.push({
      html: `<div style="padding:10px 16px 0;display:flex;flex-direction:column;gap:12px;">${curBlocks.join('')}</div>`,
    });
    curBlocks = [];
    curUnits = 0;
  };

  for (const p of parties) {
    const pEntries = (entriesByParty.get(p.id) || []).slice();
    const st = getStatus(p.kind, p.balance);
    const meta = statusMeta(st.state, isUr);
    const totalCredit = pEntries.filter((x) => x.type === 'credit').reduce((s, x) => s + x.amount, 0);
    const totalPaid = pEntries.filter((x) => x.type === 'payment').reduce((s, x) => s + x.amount, 0);

    // Split a very long party across multiple pages cleanly
    const entryChunks = chunkArray(pEntries, 20);
    entryChunks.forEach((eChunk, cIdx) => {
      const neededUnits = 3 + Math.max(1, eChunk.length);
      if (curUnits > 0 && curUnits + neededUnits > MAX_UNITS_PER_PAGE) {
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
                    <td style="padding:4px 6px;border:1px solid #cbd5e1;font-family:monospace;font-size:9.5px;white-space:nowrap;">${esc(e.date)}</td>
                    <td style="padding:4px 6px;border:1px solid #cbd5e1;font-size:9.5px;font-weight:700;white-space:nowrap;color:${e.type === 'credit' ? '#be123c' : '#047857'};">
                      ${e.type === 'credit' ? (isUr ? 'ادھار' : 'Credit') : (isUr ? 'ادائیگی' : 'Payment')}
                    </td>
                    <td style="padding:4px 7px;border:1px solid #cbd5e1;font-size:9.5px;color:#0f172a;">
                      ${renderEntryDetailsHtml(e, invoiceMap, currency, isUr, true)}
                    </td>
                    <td style="padding:4px 6px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:9.5px;font-weight:700;white-space:nowrap;color:${e.type === 'credit' ? '#be123c' : '#047857'};">
                      ${e.type === 'credit' ? '+' : '-'}${esc(formatMoney(e.amount, currency))}
                    </td>
                    <td style="padding:4px 6px;border:1px solid #cbd5e1;text-align:${alignEnd};font-family:monospace;font-size:9.5px;font-weight:700;white-space:nowrap;">
                      ${esc(formatMoney(bSt.amount, currency))}
                    </td>
                  </tr>
                `;
              })
              .join('');

      curBlocks.push(`
        <div style="border:1.5px solid #0f172a;border-radius:4px;overflow:hidden;">
          <div style="background:#f1f5f9;border-bottom:1.5px solid #0f172a;padding:6px 10px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div>
              <span style="font-size:12px;font-weight:800;color:#0f172a;">${esc(p.name)}${cIdx > 0 ? (isUr ? ' (جاری)' : ' (Cont.)') : ''}</span>
              <span style="font-size:9.5px;color:#475569;font-family:monospace;">${p.phone ? `  ·  ${esc(p.phone)}` : ''}${p.address ? `  ·  ${esc(p.address)}` : ''}</span>
            </div>
            <div style="font-size:10px;font-family:monospace;font-weight:700;white-space:nowrap;">
              <span style="color:#be123c;">${isUr ? 'ادھار:' : 'Cr:'} ${esc(formatMoney(totalCredit, currency))}</span>
              <span style="color:#047857;margin:0 6px;">${isUr ? 'ادائیگی:' : 'Pd:'} ${esc(formatMoney(totalPaid, currency))}</span>
              <span style="color:${meta.color};border:1px solid ${meta.color};background:${meta.bg};padding:1px 6px;border-radius:3px;">${isUr ? 'بقایا:' : 'Bal:'} ${esc(formatMoney(st.amount, currency))}</span>
            </div>
          </div>
          <table style="width:100%;border-collapse:collapse;">
            <thead>
              <tr style="background:#0f766e;color:#ffffff;font-size:9px;">
                <th style="padding:4px 6px;border:1px solid #0f766e;text-align:${alignStart};width:74px;">${isUr ? 'تاریخ' : 'Date'}</th>
                <th style="padding:4px 6px;border:1px solid #0f766e;text-align:${alignStart};width:56px;">${isUr ? 'قسم' : 'Type'}</th>
                <th style="padding:4px 7px;border:1px solid #0f766e;text-align:${alignStart};">${isUr ? 'تفصیل' : 'Details / Note'}</th>
                <th style="padding:4px 6px;border:1px solid #0f766e;text-align:${alignEnd};width:82px;">${isUr ? 'رقم' : 'Amount'}</th>
                <th style="padding:4px 6px;border:1px solid #0f766e;text-align:${alignEnd};width:82px;">${isUr ? 'بقایا' : 'Balance'}</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `);
      curUnits += neededUnits;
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
