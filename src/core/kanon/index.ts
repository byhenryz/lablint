/**
 * Deterministic privacy auditing (k-anonymity, distinct/entropy l-diversity,
 * t-closeness), Mondrian generalization (Strict / Relaxed), NCP & DM information
 * loss metrics, and independent row-by-row compliance verifier.
 * Pure TypeScript, zero external dependencies.
 */

import type {
  KanonReport,
  KanonSchema,
  KanonTarget,
  KanonViolation,
} from "../../engines/types.js";

export const SUPPRESSION_MARKER = "__SUPPRESSED__";
const TOLERANCE = 1.0e-12;

export class KanonCoreError extends Error {
  code: "invalid_input" | "unsatisfiable" | "invalid_candidate";
  constructor(
    code: "invalid_input" | "unsatisfiable" | "invalid_candidate",
    message: string,
  ) {
    super(message);
    this.name = "KanonCoreError";
    this.code = code;
  }
}

function parseFixed(text: string, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 4) {
    throw new KanonCoreError("invalid_input", "decimals out of range (expected 0..4)");
  }
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) {
    throw new KanonCoreError("invalid_input", `invalid fixed-point value: ${text}`);
  }
  const neg = m[1] === "-";
  const whole = m[2]!;
  const frac = m[3] ?? "";
  if (frac.length > decimals) {
    const extra = frac.slice(decimals);
    if (!/^0+$/.test(extra)) {
      throw new KanonCoreError("invalid_input", `excess decimal precision: ${text}`);
    }
  }
  const paddedFrac = frac.slice(0, decimals).padEnd(decimals, "0");
  const mag = BigInt(whole + paddedFrac);
  return neg && mag !== 0n ? -mag : mag;
}

function formatFixed(val: bigint, decimals: number): string {
  const neg = val < 0n;
  const mag = neg ? -val : val;
  if (decimals === 0) return (neg ? "-" : "") + mag.toString();
  const scale = 10n ** BigInt(decimals);
  const whole = mag / scale;
  const frac = (mag % scale).toString().padStart(decimals, "0");
  return `${neg ? "-" : ""}${whole.toString()}.${frac}`;
}

class Hierarchy {
  readonly names: string[] = [];
  readonly ids = new Map<string, number>();
  readonly parents: number[];
  readonly depths: number[];
  readonly leafCounts: number[];
  readonly rootId: number;

  constructor(parentMap: Record<string, string | null>) {
    const entries = Object.entries(parentMap);
    for (let i = 0; i < entries.length; i++) {
      const [name] = entries[i]!;
      if (!name || name === SUPPRESSION_MARKER || this.ids.has(name)) {
        throw new KanonCoreError("invalid_input", `invalid or duplicate hierarchy node: ${name}`);
      }
      this.ids.set(name, i);
      this.names.push(name);
    }
    const rootId = this.ids.get("*");
    if (rootId === undefined) {
      throw new KanonCoreError("invalid_input", "hierarchy must have root *");
    }
    this.rootId = rootId;
    this.parents = new Array<number>(entries.length).fill(-1);
    const children: number[][] = Array.from({ length: entries.length }, () => []);

    for (let i = 0; i < entries.length; i++) {
      const [name, pLabel] = entries[i]!;
      if (i === rootId) {
        if (pLabel !== null) {
          throw new KanonCoreError("invalid_input", "hierarchy root must have no parent");
        }
      } else {
        if (pLabel === null || !this.ids.has(pLabel)) {
          throw new KanonCoreError("invalid_input", `missing hierarchy parent: ${name}`);
        }
        const pid = this.ids.get(pLabel)!;
        this.parents[i] = pid;
        children[pid]!.push(i);
      }
    }

    this.depths = new Array<number>(entries.length).fill(0);
    const order = [rootId];
    for (let pos = 0; pos < order.length; pos++) {
      const node = order[pos]!;
      for (const ch of children[node]!) {
        this.depths[ch] = this.depths[node]! + 1;
        order.push(ch);
      }
    }
    if (order.length !== entries.length) {
      throw new KanonCoreError("invalid_input", "hierarchy contains a disconnected cycle");
    }

    this.leafCounts = new Array<number>(entries.length).fill(0);
    for (let pos = order.length - 1; pos >= 0; pos--) {
      const node = order[pos]!;
      if (children[node]!.length === 0) this.leafCounts[node] = 1;
      if (node !== rootId) {
        this.leafCounts[this.parents[node]!] =
          this.leafCounts[this.parents[node]!]! + this.leafCounts[node]!;
      }
    }
  }

  node(name: string): number | undefined {
    return this.ids.get(name);
  }
  name(node: number): string | undefined {
    return this.names[node];
  }
  parent(node: number): number | null {
    return node === this.rootId ? null : this.parents[node]!;
  }
  leaves(node: number): number {
    return this.leafCounts[node]!;
  }
  lca(a: number, b: number): number {
    let l = a;
    let r = b;
    while (this.depths[l]! > this.depths[r]!) l = this.parents[l]!;
    while (this.depths[r]! > this.depths[l]!) r = this.parents[r]!;
    while (l !== r) {
      l = this.parents[l]!;
      r = this.parents[r]!;
    }
    return l;
  }
  isAncestor(ancestor: number, node: number): boolean {
    return this.lca(ancestor, node) === ancestor;
  }
}

