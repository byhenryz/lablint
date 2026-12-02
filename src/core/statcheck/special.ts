/**
 * High-precision statistical special functions in pure TypeScript (zero dependencies).
 * Implements cancellation-free ln(Gamma), regularized incomplete beta I_x(a, b),
 * upper regularized incomplete gamma Q(a, x), erfc, and exact p-values for
 * Student t, F, chi-square, normal z, and Pearson r distributions.
 */

const HALF_LN_2PI = 0.91893853320467274178;
const SQRT2 = 1.4142135623730950488;
const EULER_GAMMA = 0.57721566490153286060651209008240243;
const MAX_ITER = 2000;
const CF_EPS = 1.0e-15;
const CF_FPMIN = 1.0e-300;

export type SpecialResult =
  | { ok: true; value: number }
  | { ok: false; kind: "InvalidParameter" | "DidNotConverge" | "PrecisionExhausted"; message: string };

const ok = (value: number): SpecialResult => ({ ok: true, value });
const err = (
  kind: "InvalidParameter" | "DidNotConverge" | "PrecisionExhausted",
  message: string,
): SpecialResult => ({ ok: false, kind, message });

function stirlingCorr(x: number): number {
  const inv = 1.0 / x;
  const inv2 = inv * inv;
  const poly =
    1.0 / 12.0 +
    inv2 *
      (-1.0 / 360.0 +
        inv2 *
          (1.0 / 1260.0 +
            inv2 *
              (-1.0 / 1680.0 +
                inv2 *
                  (1.0 / 1188.0 +
                    inv2 *
                      (-691.0 / 360360.0 +
                        inv2 * (1.0 / 156.0 + inv2 * (-3617.0 / 122400.0)))))));
  return inv * poly;
}

function ln1pMinusU(u: number): number {
  if (Math.abs(u) < 1.0e-4) {
    return (
      -u *
      u *
      (0.5 +
        u * (-1.0 / 3.0 + u * (0.25 + u * (-0.2 + u * (1.0 / 6.0 - u / 7.0)))))
    );
  }
  return Math.log1p(u) - u;
}

const LN_GAMMA_1P_COEFFS = [
  0.3224670334241132182362,
  -0.06735230105319809513325,
  0.020580808427784547879,
  -0.007385551028673985266273,
  0.002890510330741523285753,
  -0.001192753911703260977114,
  0.0005096695247430424223357,
  -0.0002231547584535793797614,
  0.0000994575127818085337146,
  -0.00004492623673813314170021,
  0.00002050721277567069155317,
  -0.000009439488275268395903987,
  0.000004374866789907487804182,
  -0.000002039215753801366236782,
  9.551412130407419832857e-7,
  -4.492469198764566043294e-7,
  2.120718480555466586923e-7,
  -1.004322482396809960872e-7,
  4.76981016936398056576e-8,
  -2.271109460894316491032e-8,
  1.083865921489695409107e-8,
  -5.183475041970046655121e-9,
  2.483674543802478317185e-9,
  -1.192140140586091207443e-9,
  5.73136724167886201333e-10,
];

function lnGamma1pSmall(a: number): number {
  let acc = LN_GAMMA_1P_COEFFS[LN_GAMMA_1P_COEFFS.length - 1]!;
  for (let i = LN_GAMMA_1P_COEFFS.length - 2; i >= 0; i--) {
    acc = acc * a + LN_GAMMA_1P_COEFFS[i]!;
  }
  return -EULER_GAMMA * a - ln1pMinusU(a) + a * a * acc;
}

export function lnGamma(x: number): SpecialResult {
  if (!Number.isFinite(x) || x <= 0.0) {
    return err("InvalidParameter", "ln_gamma requires finite x > 0");
  }
  if (x <= 0.5) {
    return ok(lnGamma1pSmall(x) - Math.log(x));
  }
  if (x >= 10.0) {
    return ok((x - 0.5) * Math.log(x) - x + HALF_LN_2PI + stirlingCorr(x));
  }
  let y = x;
  let prod = 1.0;
  while (y < 10.0) {
    prod *= y;
    y += 1.0;
  }
  const lg = (y - 0.5) * Math.log(y) - y + HALF_LN_2PI + stirlingCorr(y);
  return ok(lg - Math.log(prod));
}

