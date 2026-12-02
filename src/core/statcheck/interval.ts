import type { StatCheckItem, StatCheckSummary, StatVerdict } from "../../engines/types.js";
import {
  absLiteral,
  cmpAbs,
  cmpAbsOne,
  cmpDecimal,
  inSignedUnitInterval,
  inUnitInterval,
  isIntegerDecimal,
  isNegativeDecimal,
  isPositiveDecimal,
  NEG_ONE_DECIMAL,
  ONE_DECIMAL,
  parseDecimal,
  roundingBounds,
  ZERO_DECIMAL,
  type DecimalLiteral,
} from "./decimal.js";
import {
  chi2Pvalue,
  fPvalue,
  rPvalue,
  tPvalue,
  zPvalue,
  type SpecialResult,
} from "./special.js";

export type TestKind = "t" | "F" | "chi2" | "z" | "r";
export type CompareOp = "=" | "<" | "<=" | ">" | ">=" | "ns";
export type TailSpec =
  | { kind: "default" }
  | { kind: "explicit"; oneTailed: boolean }
  | { kind: "local_one_tailed" };

export interface StatEntry {
  line: number;
  snippet: string;
  testKind: TestKind | null;
  df1Raw: string | null;
  df2Raw: string | null;
  statRaw: string | null;
  op: CompareOp | null;
  pRaw: string | null;
  tail: TailSpec;
  parseError: string | null;
}

export interface CheckConfig {
  alpha: number;
  oneTailed: boolean;
}

interface Interval {
  lo: number;
  loClosed: boolean;
  hi: number;
  hiClosed: boolean;
}

const closedInterval = (lo: number, hi: number): Interval => ({
  lo,
  loClosed: true,
  hi,
  hiClosed: true,
});

const isEmpty = (iv: Interval): boolean =>
  iv.lo > iv.hi || (iv.lo === iv.hi && !(iv.loClosed && iv.hiClosed));

function contains(iv: Interval, x: number): boolean {
  if (isEmpty(iv) || !Number.isFinite(x)) return false;
  const above = x > iv.lo || (x === iv.lo && iv.loClosed);
  const below = x < iv.hi || (x === iv.hi && iv.hiClosed);
  return above && below;
}

function intersects(a: Interval, b: Interval): boolean {
  if (isEmpty(a) || isEmpty(b)) return false;
  const loOk = a.lo < b.hi || (a.lo === b.hi && a.loClosed && b.hiClosed);
  const hiOk = b.lo < a.hi || (b.lo === a.hi && b.loClosed && a.hiClosed);
  return loOk && hiOk;
}

const isStrictlySig = (iv: Interval, alpha: number): boolean =>
  !isEmpty(iv) && (iv.hi < alpha || (iv.hi === alpha && !iv.hiClosed));

const isNonSig = (iv: Interval, alpha: number): boolean =>
  !isEmpty(iv) && iv.lo >= alpha;

export function classifyIntervals(
  pPoint: number,
  pLo: number,
  pHi: number,
  reported: Interval,
  alpha: number,
): StatVerdict {
  if (
    !Number.isFinite(pPoint) ||
    !Number.isFinite(pLo) ||
    !Number.isFinite(pHi) ||
    !Number.isFinite(alpha) ||
    alpha <= 0.0 ||
    alpha >= 1.0 ||
    pLo < 0.0 ||
    pHi > 1.0 ||
    pLo > pPoint ||
    pPoint > pHi
  ) {
    return "Incomplete";
  }
  const feasible = closedInterval(pLo, pHi);
  if (contains(reported, pPoint)) return "Consistent";
  if (intersects(feasible, reported)) return "ConsistentByRounding";
  if (
    (isStrictlySig(feasible, alpha) && isNonSig(reported, alpha)) ||
    (isNonSig(feasible, alpha) && isStrictlySig(reported, alpha))
  ) {
    return "DecisionError";
  }
  return "Inconsistent";
}

function effectiveOneTailed(
  kind: TestKind | null,
  tail: TailSpec,
  globalOneTailed: boolean,
): boolean {
  if (kind === "F" || kind === "chi2") return false;
  if (tail.kind === "explicit") return tail.oneTailed;
  if (tail.kind === "local_one_tailed") return true;
  return globalOneTailed;
}