type Role =
  | { kind: "direct_id" }
  | { kind: "numeric_qid"; decimals: number }
  | { kind: "categorical_qid"; tree: Hierarchy }
  | { kind: "categorical_sensitive" }
  | { kind: "ordered_numeric"; decimals: number }
  | { kind: "ignore" };

type GenValue =
  | { kind: "num"; lo: bigint; hi: bigint }
  | { kind: "cat"; node: number }
  | { kind: "suppressed" }
  | { kind: "raw"; text: string };

interface GenTable {
  header: string[];
  rows: GenValue[][];
}

interface CompiledSchema {
  roles: Map<string, Role>;
  hasSensitive: boolean;
}

function compileSchema(schema: KanonSchema): CompiledSchema {
  const roles = new Map<string, Role>();
  let qids = 0;
  let sensitive = 0;
  for (const col of schema.columns) {
    if (!col.name || roles.has(col.name)) {
      throw new KanonCoreError("invalid_input", `empty or duplicate schema column: ${col.name}`);
    }
    let role: Role;
    if (col.role === "direct_id") {
      role = { kind: "direct_id" };
    } else if (col.role === "numeric_qid") {
      const d = col.decimals ?? 0;
      if (!Number.isInteger(d) || d < 0 || d > 4) {
        throw new KanonCoreError("invalid_input", `decimals out of range: ${col.name}`);
      }
      role = { kind: "numeric_qid", decimals: d };
      qids++;
    } else if (col.role === "categorical_qid") {
      if (!col.parent) {
        throw new KanonCoreError("invalid_input", `missing hierarchy parent map for ${col.name}`);
      }
      role = { kind: "categorical_qid", tree: new Hierarchy(col.parent) };
      qids++;
    } else if (col.role === "categorical_sensitive") {
      role = { kind: "categorical_sensitive" };
      sensitive++;
    } else if (col.role === "ordered_numeric") {
      const d = col.decimals ?? 0;
      if (!Number.isInteger(d) || d < 0 || d > 4) {
        throw new KanonCoreError("invalid_input", `decimals out of range: ${col.name}`);
      }
      role = { kind: "ordered_numeric", decimals: d };
      sensitive++;
    } else {
      role = { kind: "ignore" };
    }
    roles.set(col.name, role);
  }
  if (qids === 0 || sensitive > 1) {
    throw new KanonCoreError(
      "invalid_input",
      "schema needs at least one QID and at most one sensitive column",
    );
  }
  return { roles, hasSensitive: sensitive === 1 };
}

function validateTarget(target: KanonTarget, schema: CompiledSchema): void {
  const maxSup = target.maxSuppression ?? 0;
  if (!Number.isInteger(target.k) || target.k <= 0 || maxSup < 0) {
    throw new KanonCoreError(
      "invalid_input",
      "k must be positive and suppression budget nonnegative",
    );
  }
  if (target.distinctL !== undefined && target.distinctL < 1) {
    throw new KanonCoreError("invalid_input", "distinct-l must be positive");
  }
  if (
    target.entropyL !== undefined &&
    (!Number.isFinite(target.entropyL) || target.entropyL < 1.0)
  ) {
    throw new KanonCoreError("invalid_input", "entropy-l must be finite and at least one");
  }
  if (
    target.tCloseness !== undefined &&
    (!Number.isFinite(target.tCloseness) || target.tCloseness < 0.0 || target.tCloseness > 1.0)
  ) {
    throw new KanonCoreError("invalid_input", "t-closeness must be in [0,1]");
  }
  if (
    !schema.hasSensitive &&
    (target.distinctL !== undefined ||
      target.entropyL !== undefined ||
      target.tCloseness !== undefined)
  ) {
    throw new KanonCoreError("invalid_input", "l/t targets require a sensitive column");
  }
}

function resolveLayout(
  schema: CompiledSchema,
  header: string[],
  allowProjected: boolean,
): Role[] {
  const seen = new Set<string>();
  const layout: Role[] = [];
  let idsPresent = 0;
  for (const name of header) {
    const role = schema.roles.get(name);
    if (!role || seen.has(name)) {
      throw new KanonCoreError("invalid_input", `unknown or duplicate column: ${name}`);
    }
    seen.add(name);
    if (role.kind === "direct_id") idsPresent++;
    layout.push(role);
  }
  if (header.length !== schema.roles.size) {
    if (!allowProjected || idsPresent !== 0) {
      throw new KanonCoreError("invalid_input", "missing schema columns");
    }
    for (const [name, role] of schema.roles) {
      if (role.kind !== "direct_id" && !seen.has(name)) {
        throw new KanonCoreError("invalid_input", `missing schema column: ${name}`);
      }
    }
  }
  return layout;
}

