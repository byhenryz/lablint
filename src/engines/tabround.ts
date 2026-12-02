import {
  formatCsv,
  formatRaw,
  formatTicks,
  parseInputCsv,
  parseOutputCsv,
  parseTicks,
  solveControlledRounding,
  SUB_SCALE,
  TabRoundCoreError,
  verifyValues,
  type RoundOptionsInternal,
} from "../core/tabround/index.js";
import { normalizeTabularToCsv } from "./tabular.js";
import type {
  TabRoundCellDiff,
  TabRoundNaiveComparison,
  TabRoundOptions,
  TabRoundResult,
} from "./types.js";

export { TabRoundCoreError as TabRoundEngineError };

const HALF_SUB_SCALE = SUB_SCALE / 2n;

function naiveRoundTick(raw: bigint): bigint {
  return raw >= 0n
    ? (raw + HALF_SUB_SCALE) / SUB_SCALE
    : -((-raw + HALF_SUB_SCALE) / SUB_SCALE);
}

function computeNaiveComparison(
  rawValues: bigint[][],
  solvedRowTotals: bigint[],
  solvedColTotals: bigint[],
  solvedGrandTotal: bigint,
  decimals: number,
): TabRoundNaiveComparison {
  const rows = rawValues.length;
  const cols = rawValues[0]?.length ?? 0;
  const rowSums = new Array<bigint>(rows).fill(0n);
  const colSums = new Array<bigint>(cols).fill(0n);
  let grandSum = 0n;

  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const tick = naiveRoundTick(rawValues[i]![j]!);
      rowSums[i] = rowSums[i]! + tick;
      colSums[j] = colSums[j]! + tick;
      grandSum += tick;
    }
  }

  let rowMismatches = 0;
  for (let i = 0; i < rows; i++) {
    if (rowSums[i] !== solvedRowTotals[i]) rowMismatches++;
  }
  let colMismatches = 0;
  for (let j = 0; j < cols; j++) {
    if (colSums[j] !== solvedColTotals[j]) colMismatches++;
  }

  return {
    naive_row_totals: rowSums.map((v) => formatTicks(v, decimals)),
    naive_col_totals: colSums.map((v) => formatTicks(v, decimals)),
    naive_grand_total: formatTicks(grandSum, decimals),
    row_mismatches: rowMismatches,
    col_mismatches: colMismatches,
    grand_total_mismatch: grandSum !== solvedGrandTotal,
  };
}

function parseSimpleGrid(csv: string): {
  labeled: boolean;
  rowLabels: string[];
  colLabels: string[];
  cells: string[][];
} {
  const lines = csv
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/)
    .map((l) => l.split(","));
  if (lines.length === 0) {
    return { labeled: false, rowLabels: [], colLabels: [], cells: [] };
  }
  const first = lines[0]!;
  if (first[0] === "") {
    const colLabels = first.slice(1);
    const rowLabels: string[] = [];
    const cells: string[][] = [];
    for (let i = 1; i < lines.length; i++) {
      rowLabels.push(lines[i]![0] ?? "");
      cells.push(lines[i]!.slice(1));
    }
    return { labeled: true, rowLabels, colLabels, cells };
  }
  return {
    labeled: false,
    rowLabels: lines.map((_, i) => `Row ${i + 1}`),
    colLabels: first.map((_, j) => `Col ${j + 1}`),
    cells: lines,
  };
}

