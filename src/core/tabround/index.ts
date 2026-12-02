/**
 * Exact L1-optimal 2D controlled rounding via minimum-cost maximum flow
 * with Johnson potentials (Bellman-Ford + Dijkstra min-heap), exact BigInt
 * fixed-point arithmetic (1 tick = 1_000_000 raw units), independent verification,
 * and min-cut infeasibility diagnostics. Zero external dependencies.
 */

export const SUB_SCALE = 1_000_000n;

export interface LockedCell {
  row: number;
  col: number;
  value: bigint;
}

export interface RoundOptionsInternal {
  decimals: number;
  preserveZero: boolean;
  locks: LockedCell[];
  rowTotals: bigint[] | null;
  colTotals: bigint[] | null;
}

export interface CsvLabels {
  rows: string[];
  cols: string[];
}

export interface CsvTable {
  labels: CsvLabels | null;
  values: bigint[][];
}

export interface SolvedTable {
  values: bigint[][];
  rowTotals: bigint[];
  colTotals: bigint[];
  total: bigint;
  error: bigint;
}

interface Interval {
  lo: bigint;
  hi: bigint;
}

interface Constraints {
  rows: Interval[];
  cols: Interval[];
  total: bigint;
  locks: Array<Array<bigint | null>>;
}

export class TabRoundCoreError extends Error {
  code: "invalid_input" | "infeasible" | "verify_failed";
  constructor(
    code: "invalid_input" | "infeasible" | "verify_failed",
    message: string,
  ) {
    super(message);
    this.name = "TabRoundCoreError";
    this.code = code;
  }
}

function floorTick(raw: bigint): bigint {
  const q = raw / SUB_SCALE;
  return raw % SUB_SCALE < 0n ? q - 1n : q;
}

function fraction(raw: bigint): bigint {
  const rem = raw % SUB_SCALE;
  return rem < 0n ? rem + SUB_SCALE : rem;
}

function ceilTick(raw: bigint): bigint {
  const q = raw / SUB_SCALE;
  return raw % SUB_SCALE > 0n ? q + 1n : q;
}

export function parseFixed(text: string, decimals: number, extra: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 4) {
    throw new TabRoundCoreError("invalid_input", "decimals: expected 0..4");
  }
  const places = decimals + extra;
  let wholeDigits = false;
  let point = false;
  let fracDigits = false;
  let used = 0;
  let negative = false;
  let acc = 0n;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if ((ch === "-" || ch === "+") && i === 0) {
      negative = ch === "-";
    } else if (ch === "." && wholeDigits && !point) {
      point = true;
    } else if (ch >= "0" && ch <= "9") {
      if (point) {
        fracDigits = true;
        if (used === places) {
          if (ch !== "0") {
            throw new TabRoundCoreError("invalid_input", "value: excess decimal precision");
          }
          continue;
        }
        used++;
      } else {
        wholeDigits = true;
      }
      acc = acc * 10n + BigInt(ch.charCodeAt(0) - 48);
    } else {
      throw new TabRoundCoreError("invalid_input", "value: expected an ordinary decimal");
    }
  }
  if (!wholeDigits || (point && !fracDigits)) {
    throw new TabRoundCoreError("invalid_input", "value: expected an ordinary decimal");
  }
  for (let i = used; i < places; i++) acc *= 10n;
  return negative ? -acc : acc;
}

export const parseRaw = (text: string, decimals: number): bigint =>
  parseFixed(text, decimals, 6);

export const parseTicks = (text: string, decimals: number): bigint =>
  parseFixed(text, decimals, 0);

function formatScaled(value: bigint, places: number, minPlaces: number): string {
  const negative = value < 0n;
  const mag = negative ? -value : value;
  if (places <= 0) {
    return negative && mag !== 0n ? `-${mag.toString()}` : mag.toString();
  }
  const scale = 10n ** BigInt(places);
  const whole = mag / scale;
  const frac = mag % scale;
  const padded = frac.toString().padStart(places, "0");
  let kept = places;
  while (kept > minPlaces && padded[kept - 1] === "0") kept--;
  const sign = negative && mag !== 0n ? "-" : "";
  return kept > 0
    ? `${sign}${whole.toString()}.${padded.slice(0, kept)}`
    : `${sign}${whole.toString()}`;
}