// ---------- CSV Read/Write ----------
type RawCell = { kind: "plain"; value: string } | { kind: "interval"; left: string; right: string };

function readCsvLines(text: string, allowIntervals: boolean): { header: string[]; rows: RawCell[][] } {
  const clean = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const rawLines = clean.split("\n");
  const count = clean.endsWith("\n") ? rawLines.length - 1 : rawLines.length;
  if (count < 2) {
    throw new KanonCoreError("invalid_input", "CSV must have a header and at least one data row");
  }

  const parseLine = (line: string, lineNo: number, intervals: boolean): RawCell[] => {
    const cells: RawCell[] = [];
    let start = 0;
    while (true) {
      const loc = `line ${lineNo}, column ${cells.length + 1}`;
      if (start === line.length) {
        throw new KanonCoreError("invalid_input", `empty CSV field at ${loc}`);
      }
      let end = start;
      if (line[start] === '"') {
        if (!intervals) throw new KanonCoreError("invalid_input", `quoted field at ${loc}`);
        end++;
        while (end < line.length && line[end] !== '"') end++;
        if (end === line.length) throw new KanonCoreError("invalid_input", `unclosed quote at ${loc}`);
        const inside = line.slice(start + 1, end);
        const m = /^\[([+-]?\d+(?:\.\d+)?),\s*([+-]?\d+(?:\.\d+)?)\]$/.exec(inside);
        if (!m) {
          throw new KanonCoreError(
            "invalid_input",
            `quoted field must be a numeric interval at ${loc}`,
          );
        }
        cells.push({ kind: "interval", left: m[1]!, right: m[2]! });
        end++;
      } else {
        while (end < line.length && line[end] !== ",") end++;
        const field = line.slice(start, end);
        if (!field || field.includes('"') || field.includes("\r")) {
          throw new KanonCoreError("invalid_input", `empty or invalid CSV field at ${loc}`);
        }
        cells.push({ kind: "plain", value: field });
      }
      if (end === line.length) return cells;
      if (line[end] !== ",") {
        throw new KanonCoreError("invalid_input", `expected comma after quoted field at ${loc}`);
      }
      start = end + 1;
    }
  };

  let header: string[] = [];
  const rows: RawCell[][] = [];
  for (let i = 0; i < count; i++) {
    let line = rawLines[i]!;
    if (i < rawLines.length - 1 && line.endsWith("\r")) line = line.slice(0, -1);
    const cells = parseLine(line, i + 1, allowIntervals && i > 0);
    if (i === 0) {
      header = cells.map((c) => (c.kind === "plain" ? c.value : ""));
    } else {
      if (cells.length !== header.length) {
        throw new KanonCoreError("invalid_input", `wrong column count at line ${i + 1}`);
      }
      rows.push(cells);
    }
  }
  return { header, rows };
}

function encodeOriginalTable(csv: string, schema: CompiledSchema): GenTable {
  const { header, rows } = readCsvLines(csv, false);
  const layout = resolveLayout(schema, header, false);
  const outHeader: string[] = [];
  for (let c = 0; c < layout.length; c++) {
    if (layout[c]!.kind !== "direct_id") outHeader.push(header[c]!);
  }
  const outRows: GenValue[][] = rows.map((row, rIdx) => {
    const vals: GenValue[] = [];
    for (let c = 0; c < layout.length; c++) {
      const cell = row[c]!;
      const text = cell.kind === "plain" ? cell.value : "";
      if (!text || text === SUPPRESSION_MARKER) {
        throw new KanonCoreError("invalid_input", `empty or reserved value on original row ${rIdx + 1}`);
      }
      const role = layout[c]!;
      if (role.kind === "direct_id") continue;
      if (role.kind === "numeric_qid") {
        const n = parseFixed(text, role.decimals);
        vals.push({ kind: "num", lo: n, hi: n });
      } else if (role.kind === "ordered_numeric") {
        parseFixed(text, role.decimals);
        vals.push({ kind: "raw", text });
      } else if (role.kind === "categorical_qid") {
        const node = role.tree.node(text);
        if (node === undefined) {
          throw new KanonCoreError("invalid_input", `unknown hierarchy value: ${text}`);
        }
        vals.push({ kind: "cat", node });
      } else {
        vals.push({ kind: "raw", text });
      }
    }
    return vals;
  });
  return { header: outHeader, rows: outRows };
}