function incomplete(
  entry: StatEntry,
  oneTailed: boolean,
  df1: number | null,
  df2: number | null,
  stat: number | null,
  reportedP: number | null,
  reason: string,
): StatCheckItem {
  return {
    line: entry.line,
    snippet: entry.snippet,
    test: entry.testKind,
    df1,
    df2,
    stat,
    op: entry.op,
    reported_p: reportedP,
    one_tailed: oneTailed,
    p_point: null,
    p_lo: null,
    p_hi: null,
    verdict: "Incomplete",
    reason,
  };
}

function buildReportedSet(
  op: CompareOp,
  pRaw: string | null,
  alpha: number,
): { ok: true; reportedP: number | null; interval: Interval } | { ok: false; message: string } {
  if (op === "ns") {
    if (pRaw !== null) {
      return { ok: false, message: "ns must not include a numeric p-value" };
    }
    return { ok: true, reportedP: null, interval: closedInterval(alpha, 1.0) };
  }
  if (pRaw === null) {
    return { ok: false, message: "missing reported p-value" };
  }
  const parsed = parseDecimal(pRaw);
  if (!parsed.ok) {
    return { ok: false, message: `invalid reported p-value: ${parsed.message}` };
  }
  const dec = parsed.value;
  if (!inUnitInterval(dec)) {
    return { ok: false, message: "reported p-value must lie in [0, 1]" };
  }
  const q = dec.value;
  if (op === "=") {
    const bounds = roundingBounds(dec);
    if (!bounds.ok) {
      return { ok: false, message: `reported p rounding bounds unavailable: ${bounds.message}` };
    }
    const [loD, hiD] = bounds.value;
    const loClamped = cmpDecimal(loD, ZERO_DECIMAL) < 0 ? ZERO_DECIMAL : loD;
    const hiClamped = cmpDecimal(hiD, ONE_DECIMAL) > 0 ? ONE_DECIMAL : hiD;
    if (cmpDecimal(loClamped, hiClamped) !== 0 && loClamped.value === hiClamped.value) {
      return {
        ok: false,
        message: "precision exhausted: reported p rounding endpoints collapsed in Double",
      };
    }
    return {
      ok: true,
      reportedP: q,
      interval: closedInterval(loClamped.value, hiClamped.value),
    };
  }
  if (op === "<") {
    return { ok: true, reportedP: q, interval: { lo: 0.0, loClosed: true, hi: q, hiClosed: false } };
  }
  if (op === "<=") {
    return { ok: true, reportedP: q, interval: closedInterval(0.0, q) };
  }
  if (op === ">") {
    return { ok: true, reportedP: q, interval: { lo: q, loClosed: false, hi: 1.0, hiClosed: true } };
  }
  return { ok: true, reportedP: q, interval: closedInterval(q, 1.0) };
}

function evalStat(
  kind: TestKind,
  stat: number,
  df1: number | null,
  df2: number | null,
  oneTailed: boolean,
): SpecialResult {
  switch (kind) {
    case "t":
      return tPvalue(stat, df1!, oneTailed);
    case "F":
      return fPvalue(stat, df1!, df2!);
    case "chi2":
      return chi2Pvalue(stat, df1!);
    case "z":
      return zPvalue(stat, oneTailed);
    case "r":
      return rPvalue(stat, df1!, oneTailed);
  }
}