export const formatTicks = (ticks: bigint, decimals: number): string =>
  formatScaled(ticks, decimals, decimals);

export const formatRaw = (raw: bigint, decimals: number): string =>
  formatScaled(raw, decimals + 6, decimals);

function isOrdinaryDecimal(text: string): boolean {
  return /^[+-]?\d+(?:\.\d+)?$/.test(text);
}

function splitRecords(text: string): string[][] {
  if (!text) throw new TabRoundCoreError("invalid_input", "csv: empty input");
  const body = text.startsWith("\uFEFF") ? text.slice(1) : text;
  let end = body.length;
  if (end >= 2 && body[end - 2] === "\r" && body[end - 1] === "\n") end -= 2;
  else if (end >= 1 && body[end - 1] === "\n") end -= 1;
  if (end <= 0) throw new TabRoundCoreError("invalid_input", "csv: empty input");

  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let line = 1;
  let lineHasChars = false;

  for (let i = 0; i < end; ) {
    const ch = body[i]!;
    if (ch === '"') {
      throw new TabRoundCoreError(
        "invalid_input",
        `csv line ${line}: quoted fields are not supported`,
      );
    } else if (ch === "\r") {
      if (i + 1 < end && body[i + 1] === "\n") {
        if (!lineHasChars) {
          throw new TabRoundCoreError("invalid_input", `csv line ${line}: empty record`);
        }
        row.push(field);
        field = "";
        records.push(row);
        row = [];
        line++;
        lineHasChars = false;
        i += 2;
      } else {
        throw new TabRoundCoreError(
          "invalid_input",
          `csv line ${line}: unsupported bare CR line ending`,
        );
      }
    } else if (ch === "\n") {
      if (!lineHasChars) {
        throw new TabRoundCoreError("invalid_input", `csv line ${line}: empty record`);
      }
      row.push(field);
      field = "";
      records.push(row);
      row = [];
      line++;
      lineHasChars = false;
      i++;
    } else if (ch === ",") {
      lineHasChars = true;
      row.push(field);
      field = "";
      i++;
    } else {
      lineHasChars = true;
      field += ch;
      i++;
    }
  }
  if (!lineHasChars) {
    throw new TabRoundCoreError("invalid_input", `csv line ${line}: empty record`);
  }
  row.push(field);
  records.push(row);
  return records;
}

function parseGrid(text: string): { labels: CsvLabels | null; cells: string[][] } {
  const records = splitRecords(text);
  const width = records[0]!.length;
  if (width === 0) throw new TabRoundCoreError("invalid_input", "csv: empty record");
  for (let idx = 0; idx < records.length; idx++) {
    if (records[idx]!.length !== width) {
      throw new TabRoundCoreError(
        "invalid_input",
        `csv line ${idx + 1}: expected ${width} fields, got ${records[idx]!.length}`,
      );
    }
  }

  if (records[0]![0] === "") {
    if (width < 2) {
      throw new TabRoundCoreError(
        "invalid_input",
        "csv: labeled table must have at least one data column",
      );
    }
    if (records.length < 2) {
      throw new TabRoundCoreError(
        "invalid_input",
        "csv: labeled table must have at least one data row",
      );
    }
    const cols: string[] = [];
    const seenCols = new Set<string>();
    for (let j = 1; j < width; j++) {
      const label = records[0]![j]!;
      if (!label.trim()) {
        throw new TabRoundCoreError("invalid_input", `csv: empty column label at column ${j - 1}`);
      }
      if (seenCols.has(label)) {
        throw new TabRoundCoreError("invalid_input", `csv: duplicate column label '${label}'`);
      }
      seenCols.add(label);
      cols.push(label);
    }
    const rows: string[] = [];
    const seenRows = new Set<string>();
    const cells: string[][] = [];
    for (let i = 1; i < records.length; i++) {
      const label = records[i]![0]!;
      if (!label.trim()) {
        throw new TabRoundCoreError("invalid_input", `csv: empty row label at row ${i - 1}`);
      }
      if (seenRows.has(label)) {
        throw new TabRoundCoreError("invalid_input", `csv: duplicate row label '${label}'`);
      }
      seenRows.add(label);
      rows.push(label);
      const rowCells: string[] = [];
      for (let j = 1; j < width; j++) {
        const cell = records[i]![j]!;
        if (!cell) {
          throw new TabRoundCoreError(
            "invalid_input",
            `csv: empty value at row ${i - 1}, col ${j - 1}`,
          );
        }
        rowCells.push(cell);
      }
      cells.push(rowCells);
    }
    return { labels: { rows, cols }, cells };
  }

  const cells: string[][] = [];
  for (let i = 0; i < records.length; i++) {
    const rowCells: string[] = [];
    for (let j = 0; j < width; j++) {
      const cell = records[i]![j]!;
      if (!cell) {
        throw new TabRoundCoreError("invalid_input", `csv: empty value at row ${i}, col ${j}`);
      }
      rowCells.push(cell);
    }
    cells.push(rowCells);
  }
  return { labels: null, cells };
}