function decodeGenCsv(csv: string, schema: CompiledSchema): GenTable {
  const { header, rows } = readCsvLines(csv, true);
  const layout = resolveLayout(schema, header, true);
  const outRows: GenValue[][] = rows.map((row, rIdx) =>
    row.map((cell, cIdx) => {
      const role = layout[cIdx]!;
      if (cell.kind === "plain" && cell.value === SUPPRESSION_MARKER) {
        return { kind: "suppressed" };
      }
      if (cell.kind === "interval") {
        if (role.kind !== "numeric_qid") {
          throw new KanonCoreError(
            "invalid_input",
            `quoted non-QID field at line ${rIdx + 2}, column ${header[cIdx]}`,
          );
        }
        const lo = parseFixed(cell.left, role.decimals);
        const hi = parseFixed(cell.right, role.decimals);
        if (lo > hi) {
          throw new KanonCoreError("invalid_input", `reversed numeric interval at line ${rIdx + 2}`);
        }
        return { kind: "num", lo, hi };
      }
      if (role.kind === "numeric_qid") {
        const n = parseFixed(cell.value, role.decimals);
        return { kind: "num", lo: n, hi: n };
      }
      if (role.kind === "categorical_qid") {
        const node = role.tree.node(cell.value);
        if (node === undefined) {
          throw new KanonCoreError(
            "invalid_input",
            `unknown hierarchy value at line ${rIdx + 2}: ${cell.value}`,
          );
        }
        return { kind: "cat", node };
      }
      if (role.kind === "ordered_numeric") {
        parseFixed(cell.value, role.decimals);
        return { kind: "raw", text: cell.value };
      }
      return { kind: "raw", text: cell.value };
    }),
  );
  return { header, rows: outRows };
}

function encodeGenCsv(table: GenTable, schema: CompiledSchema): string {
  const roles = resolveLayout(schema, table.header, true);
  const lines = [table.header.join(",")];
  for (const row of table.rows) {
    const fields = row.map((v, c) => {
      const role = roles[c]!;
      if (v.kind === "suppressed") return SUPPRESSION_MARKER;
      if (v.kind === "num" && role.kind === "numeric_qid") {
        const left = formatFixed(v.lo, role.decimals);
        if (v.lo === v.hi) return left;
        return `"[${left},${formatFixed(v.hi, role.decimals)}]"`;
      }
      if (v.kind === "cat" && role.kind === "categorical_qid") {
        return role.tree.name(v.node)!;
      }
      if (v.kind === "raw") return v.text;
      throw new KanonCoreError("invalid_input", "invalid generalized cell");
    });
    lines.push(fields.join(","));
  }
  return lines.join("\n") + "\n";
}

// ---------- Sensitive Metrics & Reference Distribution ----------
type SensVal = { kind: "cat"; v: string } | { kind: "ord"; v: bigint };

function sensCompare(a: SensVal, b: SensVal): number {
  if (a.kind === "ord" && b.kind === "ord") return a.v < b.v ? -1 : a.v > b.v ? 1 : 0;
  if (a.kind === "cat" && b.kind === "cat") return a.v < b.v ? -1 : a.v > b.v ? 1 : 0;
  return a.kind < b.kind ? -1 : 1;
}

function sensKey(s: SensVal): string {
  return s.kind === "ord" ? `o:${s.v.toString()}` : `c:${s.v}`;
}

function extractSensitive(table: GenTable, roles: Role[], retained: number[]): Array<SensVal | null> {
  const values = new Array<SensVal | null>(table.rows.length).fill(null);
  for (let c = 0; c < roles.length; c++) {
    const role = roles[c]!;
    if (role.kind === "categorical_sensitive") {
      for (const r of retained) {
        const cell = table.rows[r]![c]!;
        if (cell.kind !== "raw") throw new KanonCoreError("invalid_input", "invalid sensitive value");
        values[r] = { kind: "cat", v: cell.text };
      }
    } else if (role.kind === "ordered_numeric") {
      for (const r of retained) {
        const cell = table.rows[r]![c]!;
        if (cell.kind !== "raw") throw new KanonCoreError("invalid_input", "invalid sensitive value");
        values[r] = { kind: "ord", v: parseFixed(cell.text, role.decimals) };
      }
    }
  }
  return values;
}

function classEntropy(counts: number[], size: number): [number, number] {
  let distinct = 0;
  let entropy = 0.0;
  for (const cnt of counts) {
    if (cnt > 0) {
      distinct++;
      const p = cnt / size;
      entropy -= p * Math.log(p);
    }
  }
  return [distinct, entropy];
}

class ReferenceDist {
  readonly ranks: number[];
  readonly totals: number[];
  readonly size: number;
  readonly ordered: boolean;

  constructor(values: Array<SensVal | null>, retained: number[]) {
    const uniqMap = new Map<string, SensVal>();
    for (const r of retained) {
      const v = values[r];
      if (v) uniqMap.set(sensKey(v), v);
    }
    const support = Array.from(uniqMap.values()).sort(sensCompare);
    const ids = new Map<string, number>();
    support.forEach((v, idx) => ids.set(sensKey(v), idx));

    this.ranks = new Array<number>(values.length).fill(-1);
    this.totals = new Array<number>(support.length).fill(0);
    for (const r of retained) {
      const v = values[r];
      if (v) {
        const id = ids.get(sensKey(v))!;
        this.ranks[r] = id;
        this.totals[id] = this.totals[id]! + 1;
      }
    }
    this.size = retained.length;
    this.ordered = support[0]?.kind === "ord";
  }

