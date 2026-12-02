import {
  anonymizeCsvCore,
  auditCsvCore,
  verifyCsvCore,
} from "../core/kanon/index.js";
import { normalizeTabularToCsv } from "./tabular.js";
import type {
  InferredSchemaResult,
  KanonAnonymizeResult,
  KanonColumnSchema,
  KanonReport,
  KanonSchema,
  KanonTarget,
} from "./types.js";

const DIRECT_ID_RE =
  /^(id|pid|uid|rid|mrn|ssn|uuid|guid|name|full_?name|first_?name|last_?name|email|mail|phone|tel|mobile|patient_?id|subject_?id|participant_?id|respondent_?id|student_?id|user_?id|record_?id|case_?id|身份证|姓名|学号|病历号|手机号|邮箱)$/i;

const SENSITIVE_RE =
  /^(diagnosis|disease|condition|icd|icd10|symptom|disorder|outcome|salary|income|wage|pay|earnings|score|bdi|phq|phq9|gad|gad7|nssi|suicid|depression|anxiety|mental|hiv|cancer|treatment|medication|drug|credit|risk|label|sensitive|诊断|疾病|收入|薪资|症状)$/i;

const POSTAL_RE = /^(zip|zip_?code|postal|postal_?code|postcode|邮编|邮政编码)$/i;
const ID_VALUE_RE = /^(?:[A-Za-z]{1,5}[-_]?\d{2,}|[^\s@]+@[^\s@]+\.[^\s@]+)$/;
const DECIMAL_RE = /^[+-]?\d+(?:\.(\d+))?$/;

function parseSimpleCsvRows(csv: string): { header: string[]; rows: string[][] } {
  const lines = csv
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error("CSV must contain a header row and at least one data row.");
  }

  const splitLine = (line: string): string[] => {
    const out: string[] = [];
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
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const header = splitLine(lines[0]!);
  const rows = lines.slice(1).map(splitLine);
  return { header, rows };
}

function buildCategoricalHierarchy(values: string[]): Record<string, string | null> {
  const unique = Array.from(new Set(values.filter((v) => v.length > 0))).sort();
  const parent: Record<string, string | null> = { "*": null };

  if (unique.length >= 4 && unique.every((v) => /^\d{5}$/.test(v))) {
    const prefixes = new Set<string>();
    for (const v of unique) {
      const p3 = v.slice(0, 3) + "**";
      prefixes.add(p3);
      parent[v] = p3;
    }
    for (const p3 of Array.from(prefixes).sort()) {
      parent[p3] = "*";
    }
    return parent;
  }

  for (const v of unique) {
    if (v !== "*") parent[v] = "*";
  }
  return parent;
}

/**
 * Automatically infers a valid privacy schema from raw CSV data without
 * requiring the user to hand-author JSON hierarchies.
 */