function logBetaPrefactor(a: number, b: number, x: number, y: number): SpecialResult {
  if (a >= 10.0 && b >= 10.0) {
    const s = a + b;
    const diff = x * b - y * a;
    const termA =
      x * s <= 0.5 * a
        ? Math.log(x) + Math.log(s / a) - (x * (s / a) - 1.0)
        : ln1pMinusU(diff / a);
    const termB =
      y * s <= 0.5 * b
        ? Math.log(y) + Math.log(s / b) - (y * (s / b) - 1.0)
        : ln1pMinusU(-diff / b);
    const corr = stirlingCorr(s) - stirlingCorr(a) - stirlingCorr(b);
    const halfTerm = 0.5 * Math.log(a * (b / s)) - HALF_LN_2PI;
    return ok(a * termA + b * termB + halfTerm + corr);
  }
  if (a >= 10.0 && b < 10.0) {
    const s = a + b;
    const lgB = lnGamma(b);
    if (!lgB.ok) return lgB;
    const ratio = b / a;
    const corr = stirlingCorr(s) - stirlingCorr(a);
    const logX = y <= 0.5 ? Math.log1p(-y) : Math.log(x);
    const termBa = a * ln1pMinusU(ratio) - 0.5 * Math.log1p(ratio);
    return ok(a * logX + termBa + b * (Math.log(y) + Math.log(s)) - lgB.value + corr);
  }
  if (b >= 10.0 && a < 10.0) {
    return logBetaPrefactor(b, a, y, x);
  }
  const lgA = lnGamma(a);
  if (!lgA.ok) return lgA;
  const lgB = lnGamma(b);
  if (!lgB.ok) return lgB;
  const lgAB = lnGamma(a + b);
  if (!lgAB.ok) return lgAB;
  const logX = y <= 0.5 ? Math.log1p(-y) : Math.log(x);
  const logY = x <= 0.5 ? Math.log1p(-x) : Math.log(y);
  return ok(a * logX + b * logY + lgAB.value - lgA.value - lgB.value);
}

function betaCf(a: number, b: number, x: number, maxIter: number): SpecialResult {
  const qab = a + b;
  const qap = a + 1.0;
  const qam = a - 1.0;
  let c = 1.0;
  let d = 1.0 - (qab * x) / qap;
  if (Math.abs(d) < CF_FPMIN) d = CF_FPMIN;
  d = 1.0 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2.0 * m;
    const aaEven = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1.0 + aaEven * d;
    if (Math.abs(d) < CF_FPMIN) d = CF_FPMIN;
    c = 1.0 + aaEven / c;
    if (Math.abs(c) < CF_FPMIN) c = CF_FPMIN;
    d = 1.0 / d;
    h *= d * c;

    const aaOdd = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1.0 + aaOdd * d;
    if (Math.abs(d) < CF_FPMIN) d = CF_FPMIN;
    c = 1.0 + aaOdd / c;
    if (Math.abs(c) < CF_FPMIN) c = CF_FPMIN;
    d = 1.0 / d;
    const delta = d * c;
    h *= delta;
    if (!Number.isFinite(h)) {
      return err("DidNotConverge", "beta continued fraction became non-finite");
    }
    if (Math.abs(delta - 1.0) <= CF_EPS) {
      return ok(h);
    }
  }
  return err("DidNotConverge", "beta continued fraction did not converge");
}

const STIRLING_COEFFS = [
  1.0 / 12.0,
  -1.0 / 360.0,
  1.0 / 1260.0,
  -1.0 / 1680.0,
  1.0 / 1188.0,
  -691.0 / 360360.0,
  1.0 / 156.0,
  -3617.0 / 122400.0,
];

function stirlingCorrDiff(a: number, b: number): number {
  const r = 1.0 / a;
  const s = 1.0 / (a + b);
  const d = -b * r * s;
  const s2 = s * s;
  let p = 1.0;
  let rm = 1.0;
  let total = STIRLING_COEFFS[0]! * p;
  for (let k = 1; k < STIRLING_COEFFS.length; k++) {
    const rmNext = rm * r;
    p = s2 * p + (s + r) * rmNext;
    total += STIRLING_COEFFS[k]! * p;
    rm = rmNext * r;
  }
  return d * total;
}

function lnGammaDiff(a: number, b: number): number {
  let shiftSum = 0.0;
  let aa = a;
  while (aa < 10.0) {
    shiftSum += Math.log1p(b / aa);
    aa += 1.0;
  }
  const ratio = b / aa;
  const bigDiff =
    b * Math.log(aa) +
    aa * ln1pMinusU(ratio) +
    (b - 0.5) * Math.log1p(ratio) +
    stirlingCorrDiff(aa, b);
  return bigDiff - shiftSum;
}

