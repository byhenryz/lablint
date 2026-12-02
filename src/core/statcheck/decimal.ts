/**
 * Exact decimal literal arithmetic for rounding-interval bounds [x - h, x + h]
 * where h = 0.5 * 10^(-decimals), avoiding IEEE-754 decimal drift.
 */

export interface DecimalLiteral {
  negative: boolean;
  intDigits: string;
  fracDigits: string;
  decimals: number;
  value: number;
}

export type DecimalResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string };

function allZeros(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== "0") return false;
  }
  return true;
}

function stripLeadingZeros(s: string): string {
  let idx = 0;
  while (idx < s.length && s[idx] === "0") idx++;
  return idx === s.length ? "0" : s.slice(idx);
}

function formatParts(negative: boolean, intDigits: string, fracDigits: string): string {
  return `${negative ? "-" : ""}${intDigits}${fracDigits ? "." + fracDigits : ""}`;
}

export function parseDecimal(raw: string): DecimalResult<DecimalLiteral> {
  if (!raw) return { ok: false, message: "empty number" };
  let idx = 0;
  let negative = false;
  const c0 = raw[0]!;
  if (c0 === "+") {
    idx = 1;
  } else if (c0 === "-" || c0 === "\u2212" || c0 === "\u2013") {
    negative = true;
    idx = 1;
  }
  if (idx >= raw.length) {
    return { ok: false, message: `missing digits in '${raw}'` };
  }

  let intRaw = "";
  let fracDigits = "";
  let seenDot = false;
  for (; idx < raw.length; idx++) {
    const ch = raw[idx]!;
    if (ch >= "0" && ch <= "9") {
      if (seenDot) fracDigits += ch;
      else intRaw += ch;
    } else if (ch === "." && !seenDot) {
      seenDot = true;
    } else {
      return { ok: false, message: `invalid decimal literal '${raw}'` };
    }
  }
  if (intRaw.length === 0 && fracDigits.length === 0) {
    return { ok: false, message: `missing digits in '${raw}'` };
  }
  if (seenDot && fracDigits.length === 0) {
    return { ok: false, message: `trailing decimal point in '${raw}'` };
  }

  const intDigits = stripLeadingZeros(intRaw.length === 0 ? "0" : intRaw);
  const zero = intDigits === "0" && allZeros(fracDigits);
  const normNeg = zero ? false : negative;
  const canonical = formatParts(normNeg, intDigits, fracDigits);
  const value = Number(canonical);
  if (!Number.isFinite(value)) {
    return { ok: false, message: `decimal '${raw}' overflows IEEE-754 Double` };
  }
  if (!zero && value === 0.0) {
    return { ok: false, message: `non-zero decimal '${raw}' underflows to 0.0` };
  }
  return {
    ok: true,
    value: {
      negative: normNeg,
      intDigits,
      fracDigits,
      decimals: fracDigits.length,
      value,
    },
  };
}

export const isZeroDecimal = (d: DecimalLiteral): boolean =>
  d.intDigits === "0" && allZeros(d.fracDigits);

export const isPositiveDecimal = (d: DecimalLiteral): boolean =>
  !d.negative && !isZeroDecimal(d);

export const isNegativeDecimal = (d: DecimalLiteral): boolean =>
  d.negative && !isZeroDecimal(d);

export const isIntegerDecimal = (d: DecimalLiteral): boolean => allZeros(d.fracDigits);

export function cmpAbsOne(d: DecimalLiteral): number {
  if (d.intDigits.length > 1) return 1;
  const ch = d.intDigits[0]!;
  if (ch === "0") return -1;
  if (ch === "1") return allZeros(d.fracDigits) ? 0 : 1;
  return 1;
}

export const inUnitInterval = (d: DecimalLiteral): boolean =>
  !isNegativeDecimal(d) && cmpAbsOne(d) <= 0;

export const inSignedUnitInterval = (d: DecimalLiteral): boolean => cmpAbsOne(d) <= 0;

export function cmpAbs(a: DecimalLiteral, b: DecimalLiteral): number {
  if (a.intDigits.length !== b.intDigits.length) {
    return a.intDigits.length < b.intDigits.length ? -1 : 1;
  }
  if (a.intDigits !== b.intDigits) {
    return a.intDigits < b.intDigits ? -1 : 1;
  }
  const maxF = Math.max(a.fracDigits.length, b.fracDigits.length);
  for (let i = 0; i < maxF; i++) {
    const ca = i < a.fracDigits.length ? a.fracDigits[i]! : "0";
    const cb = i < b.fracDigits.length ? b.fracDigits[i]! : "0";
    if (ca !== cb) return ca < cb ? -1 : 1;
  }
  return 0;
}