export function inferPrivacySchema(csv: string): InferredSchemaResult {
  const normalized = normalizeTabularToCsv(csv).csv;
  const { header, rows } = parseSimpleCsvRows(normalized);
  const warnings: string[] = [];

  interface ColStats {
    name: string;
    values: string[];
    distinct: number;
    missing: number;
    isNumeric: boolean;
    maxDecimals: number;
    isDirectId: boolean;
    isSensitiveCandidate: boolean;
  }

  const stats: ColStats[] = header.map((name, colIdx) => {
    const vals: string[] = [];
    let missing = 0;
    let numericCount = 0;
    let maxDecimals = 0;
    let idMatches = 0;

    for (const r of rows) {
      const v = r[colIdx] ?? "";
      if (v === "" || v === "__SUPPRESSED__") {
        missing++;
        continue;
      }
      vals.push(v);
      const dm = DECIMAL_RE.exec(v);
      if (dm) {
        numericCount++;
        const decLen = dm[1]?.length ?? 0;
        if (decLen > maxDecimals) maxDecimals = decLen;
      }
      if (ID_VALUE_RE.test(v)) idMatches++;
    }

    const distinct = new Set(vals).size;
    const isPostalCode =
      POSTAL_RE.test(name) ||
      (vals.length >= 4 && vals.every((v) => /^0\d{4}$/.test(v)));
    const isNumeric = !isPostalCode && vals.length > 0 && numericCount === vals.length;
    const idPatternRatio = vals.length > 0 ? idMatches / vals.length : 0;
    const isUnique = vals.length >= 4 && distinct === vals.length;
    const isDirectId =
      DIRECT_ID_RE.test(name) || (!isNumeric && isUnique && idPatternRatio >= 0.8);
    const isSensitiveCandidate = !isDirectId && SENSITIVE_RE.test(name);

    if (missing > 0) {
      warnings.push(
        `Column "${name}" has ${missing} empty/reserved cell(s); non-empty values are required before anonymization.`,
      );
    }
    if (isNumeric && maxDecimals > 4) {
      warnings.push(
        `Column "${name}" has ${maxDecimals} decimal places; clamped to 4 decimals.`,
      );
    }

    return {
      name,
      values: vals,
      distinct,
      missing,
      isNumeric,
      maxDecimals: Math.min(4, maxDecimals),
      isDirectId,
      isSensitiveCandidate,
    };
  });

  const sensitiveCandidates = stats.filter((s) => s.isSensitiveCandidate);
  let chosenSensitive: string | null = null;
  if (sensitiveCandidates.length > 0) {
    const catFirst = sensitiveCandidates.find((s) => !s.isNumeric);
    chosenSensitive = (catFirst ?? sensitiveCandidates[0]!).name;
    if (sensitiveCandidates.length > 1) {
      warnings.push(
        `Multiple sensitive-looking columns detected (${sensitiveCandidates.map((s) => s.name).join(", ")}); selected "${chosenSensitive}" as the primary sensitive column.`,
      );
    }
  }

  const columns: KanonColumnSchema[] = [];
  const columnProfiles: InferredSchemaResult["column_profiles"] = [];

  for (const s of stats) {
    let colSchema: KanonColumnSchema;
    let rationale: string;

    if (s.isDirectId) {
      colSchema = { name: s.name, role: "direct_id" };
      rationale = "Matches identifier column name or unique ID pattern; will be dropped.";
    } else if (s.name === chosenSensitive) {
      if (s.isNumeric) {
        colSchema = { name: s.name, role: "ordered_numeric", decimals: s.maxDecimals };
        rationale = "Numeric sensitive outcome column (supports l-diversity & t-closeness).";
      } else {
        colSchema = { name: s.name, role: "categorical_sensitive" };
        rationale = "Categorical sensitive attribute (supports l-diversity & t-closeness).";
      }
    } else if (s.isNumeric) {
      colSchema = { name: s.name, role: "numeric_qid", decimals: s.maxDecimals };
      rationale = "Numeric quasi-identifier; generalized via deterministic Mondrian intervals.";
    } else if (s.distinct <= Math.max(50, Math.floor(rows.length * 0.7))) {
      colSchema = {
        name: s.name,
        role: "categorical_qid",
        parent: buildCategoricalHierarchy(s.values),
      };
      rationale = `Categorical quasi-identifier (${s.distinct} distinct values); auto-built generalization hierarchy.`;
    } else {
      colSchema = { name: s.name, role: "ignore" };
      rationale = "High-cardinality free text column; preserved as ignore (review before release!).";
      warnings.push(
        `Column "${s.name}" has high cardinality (${s.distinct}/${rows.length}) and was marked "ignore". Review whether it contains PII or should be "direct_id".`,
      );
    }

    columns.push(colSchema);
    columnProfiles.push({
      name: s.name,
      inferred_role: colSchema.role,
      distinct_count: s.distinct,
      missing_count: s.missing,
      is_numeric: s.isNumeric,
      decimals: s.maxDecimals,
      rationale,
    });
  }

  const hasQid = columns.some(
    (c) => c.role === "numeric_qid" || c.role === "categorical_qid",
  );
  if (!hasQid) {
    const idx = columns.findIndex(
      (c) => c.role !== "categorical_sensitive" && c.role !== "ordered_numeric",
    );
    if (idx >= 0) {
      const s = stats[idx]!;
      columns[idx] = s.isNumeric
        ? { name: s.name, role: "numeric_qid", decimals: s.maxDecimals }
        : {
            name: s.name,
            role: "categorical_qid",
            parent: buildCategoricalHierarchy(s.values),
          };
      columnProfiles[idx]!.inferred_role = columns[idx]!.role;
      columnProfiles[idx]!.rationale =
        "Promoted to QID because privacy auditing requires at least one quasi-identifier.";
    }
  }

  return {
    schema: { columns },
    row_count: rows.length,
    column_profiles: columnProfiles,
    warnings,
  };
}

export function auditPrivacyCsv(
  csv: string,
  schema: KanonSchema,
  target: KanonTarget,
): KanonReport {
  return auditCsvCore(normalizeTabularToCsv(csv).csv, schema, target);
}

export function anonymizePrivacyCsv(
  csv: string,
  schema: KanonSchema,
  target: KanonTarget,
  mode: "strict" | "relaxed" = "strict",
): KanonAnonymizeResult {
  const { csv: outCsv, report } = anonymizeCsvCore(
    normalizeTabularToCsv(csv).csv,
    schema,
    target,
    mode,
  );
  return {
    csv: outCsv,
    report,
    schema,
    target,
    mode,
  };
}

export function verifyPrivacyCsv(
  origCsv: string,
  candCsv: string,
  schema: KanonSchema,
  target: KanonTarget,
): KanonReport {
  return verifyCsvCore(
    normalizeTabularToCsv(origCsv).csv,
    normalizeTabularToCsv(candCsv).csv,
    schema,
    target,
  );
}