  metrics(rows: number[]) {
    const size = rows.length;
    if (this.totals.length === 0) {
      return { size, distinct: 0, entropy: 0.0, distance: 0.0 };
    }
    const counts = new Array<number>(this.totals.length).fill(0);
    for (const r of rows) {
      const rk = this.ranks[r]!;
      counts[rk] = counts[rk]! + 1;
    }
    const [distinct, entropy] = classEntropy(counts, size);
    const localSize = BigInt(size);
    const globalSize = BigInt(this.size);
    let distance = 0.0;

    if (this.ordered) {
      let lp = 0n;
      let gp = 0n;
      for (let i = 0; i < counts.length - 1; i++) {
        lp += BigInt(counts[i]!);
        gp += BigInt(this.totals[i]!);
        const delta = lp * globalSize - gp * localSize;
        distance += Number(delta < 0n ? -delta : delta);
      }
      if (counts.length > 1) {
        distance /= Number(localSize * globalSize) * (counts.length - 1);
      }
    } else {
      for (let i = 0; i < counts.length; i++) {
        const delta = BigInt(counts[i]!) * globalSize - BigInt(this.totals[i]!) * localSize;
        distance += Number(delta < 0n ? -delta : delta);
      }
      distance /= Number(localSize * globalSize) * 2.0;
    }
    return { size, distinct, entropy, distance };
  }
}

function satisfiesMetrics(
  m: { size: number; distinct: number; entropy: number; distance: number },
  target: KanonTarget,
): boolean {
  if (m.size < target.k) return false;
  if (target.distinctL !== undefined && m.distinct < target.distinctL) return false;
  if (target.entropyL !== undefined && m.entropy < Math.log(target.entropyL) - TOLERANCE) {
    return false;
  }
  if (target.tCloseness !== undefined && m.distance > target.tCloseness + TOLERANCE) return false;
  return true;
}

// ---------- Loss (NCP) & Domains ----------
function numericDomains(
  original: GenTable,
  roles: Role[],
): Array<[bigint, bigint] | null> {
  return roles.map((role, c) => {
    if (role.kind !== "numeric_qid") return null;
    const first = original.rows[0]![c]!;
    if (first.kind !== "num") return null;
    let lo = first.lo;
    let hi = first.lo;
    for (const row of original.rows) {
      const cell = row[c]!;
      if (cell.kind === "num") {
        if (cell.lo < lo) lo = cell.lo;
        if (cell.lo > hi) hi = cell.lo;
      }
    }
    return [lo, hi];
  });
}

function penalty(
  value: GenValue,
  role: Role,
  domain: [bigint, bigint] | null,
): number {
  if (value.kind === "suppressed") return 1.0;
  if (value.kind === "num" && role.kind === "numeric_qid" && domain && domain[0] < domain[1]) {
    return Number(value.hi - value.lo) / Number(domain[1] - domain[0]);
  }
  if (value.kind === "cat" && role.kind === "categorical_qid") {
    const totalLeaves = role.tree.leaves(role.tree.rootId);
    if (totalLeaves <= 1) return 0.0;
    return (role.tree.leaves(value.node) - 1) / (totalLeaves - 1);
  }
  return 0.0;
}

function computeNcp(
  candidate: GenTable,
  roles: Role[],
  domains: Array<[bigint, bigint] | null>,
): number {
  let sum = 0.0;
  let qids = 0;
  for (let c = 0; c < roles.length; c++) {
    const role = roles[c]!;
    if (role.kind === "numeric_qid" || role.kind === "categorical_qid") {
      qids++;
      for (const row of candidate.rows) {
        sum += penalty(row[c]!, role, domains[c] ?? null);
      }
    }
  }
  return sum / (qids * candidate.rows.length);
}

// ---------- Audit ----------
function keyField(v: GenValue, role: Role): string | null {
  if (v.kind === "num" && role.kind === "numeric_qid") {
    return v.lo === v.hi
      ? formatFixed(v.lo, role.decimals)
      : `[${formatFixed(v.lo, role.decimals)},${formatFixed(v.hi, role.decimals)}]`;
  }
  if (v.kind === "cat" && role.kind === "categorical_qid") {
    return role.tree.name(v.node) ?? null;
  }
  return null;
}

