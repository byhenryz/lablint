/**
 * Normalizes pasted tabular text (Excel / Word / SPSS TSV, Markdown pipe tables, or CSV)
 * into clean RFC-4180 CSV so researchers can paste directly without manual formatting.
 */

export interface NormalizedTabular {
  csv: string;
  format: "csv" | "tsv" | "markdown";
  strippedPercent: boolean;
}

const MD_SEP_LINE_RE = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/;
const PERCENT_NUM_RE = /^([+-]?\d+(?:\.\d+)?)%$/;

function escapeCsvCell(cell: string): string {
  if (/[",\r\n]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`;
  }
  return cell;
}

function cleanCell(raw: string, stripPercent: boolean): { value: string; stripped: boolean } {
  const trimmed = raw.trim();
  if (stripPercent) {
    const m = PERCENT_NUM_RE.exec(trimmed);
    if (m) return { value: m[1]!, stripped: true };
  }
  return { value: trimmed, stripped: false };
}

function stripMdFormatting(cell: string): string {
  let s = cell.trim();
  if (s.startsWith("**") && s.endsWith("**") && s.length >= 4) s = s.slice(2, -2).trim();
  else if (s.startsWith("`") && s.endsWith("`") && s.length >= 2) s = s.slice(1, -1).trim();
  return s;
}

export function normalizeTabularToCsv(
  input: string,
  options: { stripPercent?: boolean } = {},
): NormalizedTabular {
  const stripPercent = options.stripPercent ?? false;
  const rawLines = input
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (rawLines.length === 0) {
    return { csv: "", format: "csv", strippedPercent: false };
  }

  let strippedPercent = false;

  // 1. Markdown pipe table detection
  const hasMdSep = rawLines.some((l) => MD_SEP_LINE_RE.test(l.trim()));
  const pipeLines = rawLines.filter((l) => l.trim().startsWith("|") && l.trim().endsWith("|"));
  if (hasMdSep || (rawLines.length >= 2 && pipeLines.length === rawLines.length)) {
    const outRows: string[] = [];
    for (const line of rawLines) {
      const t = line.trim();
      if (MD_SEP_LINE_RE.test(t)) continue;
      const inner = t.replace(/^\|/, "").replace(/\|$/, "");
      const cells = inner.split("|").map((c) => {
        const cleaned = cleanCell(stripMdFormatting(c), stripPercent);
        if (cleaned.stripped) strippedPercent = true;
        return escapeCsvCell(cleaned.value);
      });
      outRows.push(cells.join(","));
    }
    return { csv: outRows.join("\n"), format: "markdown", strippedPercent };
  }

  // 2. TSV detection (Excel / Word / SPSS / Google Sheets clipboard)
  if (rawLines.some((l) => l.includes("\t"))) {
    const outRows = rawLines.map((line) =>
      line
        .split("\t")
        .map((c) => {
          const cleaned = cleanCell(c, stripPercent);
          if (cleaned.stripped) strippedPercent = true;
          return escapeCsvCell(cleaned.value);
        })
        .join(","),
    );
    return { csv: outRows.join("\n"), format: "tsv", strippedPercent };
  }

  // 3. CSV passthrough (optionally stripping trailing % from numeric cells)
  if (stripPercent) {
    const outRows = rawLines.map((line) => {
      const cells: string[] = [];
      let cur = "";
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i]!;
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === "," && !inQuotes) {
          const cleaned = cleanCell(cur, true);
          if (cleaned.stripped) strippedPercent = true;
          cells.push(escapeCsvCell(cleaned.value));
          cur = "";
        } else {
          cur += ch;
        }
      }
      const cleaned = cleanCell(cur, true);
      if (cleaned.stripped) strippedPercent = true;
      cells.push(escapeCsvCell(cleaned.value));
      return cells.join(",");
    });
    return { csv: outRows.join("\n"), format: "csv", strippedPercent };
  }

  return { csv: rawLines.join("\n"), format: "csv", strippedPercent: false };
}