export function parseInputCsv(text: string, decimals: number): CsvTable {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 4) {
    throw new TabRoundCoreError("invalid_input", "decimals: expected 0..4");
  }
  const grid = parseGrid(text);
  const values = grid.cells.map((row, i) =>
    row.map((cell, j) => {
      try {
        return parseRaw(cell, decimals);
      } catch (e) {
        throw new TabRoundCoreError(
          "invalid_input",
          `csv[${i},${j}] ('${cell}'): ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }),
  );
  return { labels: grid.labels, values };
}

export function parseOutputCsv(text: string, decimals: number): CsvTable {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 4) {
    throw new TabRoundCoreError("invalid_input", "decimals: expected 0..4");
  }
  const grid = parseGrid(text);
  const values = grid.cells.map((row, i) =>
    row.map((cell, j) => {
      try {
        return parseTicks(cell, decimals);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg === "value: excess decimal precision" && isOrdinaryDecimal(cell)) {
          throw new TabRoundCoreError(
            "verify_failed",
            `output[${i},${j}] ('${cell}'): value is not on the output grid for decimals=${decimals}`,
          );
        }
        throw new TabRoundCoreError("invalid_input", `csv[${i},${j}] ('${cell}'): ${msg}`);
      }
    }),
  );
  return { labels: grid.labels, values };
}

export function formatCsv(labels: CsvLabels | null, values: bigint[][], decimals: number): string {
  const lines: string[] = [];
  if (labels) {
    lines.push("," + labels.cols.join(","));
    for (let i = 0; i < values.length; i++) {
      lines.push(
        labels.rows[i]! + "," + values[i]!.map((v) => formatTicks(v, decimals)).join(","),
      );
    }
  } else {
    for (const row of values) {
      lines.push(row.map((v) => formatTicks(v, decimals)).join(","));
    }
  }
  return lines.join("\n") + "\n";
}

function sumBig(arr: bigint[]): bigint {
  let acc = 0n;
  for (const v of arr) acc += v;
  return acc;
}

function validateSpec(values: bigint[][], options: RoundOptionsInternal): Constraints {
  if (!Number.isInteger(options.decimals) || options.decimals < 0 || options.decimals > 4) {
    throw new TabRoundCoreError("invalid_input", "decimals: expected 0..4");
  }
  if (values.length === 0 || values[0]!.length === 0) {
    throw new TabRoundCoreError("invalid_input", "values: expected a nonempty matrix");
  }
  const m = values.length;
  const n = values[0]!.length;
  for (let i = 0; i < m; i++) {
    if (values[i]!.length !== n) {
      throw new TabRoundCoreError("invalid_input", `values[${i}]: expected ${n} columns`);
    }
  }
  const locks: Array<Array<bigint | null>> = Array.from({ length: m }, () =>
    new Array<bigint | null>(n).fill(null),
  );
  for (let k = 0; k < options.locks.length; k++) {
    const { row, col, value } = options.locks[k]!;
    if (row < 0 || row >= m || col < 0 || col >= n) {
      throw new TabRoundCoreError("invalid_input", `locks[${k}]: coordinates out of range`);
    }
    if (locks[row]![col] !== null) {
      throw new TabRoundCoreError("invalid_input", `locks[${k}]: duplicate coordinates`);
    }
    const raw = values[row]![col]!;
    if (value !== floorTick(raw) && value !== ceilTick(raw)) {
      throw new TabRoundCoreError(
        "invalid_input",
        `locks[${k}]: value must be an adjacent grid point`,
      );
    }
    locks[row]![col] = value;
  }

  let rows: Interval[];
  let cols: Interval[];
  let total: bigint;
  if (options.rowTotals !== null && options.colTotals !== null) {
    if (options.rowTotals.length !== m || options.colTotals.length !== n) {
      throw new TabRoundCoreError(
        "invalid_input",
        "row_totals / col_totals: lengths must match the table",
      );
    }
    const rt = sumBig(options.rowTotals);
    if (rt !== sumBig(options.colTotals)) {
      throw new TabRoundCoreError("invalid_input", "row_totals / col_totals: sums must agree");
    }
    rows = options.rowTotals.map((v) => ({ lo: v, hi: v }));
    cols = options.colTotals.map((v) => ({ lo: v, hi: v }));
    total = rt;
  } else if (options.rowTotals === null && options.colTotals === null) {
    rows = [];
    const colSums = new Array<bigint>(n).fill(0n);
    let grand = 0n;
    for (let i = 0; i < m; i++) {
      let rSum = 0n;
      for (let j = 0; j < n; j++) {
        const raw = values[i]![j]!;
        rSum += raw;
        colSums[j] = colSums[j]! + raw;
      }
      grand += rSum;
      rows.push({ lo: floorTick(rSum), hi: ceilTick(rSum) });
    }
    cols = colSums.map((c) => ({ lo: floorTick(c), hi: ceilTick(c) }));
    total = floorTick(grand) + (fraction(grand) >= SUB_SCALE / 2n ? 1n : 0n);
  } else {
    throw new TabRoundCoreError(
      "invalid_input",
      "row_totals / col_totals: provide both or neither",
    );
  }

  return { rows, cols, total, locks };
}

// ---------- Min-Cost Max-Flow (Johnson Potentials + Binary Heap Dijkstra) ----------
interface Edge {
  to: number;
  rev: number;
  cap: bigint;
  cost: bigint;
}

interface EdgeRef {
  from: number;
  index: number;
}

class MinHeap {
  private items: Array<[bigint, number]> = [];
  get length() {
    return this.items.length;
  }
  push(dist: bigint, node: number) {
    this.items.push([dist, node]);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.less(i, p)) {
        [this.items[i], this.items[p]] = [this.items[p]!, this.items[i]!];
        i = p;
      } else break;
    }
  }
  pop(): [bigint, number] | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0]!;
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      const n = this.items.length;
      while (true) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < n && this.less(l, smallest)) smallest = l;
        if (r < n && this.less(r, smallest)) smallest = r;
        if (smallest === i) break;
        [this.items[i], this.items[smallest]] = [this.items[smallest]!, this.items[i]!];
        i = smallest;
      }
    }
    return top;
  }
  private less(a: number, b: number): boolean {
    const ia = this.items[a]!;
    const ib = this.items[b]!;
    return ia[0] < ib[0] || (ia[0] === ib[0] && ia[1] < ib[1]);
  }
}

class FlowGraph {
  private adj: Edge[][];

  constructor(nodes: number) {
    this.adj = Array.from({ length: nodes }, () => []);
  }

  addEdge(from: number, to: number, cap: bigint, cost: bigint): EdgeRef {
    const index = this.adj[from]!.length;
    const rev = this.adj[to]!.length;
    this.adj[from]!.push({ to, rev, cap, cost });
    this.adj[to]!.push({ to: from, rev: index, cap: 0n, cost: -cost });
    return { from, index };
  }

  used(ref: EdgeRef): bigint {
    const e = this.adj[ref.from]![ref.index]!;
    return this.adj[e.to]![e.rev]!.cap;
  }

  private initialPotential(source: number): bigint[] {
    const n = this.adj.length;
    const dist = new Array<bigint | null>(n).fill(null);
    dist[source] = 0n;
    for (let pass = 0; pass < n; pass++) {
      let changed = false;
      for (let u = 0; u < n; u++) {
        const du = dist[u] ?? null;
        if (du === null) continue;
        for (const e of this.adj[u]!) {
          if (e.cap > 0n) {
            const nxt = du + e.cost;
            const dv = dist[e.to] ?? null;
            if (dv === null || nxt < dv) {
              dist[e.to] = nxt;
              changed = true;
            }
          }
        }
      }
      if (!changed) break;
    }
    return dist.map((d) => d ?? 0n);
  }

  send(source: number, sink: number, required: bigint): { sent: bigint; reachable: boolean[] } {
    const n = this.adj.length;
    const pot = this.initialPotential(source);
    let sent = 0n;

    while (sent < required) {
      const dist = new Array<bigint | null>(n).fill(null);
      const parent = new Array<EdgeRef | null>(n).fill(null);
      const heap = new MinHeap();
      dist[source] = 0n;
      heap.push(0n, source);

      while (heap.length > 0) {
        const [d, u] = heap.pop()!;
        if (d !== dist[u]) continue;
        const edges = this.adj[u]!;
        for (let i = 0; i < edges.length; i++) {
          const e = edges[i]!;
          if (e.cap === 0n) continue;
          const nxt = d + e.cost + pot[u]! - pot[e.to]!;
          const cur = dist[e.to] ?? null;
          if (cur === null || nxt < cur) {
            dist[e.to] = nxt;
            parent[e.to] = { from: u, index: i };
            heap.push(nxt, e.to);
          }
        }
      }

      if (dist[sink] === null) break;
      for (let u = 0; u < n; u++) {
        if (dist[u] !== null) pot[u] = pot[u]! + dist[u]!;
      }

      let amount = required - sent;
      for (let u = sink; parent[u] !== null; ) {
        const ref = parent[u]!;
        const cap = this.adj[ref.from]![ref.index]!.cap;
        if (cap < amount) amount = cap;
        u = ref.from;
      }
      for (let u = sink; parent[u] !== null; ) {
        const ref = parent[u]!;
        const e = this.adj[ref.from]![ref.index]!;
        e.cap -= amount;
        this.adj[u]![e.rev]!.cap += amount;
        u = ref.from;
      }
      sent += amount;
    }

    const reachable = new Array<boolean>(n).fill(false);
    const q = [source];
    reachable[source] = true;
    for (let i = 0; i < q.length; i++) {
      for (const e of this.adj[q[i]!]!) {
        if (e.cap > 0n && !reachable[e.to]) {
          reachable[e.to] = true;
          q.push(e.to);
        }
      }
    }
    return { sent, reachable };
  }
}

function intersect(a: Interval, b: Interval): Interval {
  return { lo: a.lo > b.lo ? a.lo : b.lo, hi: a.hi < b.hi ? a.hi : b.hi };
}

function separation(a: Interval, b: Interval): bigint {
  if (a.hi < b.lo) return b.lo - a.hi;
  if (b.hi < a.lo) return a.lo - b.hi;
  return 0n;
}

function fitAxis(
  axisLabel: "row" | "column",
  targets: Interval[],
  base: bigint[],
  free: bigint[],
  baseTotal: bigint,
  decimals: number,
): { increments: Interval[]; total: Interval } {
  const increments: Interval[] = [];
  let minExtra = 0n;
  let maxExtra = 0n;
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i]!;
    const possible: Interval = { lo: base[i]!, hi: base[i]! + free[i]! };
    const limited = intersect(target, possible);
    if (limited.lo > limited.hi) {
      const gap = separation(target, possible);
      throw new TabRoundCoreError(
        "infeasible",
        `infeasible: ${axisLabel} ${i} target [${formatTicks(target.lo, decimals)}, ${formatTicks(target.hi, decimals)}] is outside reachable range [${formatTicks(possible.lo, decimals)}, ${formatTicks(possible.hi, decimals)}] (deficit=${formatTicks(gap, decimals)}, ${gap} ticks)`,
      );
    }
    const lo = limited.lo - base[i]!;
    const hi = limited.hi - base[i]!;
    increments.push({ lo, hi });
    minExtra += lo;
    maxExtra += hi;
  }
  return {
    increments,
    total: { lo: baseTotal + minExtra, hi: baseTotal + maxExtra },
  };
}

export function verifyValues(
  rawValues: bigint[][],
  outValues: bigint[][],
  options: RoundOptionsInternal,
): SolvedTable {
  const c = validateSpec(rawValues, options);
  const m = c.rows.length;
  const n = c.cols.length;
  if (outValues.length !== m) {
    throw new TabRoundCoreError("verify_failed", "output: row count differs from the input");
  }
  const rowTotals: bigint[] = [];
  const colTotals = new Array<bigint>(n).fill(0n);
  let error = 0n;

  for (let i = 0; i < m; i++) {
    const row = outValues[i]!;
    if (row.length !== n) {
      throw new TabRoundCoreError(
        "verify_failed",
        `output row ${i}: column count differs from the input`,
      );
    }
    let rSum = 0n;
    for (let j = 0; j < n; j++) {
      const raw = rawValues[i]![j]!;
      const val = row[j]!;
      const lo = floorTick(raw);
      if (val !== lo && val !== ceilTick(raw)) {
        throw new TabRoundCoreError(
          "verify_failed",
          `output[${i},${j}]: expected an adjacent grid point`,
        );
      }
      if (options.preserveZero && raw === 0n && val !== 0n) {
        throw new TabRoundCoreError(
          "verify_failed",
          `output[${i},${j}]: zero must be preserved`,
        );
      }
      const locked = c.locks[i]![j];
      if (locked !== null && locked !== undefined) {
        if (val !== locked) {
          throw new TabRoundCoreError(
            "verify_failed",
            `output[${i},${j}]: differs from the locked value`,
          );
        }
      } else {
        const f = fraction(raw);
        error += val === lo ? f : SUB_SCALE - f;
      }
      rSum += val;
      colTotals[j] = colTotals[j]! + val;
    }
    const rAllowed = c.rows[i]!;
    if (rSum < rAllowed.lo || rSum > rAllowed.hi) {
      throw new TabRoundCoreError(
        "verify_failed",
        `output row ${i}: expected ${rAllowed.lo}..${rAllowed.hi}, got ${rSum}`,
      );
    }
    rowTotals.push(rSum);
  }

  for (let j = 0; j < n; j++) {
    const cAllowed = c.cols[j]!;
    if (colTotals[j]! < cAllowed.lo || colTotals[j]! > cAllowed.hi) {
      throw new TabRoundCoreError(
        "verify_failed",
        `output column ${j}: expected ${cAllowed.lo}..${cAllowed.hi}, got ${colTotals[j]}`,
      );
    }
  }
  const total = sumBig(rowTotals);
  if (total !== c.total) {
    throw new TabRoundCoreError(
      "verify_failed",
      `output total: expected ${c.total}, got ${total}`,
    );
  }
  return { values: outValues, rowTotals, colTotals, total, error };
}

export function solveControlledRounding(
  rawValues: bigint[][],
  options: RoundOptionsInternal,
): SolvedTable {
  const constraints = validateSpec(rawValues, options);
  const m = constraints.rows.length;
  const n = constraints.cols.length;
  const rowBase = new Array<bigint>(m).fill(0n);
  const colBase = new Array<bigint>(n).fill(0n);
  const rowFree = new Array<bigint>(m).fill(0n);
  const colFree = new Array<bigint>(n).fill(0n);
  const values: bigint[][] = Array.from({ length: m }, () => new Array<bigint>(n).fill(0n));
  let baseTotal = 0n;

  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      const raw = rawValues[i]![j]!;
      const locked = constraints.locks[i]![j];
      let base: bigint;
      if (locked !== null && locked !== undefined) {
        base = locked;
      } else {
        if (fraction(raw) !== 0n) {
          rowFree[i] = rowFree[i]! + 1n;
          colFree[j] = colFree[j]! + 1n;
        }
        base = floorTick(raw);
      }
      values[i]![j] = base;
      rowBase[i] = rowBase[i]! + base;
      colBase[j] = colBase[j]! + base;
    }
    baseTotal += rowBase[i]!;
  }

  const rows = fitAxis("row", constraints.rows, rowBase, rowFree, baseTotal, options.decimals);
  const cols = fitAxis("column", constraints.cols, colBase, colFree, baseTotal, options.decimals);
  const total = constraints.total;
  const shared = intersect(rows.total, cols.total);
  const allowed =
    shared.lo <= shared.hi
      ? shared
      : total < rows.total.lo || total > rows.total.hi
        ? rows.total
        : cols.total;
  const gap = separation({ lo: total, hi: total }, allowed);
  if (gap > 0n) {
    throw new TabRoundCoreError(
      "infeasible",
      `infeasible: table total ${formatTicks(total, options.decimals)} is outside allowed range [${formatTicks(allowed.lo, options.decimals)}, ${formatTicks(allowed.hi, options.decimals)}] (deficit=${formatTicks(gap, options.decimals)}, ${gap} ticks)`,
    );
  }

  const required = total - baseTotal;
  const source = 0;
  const firstRow = 1;
  const firstCol = firstRow + m;
  const sink = firstCol + n;
  const rowBudget = sink + 1;
  const colBudget = sink + 2;
  const g = new FlowGraph(sink + 3);

  let extraRows = required;
  for (let i = 0; i < m; i++) {
    const r = rows.increments[i]!;
    g.addEdge(source, firstRow + i, r.lo, 0n);
    if (r.hi > r.lo) g.addEdge(rowBudget, firstRow + i, r.hi - r.lo, 0n);
    extraRows -= r.lo;
  }
  if (extraRows > 0n) g.addEdge(source, rowBudget, extraRows, 0n);

  const cellRefs: Array<[number, number, EdgeRef]> = [];
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      const f = fraction(rawValues[i]![j]!);
      if (constraints.locks[i]![j] === null && f !== 0n) {
        const ref = g.addEdge(firstRow + i, firstCol + j, 1n, SUB_SCALE - 2n * f);
        cellRefs.push([i, j, ref]);
      }
    }
  }

  let extraCols = required;
  for (let j = 0; j < n; j++) {
    const c = cols.increments[j]!;
    g.addEdge(firstCol + j, sink, c.lo, 0n);
    if (c.hi > c.lo) g.addEdge(firstCol + j, colBudget, c.hi - c.lo, 0n);
    extraCols -= c.lo;
  }
  if (extraCols > 0n) g.addEdge(colBudget, sink, extraCols, 0n);

  const flow = g.send(source, sink, required);
  if (flow.sent < required) {
    const rRows: number[] = [];
    const rCols: number[] = [];
    for (let i = 0; i < m; i++) if (flow.reachable[firstRow + i]) rRows.push(i);
    for (let j = 0; j < n; j++) if (flow.reachable[firstCol + j]) rCols.push(j);
    const deficit = required - flow.sent;
    throw new TabRoundCoreError(
      "infeasible",
      `infeasible: global constraint cut reachable_rows=[${rRows.join(", ")}], reachable_cols=[${rCols.join(", ")}], deficit=${formatTicks(deficit, options.decimals)} (${deficit} ticks)`,
    );
  }

  for (const [i, j, ref] of cellRefs) {
    values[i]![j] = values[i]![j]! + g.used(ref);
  }
  return verifyValues(rawValues, values, options);
}
