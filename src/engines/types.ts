export type StatVerdict =
  | "Consistent"
  | "ConsistentByRounding"
  | "Inconsistent"
  | "DecisionError"
  | "Incomplete";

export interface StatCheckItem {
  line: number;
  snippet: string;
  test: "t" | "F" | "chi2" | "z" | "r" | null;
  df1: number | null;
  df2: number | null;
  stat: number | null;
  op: "=" | "<" | "<=" | ">" | ">=" | "ns" | null;
  reported_p: number | null;
  one_tailed: boolean;
  p_point: number | null;
  p_lo: number | null;
  p_hi: number | null;
  verdict: StatVerdict;
  reason: string | null;
}

export interface StatCheckSummary {
  total: number;
  consistent: number;
  consistent_by_rounding: number;
  inconsistent: number;
  decision_error: number;
  incomplete: number;
}

export interface StatCheckReport {
  mode: "check" | "table";
  alpha: number;
  one_tailed: boolean;
  strict: boolean;
  summary: StatCheckSummary;
  results: StatCheckItem[];
  exit_code: number;
  latex_normalized?: boolean;
}

export interface StatCheckOptions {
  alpha?: number;
  oneTailed?: boolean;
  strict?: boolean;
  normalizeLatex?: boolean;
}

export interface SavVariable {
  name: string;
  short_name?: string;
  label?: string | null;
  type: "numeric" | "string";
  width?: number;
  storage_width?: number;
  measure?: string | null;
  print_format?: string | null;
  write_format?: string | null;
  value_labels?: Record<string, string> | Array<{ value: string; label: string }>;
  missing_values?: unknown;
  [key: string]: unknown;
}

export interface SavDictionary {
  product?: string;
  file_label?: string;
  encoding?: string;
  byte_order?: string;
  compression?: string | number;
  declared_rows?: number | null;
  actual_rows?: number | null;
  variables: SavVariable[];
  [key: string]: unknown;
}

export interface SavCell {
  kind: "numeric" | "string";
  missing: "none" | "user" | "system";
  decimal?: string | null;
  value?: string | number | null;
  text?: string | null;
  raw_hex?: string;
}

export interface SavNumericStats {
  n: number;
  mean: number | null;
  sd: number | null;
  min: number | null;
  max: number | null;
}

export interface SavColumnMissingStats {
  name: string;
  type: string;
  label: string;
  present: number;
  user_missing: number;
  system_missing: number;
  value_label_count: number;
  value_labels?: Record<string, string>;
  unique_count?: number;
  numeric_stats?: SavNumericStats;
}

export interface SavInspectSummary {
  dictionary: SavDictionary;
  actual_rows: number | null;
  variable_count: number;
  columns: SavColumnMissingStats[];
}

export interface KanonColumnSchema {
  name: string;
  role:
    | "direct_id"
    | "numeric_qid"
    | "categorical_qid"
    | "categorical_sensitive"
    | "ordered_numeric"
    | "ignore";
  decimals?: number;
  parent?: Record<string, string | null>;
}

export interface KanonSchema {
  columns: KanonColumnSchema[];
}

export interface KanonViolation {
  key: string[];
  rows: number[];
  constraints: Array<"k" | "distinct_l" | "entropy_l" | "t_closeness">;
}

export interface KanonReport {
  compliant: boolean;
  actual_k: number | null;
  actual_distinct_l: number | null;
  actual_entropy_l: number | null;
  actual_t_closeness: number | null;
  suppressed: number;
  over_budget: boolean;
  no_retained: boolean;
  ncp: number | null;
  dm: number;
  violations: KanonViolation[];
}

export interface KanonTarget {
  k: number;
  distinctL?: number;
  entropyL?: number;
  tCloseness?: number;
  maxSuppression?: number;
}

export interface KanonAnonymizeResult {
  csv: string;
  report: KanonReport;
  schema: KanonSchema;
  target: KanonTarget;
  mode: "strict" | "relaxed";
}

export interface InferredSchemaResult {
  schema: KanonSchema;
  row_count: number;
  column_profiles: Array<{
    name: string;
    inferred_role: KanonColumnSchema["role"];
    distinct_count: number;
    missing_count: number;
    is_numeric: boolean;
    decimals: number;
    rationale: string;
  }>;
  warnings: string[];
}

export interface TabRoundLock {
  row: number;
  col: number;
  value: string;
}

export interface TabRoundOptions {
  decimals?: number;
  preserveZero?: boolean;
  rowTotals?: string[];
  colTotals?: string[];
  locks?: TabRoundLock[];
}

export interface TabRoundCellDiff {
  row: number;
  col: number;
  raw: string;
  rounded: string;
  delta: number;
  direction: "up" | "down" | "same";
}

export interface TabRoundNaiveComparison {
  naive_row_totals: string[];
  naive_col_totals: string[];
  naive_grand_total: string;
  row_mismatches: number;
  col_mismatches: number;
  grand_total_mismatch: boolean;
}

export interface TabRoundResult {
  verified: boolean;
  csv: string;
  rows: number;
  cols: number;
  decimals: number;
  total: string;
  l1_error: string;
  raw_error: string;
  row_totals: string[];
  col_totals: string[];
  markdown: string;
  latex: string;
  diffs: TabRoundCellDiff[];
  input_format?: "csv" | "tsv" | "markdown";
  stripped_percent?: boolean;
  naive_comparison?: TabRoundNaiveComparison;
}