function betaIncSmallBUpper(a: number, b: number, y: number, maxIter: number): SpecialResult {
  const u = b * Math.log(y) + lnGammaDiff(a, b) - lnGamma1pSmall(b);
  if (!Number.isFinite(u)) {
    return err("PrecisionExhausted", "beta small-b exponent not finite");
  }
  const head = -Math.expm1(u);
  const scale = Math.exp(u);
  let coeff = 1.0;
  let sum = 0.0;
  for (let k = 1; k <= maxIter; k++) {
    coeff *= ((k - a) * y) / k;
    if (coeff === 0.0) {
      const val = head - b * scale * sum;
      if (!Number.isFinite(val)) {
        return err("PrecisionExhausted", "beta small-b value not finite");
      }
      return ok(Math.min(1.0, Math.max(0.0, val)));
    }
    const term = coeff / (b + k);
    sum += term;
    if (!Number.isFinite(sum)) {
      return err("DidNotConverge", "beta small-b series became non-finite");
    }
    if (Math.abs(term) <= Math.abs(sum) * CF_EPS) {
      const val = head - b * scale * sum;
      if (!Number.isFinite(val)) {
        return err("PrecisionExhausted", "beta small-b value not finite");
      }
      return ok(Math.min(1.0, Math.max(0.0, val)));
    }
  }
  return err("DidNotConverge", "beta small-b series did not converge");
}

export function betaIncXY(
  a: number,
  b: number,
  x: number,
  y: number,
  maxIter = MAX_ITER,
): SpecialResult {
  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    a <= 0.0 ||
    b <= 0.0 ||
    x < 0.0 ||
    x > 1.0 ||
    y < 0.0 ||
    y > 1.0
  ) {
    return err("InvalidParameter", "beta_inc requires finite a,b > 0 and x,y in [0,1]");
  }
  if (maxIter <= 0) return err("DidNotConverge", "iteration budget exhausted");
  if (x === 0.0) return ok(0.0);
  if (y === 0.0) return ok(1.0);

  const threshold = (a + 1.0) / (a + b + 2.0);
  const flip = x > threshold;
  if (flip && b <= 0.1) {
    return betaIncSmallBUpper(a, b, y, maxIter);
  }
  const [pa, pb, px, py] = flip ? [b, a, y, x] : [a, b, x, y];
  const logFront = logBetaPrefactor(pa, pb, px, py);
  if (!logFront.ok) return logFront;
  if (!Number.isFinite(logFront.value)) {
    return err("PrecisionExhausted", "beta log prefactor is not finite");
  }
  const cf = betaCf(pa, pb, px, maxIter);
  if (!cf.ok) return cf;
  if (cf.value <= 0.0) {
    return err("DidNotConverge", "beta continued fraction produced non-positive factor");
  }
  const val = Math.exp(logFront.value + Math.log(cf.value / pa));
  if (!Number.isFinite(val)) {
    return err("PrecisionExhausted", "beta value overflowed");
  }
  const clamped = Math.min(1.0, Math.max(0.0, val));
  return ok(flip ? 1.0 - clamped : clamped);
}

function logGammaPrefactor(a: number, x: number): SpecialResult {
  if (a >= 10.0) {
    const u = (x - a) / a;
    return ok(a * ln1pMinusU(u) + 0.5 * Math.log(a) - HALF_LN_2PI - stirlingCorr(a));
  }
  if (a <= 0.5) {
    return ok(Math.log(a) + a * Math.log(x) - x - lnGamma1pSmall(a));
  }
  const lg = lnGamma(a);
  if (!lg.ok) return lg;
  return ok(a * Math.log(x) - x - lg.value);
}

function gammaQSmallA(a: number, x: number, maxIter: number): SpecialResult {
  const u = a * Math.log(x) - lnGamma1pSmall(a);
  if (!Number.isFinite(u)) {
    return err("PrecisionExhausted", "gamma small-a exponent not finite");
  }
  const head = -Math.expm1(u);
  const scale = Math.exp(u);
  let powFact = 1.0;
  let sum = 0.0;
  for (let n = 1; n <= maxIter; n++) {
    powFact *= -x / n;
    const term = powFact / (a + n);
    sum += term;
    if (!Number.isFinite(sum)) {
      return err("DidNotConverge", "gamma small-a series became non-finite");
    }
    if (Math.abs(term) <= Math.abs(sum) * CF_EPS) {
      const q = head - a * scale * sum;
      if (!Number.isFinite(q)) {
        return err("PrecisionExhausted", "gamma small-a value not finite");
      }
      return ok(Math.min(1.0, Math.max(0.0, q)));
    }
  }
  return err("DidNotConverge", "gamma small-a series did not converge");
}