function escapeLatex(text: string): string {
  return text.replace(/([%&#_{}$])/g, "\\$1");
}

export function formatMarkdownTable(
  csv: string,
  rowTotals: string[],
  colTotals: string[],
  grandTotal: string,
): string {
  const g = parseSimpleGrid(csv);
  const headers = ["", ...g.colLabels, "Total"];
  const sep = ["---", ...g.colLabels.map(() => "---:"), "---:"];
  const lines = [`| ${headers.join(" | ")} |`, `| ${sep.join(" | ")} |`];
  for (let i = 0; i < g.cells.length; i++) {
    const label = g.rowLabels[i] ?? `Row ${i + 1}`;
    const rt = rowTotals[i] ?? "";
    lines.push(`| ${label} | ${g.cells[i]!.join(" | ")} | **${rt}** |`);
  }
  lines.push(
    `| **Total** | ${colTotals.map((c) => `**${c}**`).join(" | ")} | **${grandTotal}** |`,
  );
  return lines.join("\n");
}

export function formatLatexTable(
  csv: string,
  rowTotals: string[],
  colTotals: string[],
  grandTotal: string,
): string {
  const g = parseSimpleGrid(csv);
  const colSpec = "l" + "r".repeat(g.colLabels.length + 1);
  const lines = [
    `\\begin{tabular}{${colSpec}}`,
    "\\toprule",
    ` & ${g.colLabels.map(escapeLatex).join(" & ")} & Total \\\\`,
    "\\midrule",
  ];
  for (let i = 0; i < g.cells.length; i++) {
    const label = escapeLatex(g.rowLabels[i] ?? `Row ${i + 1}`);
    const rt = rowTotals[i] ?? "";
    lines.push(`${label} & ${g.cells[i]!.join(" & ")} & ${rt} \\\\`);
  }
  lines.push("\\midrule");
  lines.push(`Total & ${colTotals.join(" & ")} & ${grandTotal} \\\\`);
  lines.push("\\bottomrule");
  lines.push("\\end{tabular}");
  return lines.join("\n");
}

function computeDiffs(rawCsv: string, roundedCsv: string): TabRoundCellDiff[] {
  const rawG = parseSimpleGrid(rawCsv);
  const outG = parseSimpleGrid(roundedCsv);
  const diffs: TabRoundCellDiff[] = [];
  for (let i = 0; i < rawG.cells.length; i++) {
    for (let j = 0; j < (rawG.cells[i]?.length ?? 0); j++) {
      const rStr = rawG.cells[i]![j]!;
      const oStr = outG.cells[i]?.[j] ?? rStr;
      const delta = Number(oStr) - Number(rStr);
      const direction: TabRoundCellDiff["direction"] =
        Math.abs(delta) < 1e-12 ? "same" : delta > 0 ? "up" : "down";
      diffs.push({ row: i, col: j, raw: rStr, rounded: oStr, delta, direction });
    }
  }
  return diffs;
}

function toInternalOptions(options: TabRoundOptions): RoundOptionsInternal {
  const decimals = options.decimals ?? 0;
  return {
    decimals,
    preserveZero: options.preserveZero ?? false,
    rowTotals: options.rowTotals ? options.rowTotals.map((t) => parseTicks(t, decimals)) : null,
    colTotals: options.colTotals ? options.colTotals.map((t) => parseTicks(t, decimals)) : null,
    locks: (options.locks ?? []).map((l) => ({
      row: l.row,
      col: l.col,
      value: parseTicks(l.value, decimals),
    })),
  };
}

/**
 * Solves exact L1-optimal 2D controlled rounding via pure-TypeScript network-flow solver,
 * verifies the output, computes naive-rounding mismatch baseline, and formats Markdown + LaTeX.
 * Automatically accepts CSV, Excel/Word/SPSS TSV, or Markdown pipe tables.
 */
export function roundTableCsv(
  input: string,
  options: TabRoundOptions = {},
): TabRoundResult {
  const normalized = normalizeTabularToCsv(input, { stripPercent: true });
  const internalOpts = toInternalOptions(options);
  const table = parseInputCsv(normalized.csv, internalOpts.decimals);
  const solved = solveControlledRounding(table.values, internalOpts);
  const outCsv = formatCsv(table.labels, solved.values, internalOpts.decimals);
  const rowTotals = solved.rowTotals.map((v) => formatTicks(v, internalOpts.decimals));
  const colTotals = solved.colTotals.map((v) => formatTicks(v, internalOpts.decimals));
  const grandTotal = formatTicks(solved.total, internalOpts.decimals);
  const naiveComparison = computeNaiveComparison(
    table.values,
    solved.rowTotals,
    solved.colTotals,
    solved.total,
    internalOpts.decimals,
  );

  return {
    verified: true,
    csv: outCsv,
    rows: solved.values.length,
    cols: solved.values[0]!.length,
    decimals: internalOpts.decimals,
    total: grandTotal,
    l1_error: formatRaw(solved.error, internalOpts.decimals),
    raw_error: solved.error.toString(),
    row_totals: rowTotals,
    col_totals: colTotals,
    markdown: formatMarkdownTable(outCsv, rowTotals, colTotals, grandTotal),
    latex: formatLatexTable(outCsv, rowTotals, colTotals, grandTotal),
    diffs: computeDiffs(normalized.csv, outCsv),
    input_format: normalized.format,
    stripped_percent: normalized.strippedPercent,
    naive_comparison: naiveComparison,
  };
}

export function verifyTableCsv(
  rawCsv: string,
  outCsv: string,
  options: TabRoundOptions = {},
): {
  verified: boolean;
  rows: number;
  cols: number;
  total: string;
  l1_error: string;
  raw_error: string;
} {
  const normalizedRaw = normalizeTabularToCsv(rawCsv, { stripPercent: true }).csv;
  const normalizedOut = normalizeTabularToCsv(outCsv, { stripPercent: true }).csv;
  const internalOpts = toInternalOptions(options);
  const inTable = parseInputCsv(normalizedRaw, internalOpts.decimals);
  const outTable = parseOutputCsv(normalizedOut, internalOpts.decimals);
  if (JSON.stringify(inTable.labels) !== JSON.stringify(outTable.labels)) {
    throw new TabRoundCoreError("verify_failed", "output CSV labels differ from input CSV");
  }
  const solved = verifyValues(inTable.values, outTable.values, internalOpts);
  return {
    verified: true,
    rows: solved.values.length,
    cols: solved.values[0]!.length,
    total: formatTicks(solved.total, internalOpts.decimals),
    l1_error: formatRaw(solved.error, internalOpts.decimals),
    raw_error: solved.error.toString(),
  };
}
