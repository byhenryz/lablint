import {
  checkEntry,
  computeExitCode,
  summarizeResults,
} from "../core/statcheck/interval.js";
import { parseApaText, parseStatCsv } from "../core/statcheck/parser.js";
import { looksLikeLatex, normalizeLatexForStatCheck } from "../extractors/latex.js";
import { normalizeTabularToCsv } from "./tabular.js";
import type { StatCheckOptions, StatCheckReport } from "./types.js";

function validateAlpha(alpha: number): void {
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) {
    throw new Error("alpha must be finite and strictly between 0 and 1");
  }
}

/**
 * Audits statistical test results (t, F, chi2, z, r) in APA prose or LaTeX text
 * using LabLint's deterministic pure-TypeScript rounding-interval engine.
 */
export function auditStatsText(
  text: string,
  options: StatCheckOptions = {},
): StatCheckReport {
  const alpha = options.alpha ?? 0.05;
  validateAlpha(alpha);
  const oneTailed = options.oneTailed ?? false;
  const strict = options.strict ?? false;
  const shouldNormalize = options.normalizeLatex ?? looksLikeLatex(text);
  const prepared = shouldNormalize ? normalizeLatexForStatCheck(text) : text;

  const entries = parseApaText(prepared);
  const results = entries.map((e) => checkEntry(e, { alpha, oneTailed }));
  const summary = summarizeResults(results);
  const exitCode = computeExitCode(summary, strict);

  return {
    mode: "check",
    alpha,
    one_tailed: oneTailed,
    strict,
    summary,
    results,
    exit_code: exitCode,
    latex_normalized: shouldNormalize,
  };
}

/**
 * Audits a structured CSV table of statistical test entries.
 */
export function auditStatsCsv(
  csv: string,
  options: StatCheckOptions = {},
): StatCheckReport {
  const alpha = options.alpha ?? 0.05;
  validateAlpha(alpha);
  const oneTailed = options.oneTailed ?? false;
  const strict = options.strict ?? false;

  const normalized = normalizeTabularToCsv(csv).csv;
  const entries = parseStatCsv(normalized);
  const results = entries.map((e) => checkEntry(e, { alpha, oneTailed }));
  const summary = summarizeResults(results);
  const exitCode = computeExitCode(summary, strict);

  return {
    mode: "table",
    alpha,
    one_tailed: oneTailed,
    strict,
    summary,
    results,
    exit_code: exitCode,
  };
}