export function gammaQ(a: number, x: number, maxIter = MAX_ITER): SpecialResult {
  if (!Number.isFinite(a) || !Number.isFinite(x) || a <= 0.0 || x < 0.0) {
    return err("InvalidParameter", "gamma_q requires finite a > 0 and x >= 0");
  }
  if (maxIter <= 0) return err("DidNotConverge", "iteration budget exhausted");
  if (x === 0.0) return ok(1.0);
  if (a <= 0.5 && x < a + 1.0) {
    return gammaQSmallA(a, x, maxIter);
  }
  const logPref = logGammaPrefactor(a, x);
  if (!logPref.ok) return logPref;
  if (!Number.isFinite(logPref.value)) {
    return err("PrecisionExhausted", "gamma log prefactor is not finite");
  }
  if (x < a + 1.0) {
    let ap = a;
    let term = 1.0 / a;
    let sum = term;
    for (let i = 1; i <= maxIter; i++) {
      ap += 1.0;
      term *= x / ap;
      sum += term;
      if (!Number.isFinite(sum)) {
        return err("DidNotConverge", "gamma series became non-finite");
      }
      if (Math.abs(term) <= Math.abs(sum) * CF_EPS) {
        const p = Math.exp(logPref.value + Math.log(sum));
        if (!Number.isFinite(p)) {
          return err("PrecisionExhausted", "gamma series overflowed");
        }
        return ok(Math.min(1.0, Math.max(0.0, 1.0 - p)));
      }
    }
    return err("DidNotConverge", "gamma series did not converge");
  }

  let b = x + 1.0 - a;
  let c = 1.0 / CF_FPMIN;
  let d = 1.0 / b;
  let h = d;
  for (let i = 1; i <= maxIter; i++) {
    const an = -i * (i - a);
    b += 2.0;
    d = an * d + b;
    if (Math.abs(d) < CF_FPMIN) d = CF_FPMIN;
    c = b + an / c;
    if (Math.abs(c) < CF_FPMIN) c = CF_FPMIN;
    d = 1.0 / d;
    const delta = d * c;
    h *= delta;
    if (!Number.isFinite(h)) {
      return err("DidNotConverge", "gamma continued fraction became non-finite");
    }
    if (Math.abs(delta - 1.0) <= CF_EPS) {
      if (h <= 0.0) {
        return err("DidNotConverge", "gamma continued fraction non-positive");
      }
      const q = Math.exp(logPref.value + Math.log(h));
      if (!Number.isFinite(q)) {
        return err("PrecisionExhausted", "gamma CF overflowed");
      }
      return ok(Math.min(1.0, Math.max(0.0, q)));
    }
  }
  return err("DidNotConverge", "gamma continued fraction did not converge");
}

export function erfc(x: number): SpecialResult {
  if (!Number.isFinite(x)) return err("InvalidParameter", "erfc requires finite x");
  if (x === 0.0) return ok(1.0);
  const ax = Math.abs(x);
  const x2 = ax * ax;
  if (!Number.isFinite(x2)) return ok(x > 0.0 ? 0.0 : 2.0);
  const q = gammaQ(0.5, x2);
  if (!q.ok) return q;
  return ok(x > 0.0 ? q.value : 2.0 - q.value);
}

function checkInterior(p: number, upper: number, label: string): SpecialResult {
  if (!Number.isFinite(p) || p <= 0.0 || p >= upper) {
    return err(
      "PrecisionExhausted",
      `${label}: strictly interior probability rounded to boundary`,
    );
  }
  return ok(p);
}

export function tPvalue(t: number, df: number, oneTailed: boolean): SpecialResult {
  if (!Number.isFinite(t) || !Number.isFinite(df) || df <= 0.0) {
    return err("InvalidParameter", "t_pvalue requires finite t and df > 0");
  }
  const at = Math.abs(t);
  if (at === 0.0) return ok(oneTailed ? 0.5 : 1.0);
  const s = at / Math.sqrt(df);
  if (!Number.isFinite(s)) {
    return err("PrecisionExhausted", "t_pvalue: ratio |t|/sqrt(df) overflowed");
  }
  let x: number;
  let y: number;
  if (s <= 1.0) {
    const s2 = s * s;
    x = 1.0 / (1.0 + s2);
    y = s2 / (1.0 + s2);
  } else {
    const inv = 1.0 / s;
    const inv2 = inv * inv;
    x = inv2 / (1.0 + inv2);
    y = 1.0 / (1.0 + inv2);
  }
  if (x <= 0.0 || y <= 0.0 || !Number.isFinite(x) || !Number.isFinite(y)) {
    return err("PrecisionExhausted", "t_pvalue: beta argument underflowed");
  }
  const twoTailed = betaIncXY(0.5 * df, 0.5, x, y);
  if (!twoTailed.ok) return twoTailed;
  const checked = checkInterior(twoTailed.value, 1.0, "t_pvalue");
  if (!checked.ok) return checked;
  return oneTailed
    ? checkInterior(0.5 * checked.value, 0.5, "t_pvalue(one-tailed)")
    : checked;
}

