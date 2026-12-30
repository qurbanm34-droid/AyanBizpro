/**
 * Safe recursive-descent arithmetic evaluator supporting +, -, *, /, parentheses, and %.
 * Supports retail shorthand like:
 *   "1000-15%" => 850
 *   "200+10%"  => 220
 *   "10-5"     => 5
 *   "100+50*2" => 200
 *   "50%"      => 0.5
 * Zero eval() or new Function() usage.
 */
export function evaluateMathExpression(raw: string): number | null {
  const input = raw.replace(/,/g, '').replace(/\s+/g, '');
  if (!input) return null;
  if (!/^[0-9+\-*/().%]+$/.test(input)) return null;

  let pos = 0;

  function peek(): string {
    return input[pos] || '';
  }

  function consume(): string {
    return input[pos++] || '';
  }

  function parseNumberWithOptionalPercent(): number {
    let start = pos;
    let hasDot = false;
    while (pos < input.length) {
      const ch = input[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !hasDot) {
        hasDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (start === pos) return NaN;
    const val = parseFloat(input.slice(start, pos));
    return Number.isFinite(val) ? val : NaN;
  }

  function parseFactor(): {value: number; isPercent: boolean} {
    if (peek() === '+') {
      consume();
      return parseFactor();
    }
    if (peek() === '-') {
      consume();
      const f = parseFactor();
      return {value: -f.value, isPercent: f.isPercent};
    }
    if (peek() === '(') {
      consume();
      const val = parseExpression();
      if (peek() === ')') consume();
      const isPercent = peek() === '%';
      if (isPercent) consume();
      return {value: val, isPercent};
    }
    const num = parseNumberWithOptionalPercent();
    const isPercent = peek() === '%';
    if (isPercent) consume();
    return {value: num, isPercent};
  }

  function parseTerm(): {value: number; isPercent: boolean} {
    let left = parseFactor();
    if (left.isPercent) {
      left = {value: left.value / 100, isPercent: left.isPercent};
      // keep raw percent flag only if standalone top-level additive handles it
    }
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const rightRaw = parseFactor();
      const rightVal = rightRaw.isPercent ? rightRaw.value / 100 : rightRaw.value;
      if (op === '*') {
        left = {value: left.value * rightVal, isPercent: false};
      } else {
        if (rightVal === 0) return {value: NaN, isPercent: false};
        left = {value: left.value / rightVal, isPercent: false};
      }
    }
    return left;
  }

  function parseExpression(): number {
    // Handle first operand specially so "50%" = 0.5
    let leftRaw = parseFactor();
    let result = leftRaw.isPercent ? leftRaw.value / 100 : leftRaw.value;

    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const rightRaw = parseFactor();
      const rightVal = rightRaw.isPercent ? rightRaw.value / 100 : rightRaw.value;
      result = op === '*' ? result * rightVal : rightVal === 0 ? NaN : result / rightVal;
    }

    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const rightStart = parseFactor();
      // If followed directly by * or /, resolve term first
      let rightVal: number;
      if (peek() === '*' || peek() === '/') {
        let termVal = rightStart.isPercent ? rightStart.value / 100 : rightStart.value;
        while (peek() === '*' || peek() === '/') {
          const mulOp = consume();
          const f = parseFactor();
          const fv = f.isPercent ? f.value / 100 : f.value;
          termVal = mulOp === '*' ? termVal * fv : fv === 0 ? NaN : termVal / fv;
        }
        rightVal = termVal;
      } else if (rightStart.isPercent) {
        // Retail shortcut: 1000 - 15% => 1000 - (1000 * 0.15)
        rightVal = result * (rightStart.value / 100);
      } else {
        rightVal = rightStart.value;
      }
      result = op === '+' ? result + rightVal : result - rightVal;
    }

    return result;
  }

  // Note: avoid calling unused parseTerm lint warning
  void parseTerm;

  try {
    const val = parseExpression();
    if (pos !== input.length || !Number.isFinite(val)) return null;
    return Math.round(val * 10000) / 10000;
  } catch {
    return null;
  }
}

export function isMathExpression(raw: string): boolean {
  return /[+\-*/%()]/.test(raw.trim());
}

export function formatMoney(amount: number, currency = 'Rs', decimals = 0): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = Math.abs(safe).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals === 0 ? 2 : decimals,
  });
  return safe < 0 ? `-${currency} ${formatted}` : `${currency} ${formatted}`;
}
