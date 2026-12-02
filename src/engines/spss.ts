import "../core/spss/codec-preload.js";
import { ensureSpssCodecLoaded, SpssCodecError } from "../core/spss/codec.js";
import {
  formatSavCsvAndCodebook,
  parseSavDictionary,
  scanSavRows,
  SpssParseError,
  type ParsedDictionary,
  type SpssOptions,
} from "../core/spss/index.js";
import type {
  SavCell,
  SavColumnMissingStats,
  SavDictionary,
  SavInspectSummary,
  SavNumericStats,
  SavVariable,
} from "./types.js";

export { ensureSpssCodecLoaded, SpssCodecError, SpssParseError as SavEngineError };
export type SavReadOptions = SpssOptions;

function normalizeValueLabels(v: SavVariable): Record<string, string> {
  if (!v.value_labels) return {};
  if (Array.isArray(v.value_labels)) {
    const out: Record<string, string> = {};
    for (const item of v.value_labels) {
      out[String(item.value)] = item.label;
    }
    return out;
  }
  return { ...v.value_labels };
}

function countValueLabels(v: SavVariable): number {
  if (!v.value_labels) return 0;
  if (Array.isArray(v.value_labels)) return v.value_labels.length;
  return Object.keys(v.value_labels).length;
}

function stripInternal(dict: ParsedDictionary): SavDictionary {
  return {
    product: dict.product,
    file_label: dict.file_label,
    encoding: dict.effectiveEncoding,
    byte_order: dict.byte_order,
    compression: dict.compression,
    declared_rows: dict.declared_rows,
    actual_rows: dict.actual_rows,
    variables: dict.internalVariables.map((v) => ({
      name: v.name,
      short_name: v.short_name,
      label: v.label,
      type: v.type,
      width: v.width,
      measure: v.measure,
      print_format: v.print_format,
      write_format: v.write_format,
      value_labels: v.value_labels,
      missing_values: v.missing_values,
    })),
  };
}

/**
 * Reads ONLY dictionary metadata without scanning rows (fast, zero participant data).
 */
export function inspectSavDictionary(
  input: Uint8Array,
  options: SavReadOptions = {},
): SavDictionary {
  return stripInternal(parseSavDictionary(input, options));
}

interface ColAccumulator {
  present: number;
  userMissing: number;
  systemMissing: number;
  unique: Set<string>;
  uniqueCapped: boolean;
  // Welford online statistics for numeric columns
  n: number;
  mean: number;
  m2: number;
  min: number;
  max: number;
}

const MAX_UNIQUE_TRACK = 5000;

function makeAccumulator(): ColAccumulator {
  return {
    present: 0,
    userMissing: 0,
    systemMissing: 0,
    unique: new Set<string>(),
    uniqueCapped: false,
    n: 0,
    mean: 0,
    m2: 0,
    min: Infinity,
    max: -Infinity,
  };
}

/**
 * Privacy-safe inspection: scans the SAV/ZSAV file locally and returns ONLY dictionary
 * metadata + aggregate [present, user_missing, system_missing] counts + descriptive statistics
 * per variable. NEVER returns individual participant rows.
 */
export function inspectSavPrivacySafe(
  input: Uint8Array,
  options: SavReadOptions = {},
  includeMissingCounts = true,
): SavInspectSummary {
  if (!includeMissingCounts) {
    const dict = inspectSavDictionary(input, options);
    const columns: SavColumnMissingStats[] = dict.variables.map((v) => ({
      name: v.name,
      type: v.type,
      label: v.label ?? "",
      present: 0,
      user_missing: 0,
      system_missing: 0,
      value_label_count: countValueLabels(v),
      value_labels: normalizeValueLabels(v),
    }));
    return {
      dictionary: dict,
      actual_rows: dict.actual_rows ?? null,
      variable_count: dict.variables.length,
      columns,
    };
  }

  let accs: ColAccumulator[] = [];
  const { dictionary, actualRows } = scanSavRows(
    input,
    (row) => {
      if (accs.length === 0) accs = row.map(() => makeAccumulator());
      for (let i = 0; i < row.length; i++) {
        const cell = row[i]!;
        const a = accs[i]!;
        if (cell.missing === "system") {
          a.systemMissing++;
          continue;
        }
        if (cell.missing === "user") {
          a.userMissing++;
          continue;
        }
        a.present++;
        if (cell.kind === "numeric") {
          const num =
            typeof cell.value === "number"
              ? cell.value
              : cell.decimal != null
                ? Number(cell.decimal)
                : Number.NaN;
          if (Number.isFinite(num)) {
            a.n++;
            const delta = num - a.mean;
            a.mean += delta / a.n;
            const delta2 = num - a.mean;
            a.m2 += delta * delta2;
            if (num < a.min) a.min = num;
            if (num > a.max) a.max = num;
            if (!a.uniqueCapped) {
              a.unique.add(cell.decimal ?? String(num));
              if (a.unique.size >= MAX_UNIQUE_TRACK) a.uniqueCapped = true;
            }
          }
        } else {
          const txt = (cell.text ?? (cell.value != null ? String(cell.value) : "")).trim();
          if (!a.uniqueCapped) {
            a.unique.add(txt);
            if (a.unique.size >= MAX_UNIQUE_TRACK) a.uniqueCapped = true;
          }
        }
      }
    },
    options,
  );

  const pubDict = stripInternal(dictionary);
  const columns: SavColumnMissingStats[] = pubDict.variables.map((v, idx) => {
    const a = accs[idx] ?? makeAccumulator();
    let numericStats: SavNumericStats | undefined;
    if (v.type === "numeric") {
      numericStats =
        a.n > 0
          ? {
              n: a.n,
              mean: a.mean,
              sd: a.n > 1 ? Math.sqrt(a.m2 / (a.n - 1)) : 0,
              min: a.min,
              max: a.max,
            }
          : { n: 0, mean: null, sd: null, min: null, max: null };
    }
    return {
      name: v.name,
      type: v.type,
      label: v.label ?? "",
      present: a.present,
      user_missing: a.userMissing,
      system_missing: a.systemMissing,
      value_label_count: countValueLabels(v),
      value_labels: normalizeValueLabels(v),
      unique_count: a.unique.size,
      numeric_stats: numericStats,
    };
  });

  return {
    dictionary: pubDict,
    actual_rows: actualRows,
    variable_count: pubDict.variables.length,
    columns,
  };
}

/**
 * Full local SAV/ZSAV read returning dictionary and parsed cells.
 */
export function readSav(
  input: Uint8Array,
  options: SavReadOptions = {},
): { dictionary: SavDictionary; rows: SavCell[][] } {
  const rows: SavCell[][] = [];
  const { dictionary } = scanSavRows(input, (r) => rows.push(r), options);
  return { dictionary: stripInternal(dictionary), rows };
}

/**
 * Export a SAV/ZSAV file locally to RFC-4180 CSV + Markdown codebook + JSON metadata.
 */
export function exportSavToCsv(
  input: Uint8Array,
  options: SavReadOptions = {},
): {
  dictionary: SavDictionary;
  csv: string;
  codebook: string;
  metadataJson: string;
  actualRows: number;
} {
  const rows: SavCell[][] = [];
  const { dictionary, actualRows } = scanSavRows(input, (r) => rows.push(r), options);
  const { csv, codebook, metadataJson } = formatSavCsvAndCodebook(dictionary, rows);
  return {
    dictionary: stripInternal(dictionary),
    csv,
    codebook,
    metadataJson,
    actualRows,
  };
}