function auditGenTable(
  table: GenTable,
  schema: CompiledSchema,
  target: KanonTarget,
): KanonReport {
  validateTarget(target, schema);
  const roles = resolveLayout(schema, table.header, true);
  const total = table.rows.length;
  if (total === 0) throw new KanonCoreError("invalid_input", "audit table must contain data");

  const keepCols: number[] = [];
  let hasSensitive = false;
  roles.forEach((r, c) => {
    if (r.kind !== "direct_id") keepCols.push(c);
    if (r.kind === "categorical_sensitive" || r.kind === "ordered_numeric") hasSensitive = true;
  });

  const groups = new Map<string, { key: string[]; rows: number[] }>();
  const retained: number[] = [];

  for (let r = 0; r < total; r++) {
    const vals = table.rows[r]!;
    let marks = 0;
    for (const c of keepCols) {
      if (vals[c]!.kind === "suppressed") marks++;
    }
    if (marks === keepCols.length) continue;
    if (marks > 0) {
      throw new KanonCoreError("invalid_input", `partial suppression on row ${r + 1}`);
    }
    const key: string[] = [];
    for (let c = 0; c < roles.length; c++) {
      const role = roles[c]!;
      const v = vals[c]!;
      if (role.kind === "numeric_qid" || role.kind === "categorical_qid") {
        const f = keyField(v, role);
        if (f === null) throw new KanonCoreError("invalid_input", `invalid QID on row ${r + 1}`);
        key.push(f);
      } else if (v.kind !== "raw" || !v.text || v.text === SUPPRESSION_MARKER) {
        throw new KanonCoreError("invalid_input", `invalid raw field on row ${r + 1}`);
      }
    }
    retained.push(r);
    const kStr = JSON.stringify(key);
    const existing = groups.get(kStr);
    if (existing) existing.rows.push(r);
    else groups.set(kStr, { key, rows: [r] });
  }

  const sensitive = extractSensitive(table, roles, retained);
  const reference = new ReferenceDist(sensitive, retained);
  const sortedGroups = Array.from(groups.values()).sort((a, b) => {
    for (let i = 0; i < Math.min(a.key.length, b.key.length); i++) {
      if (a.key[i]! !== b.key[i]!) return a.key[i]! < b.key[i]! ? -1 : 1;
    }
    return a.key.length - b.key.length;
  });

  const suppressed = total - retained.length;
  let dm = suppressed * total;
  let smallest = total;
  let distinct = total;
  let entropy = 0.0;
  let distance = 0.0;
  const violations: KanonViolation[] = [];

  sortedGroups.forEach((g, idx) => {
    const m = reference.metrics(g.rows);
    smallest = Math.min(smallest, m.size);
    distinct = Math.min(distinct, m.distinct);
    entropy = idx === 0 ? m.entropy : Math.min(entropy, m.entropy);
    distance = Math.max(distance, m.distance);
    dm += m.size * m.size;

    const failed: KanonViolation["constraints"] = [];
    if (m.size < target.k) failed.push("k");
    if (target.distinctL !== undefined && m.distinct < target.distinctL) failed.push("distinct_l");
    if (target.entropyL !== undefined && m.entropy < Math.log(target.entropyL) - TOLERANCE) {
      failed.push("entropy_l");
    }
    if (target.tCloseness !== undefined && m.distance > target.tCloseness + TOLERANCE) {
      failed.push("t_closeness");
    }
    if (failed.length > 0) {
      violations.push({
        key: g.key,
        rows: g.rows.map((r) => r + 1),
        constraints: failed,
      });
    }
  });

  const overBudget = suppressed > (target.maxSuppression ?? 0);
  const noRetained = retained.length === 0;
  const reportSensitive = hasSensitive && !noRetained;

  return {
    compliant: !overBudget && !noRetained && violations.length === 0,
    actual_k: noRetained ? null : smallest,
    actual_distinct_l: reportSensitive ? distinct : null,
    actual_entropy_l: reportSensitive ? Math.exp(entropy) : null,
    actual_t_closeness: reportSensitive ? distance : null,
    suppressed,
    over_budget: overBudget,
    no_retained: noRetained,
    ncp: null,
    dm,
    violations,
  };
}

// ---------- Mondrian Generalization & Suppression ----------
function retainSubset(values: Array<SensVal | null>, target: KanonTarget): number[] {
  const total = values.length;
  if (total < target.k) {
    throw new KanonCoreError("unsatisfiable", "original row count is below k");
  }
  const byValue = new Map<string, { val: SensVal; rows: number[] }>();
  for (let r = 0; r < total; r++) {
    const v = values[r];
    if (v) {
      const k = sensKey(v);
      const bucket = byValue.get(k);
      if (bucket) bucket.rows.push(r);
      else byValue.set(k, { val: v, rows: [r] });
    }
  }
  const buckets = Array.from(byValue.values())
    .sort((a, b) => sensCompare(a.val, b.val))
    .map((b) => b.rows);
  if (target.distinctL !== undefined && buckets.length < target.distinctL) {
    throw new KanonCoreError(
      "unsatisfiable",
      "original table has fewer sensitive values than distinct-l",
    );
  }
  const counts = buckets.map((b) => b.length);
  const removed = new Array<boolean>(total).fill(false);
  const limit = Math.min(target.maxSuppression ?? 0, total - target.k);

  for (let count = 0; count <= limit; count++) {
    const size = total - count;
    const [dist, ent] = classEntropy(counts, size);
    const okSingle =
      size >= target.k &&
      (target.distinctL === undefined || dist >= target.distinctL) &&
      (target.entropyL === undefined || ent >= Math.log(target.entropyL) - TOLERANCE);
    if (okSingle) {
      const retained: number[] = [];
      for (let r = 0; r < total; r++) if (!removed[r]) retained.push(r);
      return retained;
    }
    if (count === limit || buckets.length === 0) break;
    let largest = 0;
    for (let i = 1; i < counts.length; i++) {
      if (counts[i]! > counts[largest]!) largest = i;
    }
    const bucket = buckets[largest]!;
    removed[bucket[bucket.length - counts[largest]!]!] = true;
    counts[largest] = counts[largest]! - 1;
  }
  throw new KanonCoreError(
    "unsatisfiable",
    "no retained subset fits the privacy targets and suppression budget",
  );
}