export function checkEntry(entry: StatEntry, config: CheckConfig): StatCheckItem {
  const oneTailed = effectiveOneTailed(entry.testKind, entry.tail, config.oneTailed);
  if (!Number.isFinite(config.alpha) || config.alpha <= 0.0 || config.alpha >= 1.0) {
    return incomplete(entry, oneTailed, null, null, null, null, "alpha must be finite and strictly in (0, 1)");
  }
  if (entry.parseError !== null) {
    return incomplete(entry, oneTailed, null, null, null, null, entry.parseError);
  }
  const kind = entry.testKind;
  if (kind === null) {
    return incomplete(entry, oneTailed, null, null, null, null, "missing or unknown test type");
  }

  let df1Opt: number | null = null;
  let df2Opt: number | null = null;
  if (kind === "z") {
    if (entry.df1Raw !== null || entry.df2Raw !== null) {
      return incomplete(entry, oneTailed, null, null, null, null, "z-test must not specify degrees of freedom");
    }
  } else if (kind === "t" || kind === "chi2" || kind === "r") {
    if (entry.df2Raw !== null) {
      return incomplete(entry, oneTailed, null, null, null, null, "df2 must be empty for single-df test");
    }
    if (entry.df1Raw === null) {
      return incomplete(entry, oneTailed, null, null, null, null, "missing df1");
    }
    const d1 = parseDecimal(entry.df1Raw);
    if (!d1.ok) {
      return incomplete(entry, oneTailed, null, null, null, null, `invalid df1: ${d1.message}`);
    }
    if (!isPositiveDecimal(d1.value)) {
      return incomplete(entry, oneTailed, d1.value.value, null, null, null, "df1 must be > 0");
    }
    if (kind === "r" && (!isIntegerDecimal(d1.value) || d1.value.value < 1.0)) {
      return incomplete(entry, oneTailed, d1.value.value, null, null, null, "r-test requires positive integer df1");
    }
    df1Opt = d1.value.value;
  } else {
    if (entry.df1Raw === null) {
      return incomplete(entry, oneTailed, null, null, null, null, "missing df1 for F-test");
    }
    if (entry.df2Raw === null) {
      return incomplete(entry, oneTailed, null, null, null, null, "missing df2 for F-test");
    }
    const d1 = parseDecimal(entry.df1Raw);
    if (!d1.ok) {
      return incomplete(entry, oneTailed, null, null, null, null, `invalid df1: ${d1.message}`);
    }
    const d2 = parseDecimal(entry.df2Raw);
    if (!d2.ok) {
      return incomplete(entry, oneTailed, d1.value.value, null, null, null, `invalid df2: ${d2.message}`);
    }
    if (!isPositiveDecimal(d1.value) || !isPositiveDecimal(d2.value)) {
      return incomplete(entry, oneTailed, d1.value.value, d2.value.value, null, null, "F-test requires df1 > 0 and df2 > 0");
    }
    df1Opt = d1.value.value;
    df2Opt = d2.value.value;
  }

  if (entry.statRaw === null) {
    return incomplete(entry, oneTailed, df1Opt, df2Opt, null, null, "missing test statistic");
  }
  const statParsed = parseDecimal(entry.statRaw);
  if (!statParsed.ok) {
    return incomplete(entry, oneTailed, df1Opt, df2Opt, null, null, `invalid test statistic: ${statParsed.message}`);
  }
  const statDec = statParsed.value;
  if ((kind === "F" || kind === "chi2") && isNegativeDecimal(statDec)) {
    return incomplete(entry, oneTailed, df1Opt, df2Opt, statDec.value, null, "F/chi2 statistic must be >= 0");
  }
  if (kind === "r" && !inSignedUnitInterval(statDec)) {
    return incomplete(entry, oneTailed, df1Opt, df2Opt, statDec.value, null, "r statistic must lie in [-1, 1]");
  }

  if (entry.op === null) {
    return incomplete(entry, oneTailed, df1Opt, df2Opt, statDec.value, null, "missing p-value comparison operator");
  }
  const rep = buildReportedSet(entry.op, entry.pRaw, config.alpha);
  if (!rep.ok) {
    return incomplete(entry, oneTailed, df1Opt, df2Opt, statDec.value, null, rep.message);
  }
  const { reportedP, interval: reportedSet } = rep;

  const statBounds = roundingBounds(statDec);
  if (!statBounds.ok) {
    return incomplete(
      entry,
      oneTailed,
      df1Opt,
      df2Opt,
      statDec.value,
      reportedP,
      `statistic rounding bounds unavailable: ${statBounds.message}`,
    );
  }
  const [sLoRaw, sHiRaw] = statBounds.value;

  let domLo: DecimalLiteral = sLoRaw;
  let domHi: DecimalLiteral = sHiRaw;
  if (kind === "F" || kind === "chi2") {
    domLo = cmpDecimal(sLoRaw, ZERO_DECIMAL) < 0 ? ZERO_DECIMAL : sLoRaw;
  } else if (kind === "r") {
    domLo = cmpDecimal(sLoRaw, NEG_ONE_DECIMAL) < 0 ? NEG_ONE_DECIMAL : sLoRaw;
    domHi = cmpDecimal(sHiRaw, ONE_DECIMAL) > 0 ? ONE_DECIMAL : sHiRaw;
  }

  let magMinDec: DecimalLiteral;
  let magMaxDec: DecimalLiteral;
  if (kind === "F" || kind === "chi2") {
    magMinDec = domLo;
    magMaxDec = domHi;
  } else {
    const loAbs = absLiteral(domLo);
    const hiAbs = absLiteral(domHi);
    magMaxDec = cmpAbs(loAbs, hiAbs) >= 0 ? loAbs : hiAbs;
    if (cmpDecimal(domLo, ZERO_DECIMAL) <= 0 && cmpDecimal(domHi, ZERO_DECIMAL) >= 0) {
      magMinDec = ZERO_DECIMAL;
    } else {
      magMinDec = cmpAbs(loAbs, hiAbs) <= 0 ? loAbs : hiAbs;
    }
  }

  if (cmpDecimal(magMinDec, magMaxDec) !== 0 && magMinDec.value === magMaxDec.value) {
    return incomplete(
      entry,
      oneTailed,
      df1Opt,
      df2Opt,
      statDec.value,
      reportedP,
      "precision exhausted: statistic rounding endpoints collapsed in Double",
    );
  }
  if (kind === "r") {
    if (cmpAbsOne(statDec) < 0 && Math.abs(statDec.value) === 1.0) {
      return incomplete(entry, oneTailed, df1Opt, df2Opt, statDec.value, reportedP, "precision exhausted: interior |r| < 1 rounded to 1.0 in Double");
    }
    if (cmpAbsOne(magMinDec) < 0 && magMinDec.value === 1.0) {
      return incomplete(entry, oneTailed, df1Opt, df2Opt, statDec.value, reportedP, "precision exhausted: interior r rounding lower bound rounded to 1.0");
    }
    if (cmpAbsOne(magMaxDec) < 0 && magMaxDec.value === 1.0) {
      return incomplete(entry, oneTailed, df1Opt, df2Opt, statDec.value, reportedP, "precision exhausted: interior r rounding upper bound rounded to 1.0");
    }
  }

  const pPointRes = evalStat(kind, statDec.value, df1Opt, df2Opt, oneTailed);
  if (!pPointRes.ok) {
    return incomplete(entry, oneTailed, df1Opt, df2Opt, statDec.value, reportedP, pPointRes.message);
  }
  const pLoRes = evalStat(kind, magMaxDec.value, df1Opt, df2Opt, oneTailed);
  if (!pLoRes.ok) {
    return incomplete(entry, oneTailed, df1Opt, df2Opt, statDec.value, reportedP, pLoRes.message);
  }
  const pHiRes = evalStat(kind, magMinDec.value, df1Opt, df2Opt, oneTailed);
  if (!pHiRes.ok) {
    return incomplete(entry, oneTailed, df1Opt, df2Opt, statDec.value, reportedP, pHiRes.message);
  }

  const pPoint = pPointRes.value;
  const pLo = pLoRes.value;
  const pHi = pHiRes.value;
  if (
    !Number.isFinite(pPoint) ||
    !Number.isFinite(pLo) ||
    !Number.isFinite(pHi) ||
    pLo < 0.0 ||
    pHi > 1.0 ||
    pLo > pPoint ||
    pPoint > pHi
  ) {
    return incomplete(entry, oneTailed, df1Opt, df2Opt, statDec.value, reportedP, "computed p-value interval is not finite or ordered");
  }

  const verdict = classifyIntervals(pPoint, pLo, pHi, reportedSet, config.alpha);
  return {
    line: entry.line,
    snippet: entry.snippet,
    test: kind,
    df1: df1Opt,
    df2: df2Opt,
    stat: statDec.value,
    op: entry.op,
    reported_p: reportedP,
    one_tailed: oneTailed,
    p_point: pPoint,
    p_lo: pLo,
    p_hi: pHi,
    verdict,
    reason: null,
  };
}

export function summarizeResults(results: StatCheckItem[]): StatCheckSummary {
  const s: StatCheckSummary = {
    total: results.length,
    consistent: 0,
    consistent_by_rounding: 0,
    inconsistent: 0,
    decision_error: 0,
    incomplete: 0,
  };
  for (const r of results) {
    if (r.verdict === "Consistent") s.consistent++;
    else if (r.verdict === "ConsistentByRounding") s.consistent_by_rounding++;
    else if (r.verdict === "Inconsistent") s.inconsistent++;
    else if (r.verdict === "DecisionError") s.decision_error++;
    else s.incomplete++;
  }
  return s;
}

export function computeExitCode(summary: StatCheckSummary, strict: boolean): number {
  return summary.inconsistent > 0 ||
    summary.decision_error > 0 ||
    (strict && summary.incomplete > 0)
    ? 1
    : 0;
}