export function fPvalue(f: number, df1: number, df2: number): SpecialResult {
  if (
    !Number.isFinite(f) ||
    !Number.isFinite(df1) ||
    !Number.isFinite(df2) ||
    df1 <= 0.0 ||
    df2 <= 0.0 ||
    f < 0.0
  ) {
    return err(
      "InvalidParameter",
      "f_pvalue requires finite df1 > 0, df2 > 0, and F >= 0",
    );
  }
  if (f === 0.0) return ok(1.0);
  const direct = (df1 / df2) * f;
  let ratio: number;
  if (Number.isFinite(direct) && direct > 0.0) {
    ratio = direct;
  } else {
    const logR = Math.log(df1) + Math.log(f) - Math.log(df2);
    if (logR > 700.0 || logR < -700.0) {
      return err("PrecisionExhausted", "f_pvalue: scaled ratio out of range");
    }
    ratio = Math.exp(logR);
  }
  if (!Number.isFinite(ratio) || ratio <= 0.0) {
    return err("PrecisionExhausted", "f_pvalue: scaled ratio underflowed or overflowed");
  }
  let x: number;
  let y: number;
  if (ratio <= 1.0) {
    x = 1.0 / (1.0 + ratio);
    y = ratio / (1.0 + ratio);
  } else {
    const inv = 1.0 / ratio;
    x = inv / (1.0 + inv);
    y = 1.0 / (1.0 + inv);
  }
  if (x <= 0.0 || y <= 0.0 || !Number.isFinite(x) || !Number.isFinite(y)) {
    return err("PrecisionExhausted", "f_pvalue: beta argument underflowed");
  }
  const p = betaIncXY(0.5 * df2, 0.5 * df1, x, y);
  if (!p.ok) return p;
  return checkInterior(p.value, 1.0, "f_pvalue");
}

export function chi2Pvalue(c: number, df: number): SpecialResult {
  if (!Number.isFinite(c) || !Number.isFinite(df) || df <= 0.0 || c < 0.0) {
    return err("InvalidParameter", "chi2_pvalue requires finite df > 0 and chi2 >= 0");
  }
  if (c === 0.0) return ok(1.0);
  const p = gammaQ(0.5 * df, 0.5 * c);
  if (!p.ok) return p;
  return checkInterior(p.value, 1.0, "chi2_pvalue");
}

export function zPvalue(z: number, oneTailed: boolean): SpecialResult {
  if (!Number.isFinite(z)) return err("InvalidParameter", "z_pvalue requires finite z");
  const az = Math.abs(z);
  if (az === 0.0) return ok(oneTailed ? 0.5 : 1.0);
  const twoTailed = erfc(az / SQRT2);
  if (!twoTailed.ok) return twoTailed;
  const checked = checkInterior(twoTailed.value, 1.0, "z_pvalue");
  if (!checked.ok) return checked;
  return oneTailed
    ? checkInterior(0.5 * checked.value, 0.5, "z_pvalue(one-tailed)")
    : checked;
}

export function rPvalue(r: number, df: number, oneTailed: boolean): SpecialResult {
  if (
    !Number.isFinite(r) ||
    !Number.isFinite(df) ||
    df < 1.0 ||
    Math.floor(df) !== df ||
    r < -1.0 ||
    r > 1.0
  ) {
    return err("InvalidParameter", "r_pvalue requires integer df >= 1 and r in [-1, 1]");
  }
  const ar = Math.abs(r);
  if (ar === 0.0) return ok(oneTailed ? 0.5 : 1.0);
  if (ar === 1.0) return ok(0.0);
  const x = (1.0 - ar) * (1.0 + ar);
  const y = ar * ar;
  if (x <= 0.0 || y <= 0.0 || !Number.isFinite(x) || !Number.isFinite(y)) {
    return err("PrecisionExhausted", "r_pvalue: beta argument underflowed");
  }
  const twoTailed = betaIncXY(0.5 * df, 0.5, x, y);
  if (!twoTailed.ok) return twoTailed;
  const checked = checkInterior(twoTailed.value, 1.0, "r_pvalue");
  if (!checked.ok) return checked;
  return oneTailed
    ? checkInterior(0.5 * checked.value, 0.5, "r_pvalue(one-tailed)")
    : checked;
}