export function cmpDecimal(a: DecimalLiteral, b: DecimalLiteral): number {
  if (isZeroDecimal(a) && isZeroDecimal(b)) return 0;
  if (a.negative !== b.negative) return a.negative ? -1 : 1;
  const mag = cmpAbs(a, b);
  return a.negative ? -mag : mag;
}

export const ZERO_DECIMAL: DecimalLiteral = {
  negative: false,
  intDigits: "0",
  fracDigits: "",
  decimals: 0,
  value: 0.0,
};

export const ONE_DECIMAL: DecimalLiteral = {
  negative: false,
  intDigits: "1",
  fracDigits: "",
  decimals: 0,
  value: 1.0,
};

export const NEG_ONE_DECIMAL: DecimalLiteral = {
  negative: true,
  intDigits: "1",
  fracDigits: "",
  decimals: 0,
  value: -1.0,
};

export function absLiteral(d: DecimalLiteral): DecimalLiteral {
  return { ...d, negative: false, value: Math.abs(d.value) };
}

function addSmallDigit(digits: number[], add: number): number[] {
  const out = digits.slice();
  let carry = add;
  for (let i = out.length - 1; i >= 0 && carry > 0; i--) {
    const sum = out[i]! + carry;
    out[i] = sum % 10;
    carry = Math.floor(sum / 10);
  }
  if (carry > 0) out.unshift(carry);
  return out;
}

function subSmallDigit(digits: number[], sub: number): number[] {
  const out = digits.slice();
  let borrow = sub;
  for (let i = out.length - 1; i >= 0 && borrow > 0; i--) {
    if (out[i]! >= borrow) {
      out[i] = out[i]! - borrow;
      borrow = 0;
    } else {
      out[i] = out[i]! + 10 - borrow;
      borrow = 1;
    }
  }
  return out;
}

function isLessThanSmall(digits: number[], small: number): boolean {
  for (let i = 0; i < digits.length - 1; i++) {
    if (digits[i] !== 0) return false;
  }
  return (digits[digits.length - 1] ?? 0) < small;
}

function digitsToDecimal(
  negative: boolean,
  digits: number[],
  scale: number,
): DecimalResult<DecimalLiteral> {
  const padded =
    digits.length <= scale
      ? [...new Array<number>(scale + 1 - digits.length).fill(0), ...digits]
      : digits;
  const split = padded.length - scale;
  let intRaw = "";
  for (let i = 0; i < split; i++) intRaw += String(padded[i]!);
  let fracDigits = "";
  for (let i = split; i < padded.length; i++) fracDigits += String(padded[i]!);
  const intDigits = stripLeadingZeros(intRaw);
  const zero = intDigits === "0" && allZeros(fracDigits);
  const normNeg = zero ? false : negative;
  const canonical = formatParts(normNeg, intDigits, fracDigits);
  const value = Number(canonical);
  if (!Number.isFinite(value)) {
    return { ok: false, message: "shifted endpoint overflows IEEE-754 Double" };
  }
  if (!zero && value === 0.0) {
    return { ok: false, message: "non-zero shifted endpoint underflows to 0.0" };
  }
  return {
    ok: true,
    value: {
      negative: normNeg,
      intDigits,
      fracDigits,
      decimals: scale,
      value,
    },
  };
}

export function roundingBounds(
  d: DecimalLiteral,
): DecimalResult<[DecimalLiteral, DecimalLiteral]> {
  const scale = d.decimals + 1;
  const mag: number[] = [];
  for (let i = 0; i < d.intDigits.length; i++) mag.push(d.intDigits.charCodeAt(i) - 48);
  for (let i = 0; i < d.fracDigits.length; i++) mag.push(d.fracDigits.charCodeAt(i) - 48);
  mag.push(0);

  const plusMag = addSmallDigit(mag, 5);
  let minusNeg = false;
  let minusMag: number[];
  if (isLessThanSmall(mag, 5)) {
    minusNeg = true;
    minusMag = [5 - mag[mag.length - 1]!];
  } else {
    minusMag = subSmallDigit(mag, 5);
  }

  const loRes = d.negative
    ? digitsToDecimal(true, plusMag, scale)
    : digitsToDecimal(minusNeg, minusMag, scale);
  const hiRes = d.negative
    ? digitsToDecimal(!minusNeg, minusMag, scale)
    : digitsToDecimal(false, plusMag, scale);

  if (!loRes.ok) return loRes;
  if (!hiRes.ok) return hiRes;
  return { ok: true, value: [loRes.value, hiRes.value] };
}
