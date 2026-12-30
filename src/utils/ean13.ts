export function computeEan13CheckDigit(digits12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digits12[i]) || 0;
    sum += i % 2 === 0 ? d : d * 3;
  }
  const mod = sum % 10;
  return String(mod === 0 ? 0 : 10 - mod);
}

export function generateEan13(seed?: string): string {
  const base = (seed || `${Date.now()}${Math.floor(Math.random() * 1000)}`)
    .replace(/\D/g, '')
    .slice(-10)
    .padStart(10, '0');
  const twelve = `89${base}`.slice(0, 12);
  return `${twelve}${computeEan13CheckDigit(twelve)}`;
}

export function isValidEan13(code: string): boolean {
  const clean = code.replace(/\D/g, '');
  if (clean.length !== 13) return false;
  return computeEan13CheckDigit(clean.slice(0, 12)) === clean[12];
}

export interface ParsedPriceBarcode {
  isPriceEncoded: boolean;
  prefix: string;
  itemCode: string;
  price: number;
  raw: string;
}

/**
 * Supports standard retail price-encoded EAN-13 formats starting with 20-29:
 *   PP IIIII VVVVV C
 *   - PP: 20..29 (in-store variable price prefix)
 *   - IIIII: 5-digit item code / PLU
 *   - VVVVV: 5-digit price (integer rupees/currency units or divided by 100 if decimal flag)
 *   - C: EAN-13 check digit
 */
export function parsePriceEncodedEan13(rawCode: string): ParsedPriceBarcode | null {
  const clean = rawCode.replace(/\D/g, '');
  if (clean.length !== 13) return null;
  if (!isValidEan13(clean)) return null;
  const prefix = clean.slice(0, 2);
  const pNum = Number(prefix);
  if (pNum < 20 || pNum > 29) {
    return {
      isPriceEncoded: false,
      prefix,
      itemCode: clean,
      price: 0,
      raw: clean,
    };
  }
  const itemCode = clean.slice(2, 7);
  const rawPrice = Number(clean.slice(7, 12));
  // Prefixes 20-24 = whole units (e.g. Rs), 25-29 = with 2 decimal digits
  const price = pNum >= 25 ? rawPrice / 100 : rawPrice;
  return {
    isPriceEncoded: true,
    prefix,
    itemCode,
    price,
    raw: clean,
  };
}