function verifyEncoded(
  original: GenTable,
  candidate: GenTable,
  schema: CompiledSchema,
  target: KanonTarget,
  roles: Role[],
  domains: Array<[bigint, bigint] | null>,
): KanonReport {
  if (
    candidate.header.length !== original.header.length ||
    candidate.header.some((h, i) => h !== original.header[i])
  ) {
    throw new KanonCoreError(
      "invalid_candidate",
      "candidate header must match original projection in order",
    );
  }
  if (candidate.rows.length !== original.rows.length) {
    throw new KanonCoreError("invalid_candidate", "candidate row count differs from original");
  }
  for (let r = 0; r < candidate.rows.length; r++) {
    const vals = candidate.rows[r]!;
    let marked = 0;
    for (const v of vals) if (v.kind === "suppressed") marked++;
    if (marked === roles.length) continue;
    if (marked > 0) {
      throw new KanonCoreError("invalid_candidate", `partial suppression on candidate row ${r + 1}`);
    }
    for (let c = 0; c < roles.length; c++) {
      const role = roles[c]!;
      const src = original.rows[r]![c]!;
      const out = vals[c]!;
      let ok = false;
      if (role.kind === "numeric_qid" && src.kind === "num" && out.kind === "num") {
        const [min, max] = domains[c]!;
        ok = min <= out.lo && out.lo <= src.lo && src.lo <= out.hi && out.hi <= max;
      } else if (role.kind === "categorical_qid" && src.kind === "cat" && out.kind === "cat") {
        ok = role.tree.name(out.node) !== undefined && role.tree.isAncestor(out.node, src.node);
      } else if (
        (role.kind === "ignore" ||
          role.kind === "categorical_sensitive" ||
          role.kind === "ordered_numeric") &&
        src.kind === "raw" &&
        out.kind === "raw"
      ) {
        ok = src.text === out.text;
      }
      if (!ok) {
        throw new KanonCoreError(
          "invalid_candidate",
          `invalid candidate value on row ${r + 1}, column ${candidate.header[c]}`,
        );
      }
    }
  }
  const rep = auditGenTable(candidate, schema, target);
  return { ...rep, ncp: computeNcp(candidate, roles, domains) };
}

// ---------- Public Entry Points ----------
export function auditCsvCore(
  csv: string,
  schemaInput: KanonSchema,
  target: KanonTarget,
): KanonReport {
  const schema = compileSchema(schemaInput);
  validateTarget(target, schema);
  const table = decodeGenCsv(csv, schema);
  return auditGenTable(table, schema, target);
}

export function verifyCsvCore(
  origCsv: string,
  candCsv: string,
  schemaInput: KanonSchema,
  target: KanonTarget,
): KanonReport {
  const schema = compileSchema(schemaInput);
  validateTarget(target, schema);
  const original = encodeOriginalTable(origCsv, schema);
  const roles = resolveLayout(schema, original.header, true);
  const domains = numericDomains(original, roles);
  const candidate = decodeGenCsv(candCsv, schema);
  return verifyEncoded(original, candidate, schema, target, roles, domains);
}

export function anonymizeCsvCore(
  csv: string,
  schemaInput: KanonSchema,
  target: KanonTarget,
  mode: "strict" | "relaxed",
): { csv: string; report: KanonReport } {
  const schema = compileSchema(schemaInput);
  validateTarget(target, schema);
  const original = encodeOriginalTable(csv, schema);
  const roles = resolveLayout(schema, original.header, true);
  const domains = numericDomains(original, roles);
  const allRows = Array.from({ length: original.rows.length }, (_, i) => i);
  const sensitive = extractSensitive(original, roles, allRows);
  const retained = retainSubset(sensitive, target);
  const reference = new ReferenceDist(sensitive, retained);
  const legal = (rows: number[]) => satisfiesMetrics(reference.metrics(rows), target);

  const output: GenValue[][] = Array.from({ length: original.rows.length }, () =>
    new Array<GenValue>(roles.length).fill({ kind: "suppressed" }),
  );

  const pending: number[][] = [retained];
  while (pending.length > 0) {
    const rows = pending.pop()!;
    const first = original.rows[rows[0]!]!;
    const axes: Array<{ col: number; cover: GenValue; width: number }> = [];

    for (let c = 0; c < roles.length; c++) {
      const role = roles[c]!;
      let cover: GenValue;
      if (role.kind === "numeric_qid") {
        const p0 = (first[c]! as { kind: "num"; lo: bigint }).lo;
        let lo = p0;
        let hi = p0;
        for (const r of rows) {
          const n = (original.rows[r]![c]! as { kind: "num"; lo: bigint }).lo;
          if (n < lo) lo = n;
          if (n > hi) hi = n;
        }
        cover = { kind: "num", lo, hi };
      } else if (role.kind === "categorical_qid") {
        let common = (first[c]! as { kind: "cat"; node: number }).node;
        for (const r of rows) {
          common = role.tree.lca(common, (original.rows[r]![c]! as { kind: "cat"; node: number }).node);
        }
        cover = { kind: "cat", node: common };
      } else continue;
      axes.push({ col: c, cover, width: penalty(cover, role, domains[c] ?? null) });
    }
    axes.sort((a, b) => (b.width !== a.width ? b.width - a.width : a.col - b.col));

    let children: number[][] | null = null;
    if (Math.floor(rows.length / 2) >= target.k) {
      for (const axis of axes) {
        const role = roles[axis.col]!;
        if (role.kind === "numeric_qid") {
          const sorted = rows.slice().sort((l, r) => {
            const a = (original.rows[l]![axis.col]! as { kind: "num"; lo: bigint }).lo;
            const b = (original.rows[r]![axis.col]! as { kind: "num"; lo: bigint }).lo;
            return a < b ? -1 : a > b ? 1 : l - r;
          });
          const mid = Math.floor(sorted.length / 2);
          let cut = mid;
          if (mode === "strict") {
            const median = (original.rows[sorted[mid]!]![axis.col]! as { kind: "num"; lo: bigint }).lo;
            while (
              cut < sorted.length &&
              (original.rows[sorted[cut]!]![axis.col]! as { kind: "num"; lo: bigint }).lo === median
            ) {
              cut++;
            }
            if (cut === sorted.length) {
              cut = mid;
              while (
                cut > 0 &&
                (original.rows[sorted[cut - 1]!]![axis.col]! as { kind: "num"; lo: bigint }).lo === median
              ) {
                cut--;
              }
            }
          }
          if (cut > 0 && cut < sorted.length) {
            const left = sorted.slice(0, cut);
            const right = sorted.slice(cut);
            if (legal(left) && legal(right)) children = [left, right];
          }
        } else if (role.kind === "categorical_qid" && axis.cover.kind === "cat") {
          const common = axis.cover.node;
          const byNode = new Map<number, number[]>();
          for (const r of rows) {
            let node = (original.rows[r]![axis.col]! as { kind: "cat"; node: number }).node;
            if (node !== common) {
              let p = role.tree.parent(node);
              while (p !== null && p !== common) {
                node = p;
                p = role.tree.parent(node);
              }
            }
            const arr = byNode.get(node);
            if (arr) arr.push(r);
            else byNode.set(node, [r]);
          }
          if (byNode.size >= 2) {
            const buckets = Array.from(byNode.entries()).map(([node, bRows]) => ({
              node,
              label: role.tree.name(node)!,
              first: Math.min(...bRows),
              rows: bRows,
            }));
            buckets.sort((a, b) =>
              a.rows.length !== b.rows.length
                ? a.rows.length - b.rows.length
                : a.label !== b.label
                  ? a.label < b.label
                    ? -1
                    : 1
                  : a.first - b.first,
            );
            const groups: number[][] = [];
            const residue: number[] = [];
            for (const b of buckets) {
              if (b.node !== common && legal(b.rows)) groups.push(b.rows);
              else residue.push(...b.rows);
            }
            let valid = true;
            if (residue.length > 0) {
              if (legal(residue)) {
                groups.push(residue);
              } else if (groups.length >= 2) {
                let absorbed = false;
                for (let i = 0; i < groups.length; i++) {
                  const merged = [...groups[i]!, ...residue];
                  if (legal(merged)) {
                    groups[i] = merged;
                    absorbed = true;
                    break;
                  }
                }
                if (!absorbed) valid = false;
              } else {
                valid = false;
              }
            }
            if (valid && groups.length >= 2) children = groups;
          }
        }
        if (children) break;
      }
    }

    if (children) {
      for (const g of children) pending.push(g);
    } else {
      for (const r of rows) {
        const vals = original.rows[r]!.slice();
        for (const axis of axes) vals[axis.col] = axis.cover;
        output[r] = vals;
      }
    }
  }

  const candidate: GenTable = { header: original.header, rows: output };
  const report = verifyEncoded(original, candidate, schema, target, roles, domains);
  if (!report.compliant) {
    throw new KanonCoreError("invalid_input", "generated candidate failed independent verification");
  }
  return { csv: encodeGenCsv(candidate, schema), report };
}
