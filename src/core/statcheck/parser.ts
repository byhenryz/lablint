import { isIntegerDecimal, isPositiveDecimal, parseDecimal } from "./decimal.js";
import type { CompareOp, StatEntry, TailSpec, TestKind } from "./interval.js";

const isWs = (ch: string): boolean => ch === " " || ch === "\t";
const isAsciiAlpha = (ch: string): boolean =>
  (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");
const isAsciiDigit = (ch: string): boolean => ch >= "0" && ch <= "9";
const isWordChar = (ch: string): boolean =>
  isAsciiAlpha(ch) ||
  isAsciiDigit(ch) ||
  ch === "_" ||
  ch === "\u03C7" ||
  ch === "\u03A7" ||
  ch === "\u00B2";

function trimAsciiWs(s: string): string {
  let lo = 0;
  let hi = s.length;
  while (lo < hi && isWs(s[lo]!)) lo++;
  while (hi > lo && isWs(s[hi - 1]!)) hi--;
  return s.slice(lo, hi);
}

function skipWs(chars: string[], pos: number): number {
  let i = pos;
  while (i < chars.length && isWs(chars[i]!)) i++;
  return i;
}

function matchCiLiteral(chars: string[], pos: number, target: string): number | null {
  if (pos + target.length > chars.length) return null;
  for (let i = 0; i < target.length; i++) {
    if (chars[pos + i]!.toLowerCase() !== target[i]) return null;
  }
  return pos + target.length;
}

function matchTestIdent(chars: string[], pos: number): [TestKind, number] | null {
  if (pos > 0 && isWordChar(chars[pos - 1]!)) return null;

  let end = matchCiLiteral(chars, pos, "chi-square");
  if (end !== null && (end === chars.length || !isWordChar(chars[end]!))) {
    return ["chi2", end];
  }
  end = matchCiLiteral(chars, pos, "chi2");
  if (end !== null && (end === chars.length || !isWordChar(chars[end]!))) {
    return ["chi2", end];
  }
  if (
    pos + 2 <= chars.length &&
    (chars[pos] === "\u03C7" || chars[pos] === "\u03A7") &&
    (chars[pos + 1] === "\u00B2" || chars[pos + 1] === "2") &&
    (pos + 2 === chars.length || !isWordChar(chars[pos + 2]!))
  ) {
    return ["chi2", pos + 2];
  }
  end = matchCiLiteral(chars, pos, "x2");
  if (end !== null && (end === chars.length || !isWordChar(chars[end]!))) {
    return ["chi2", end];
  }
  if (pos < chars.length && (pos + 1 === chars.length || !isWordChar(chars[pos + 1]!))) {
    const c = chars[pos]!.toLowerCase();
    if (c === "t") return ["t", pos + 1];
    if (c === "f") return ["F", pos + 1];
    if (c === "z") return ["z", pos + 1];
    if (c === "r") return ["r", pos + 1];
  }
  return null;
}

function matchOneTailedWord(chars: string[], pos: number): number | null {
  if (pos > 0 && isWordChar(chars[pos - 1]!)) return null;
  for (const pat of ["one-tailed", "one-sided"]) {
    const end = matchCiLiteral(chars, pos, pat);
    if (end !== null && (end === chars.length || !isWordChar(chars[end]!))) {
      return end;
    }
  }
  return null;
}

function findPrefixOneTailed(chars: string[], testPos: number, minStart: number): number | null {
  let end = testPos;
  while (end > minStart && isWs(chars[end - 1]!)) end--;
  if (end === testPos) return null;
  for (const pat of ["one-tailed", "one-sided"]) {
    const start = end - pat.length;
    if (start >= minStart && matchOneTailedWord(chars, start) === end) {
      return start;
    }
  }
  return null;
}

function startsAnotherTest(chars: string[], pos: number): boolean {
  let cur = skipWs(chars, pos);
  const afterOt = matchOneTailedWord(chars, cur);
  if (afterOt !== null) cur = skipWs(chars, afterOt);
  const ident = matchTestIdent(chars, cur);
  if (!ident) return false;
  let p = skipWs(chars, ident[1]);
  if (p < chars.length && chars[p] === "(") {
    let depth = 1;
    p++;
    while (p < chars.length && depth > 0) {
      if (chars[p] === "(") depth++;
      else if (chars[p] === ")") depth--;
      p++;
    }
    p = skipWs(chars, p);
  }
  return p < chars.length && chars[p] === "=";
}

function matchSuffixOneTailed(chars: string[], pos: number): number | null {
  const cur = skipWs(chars, pos);
  if (cur >= chars.length) return null;
  if (chars[cur] === "(") {
    const inner = skipWs(chars, cur + 1);
    const afterWord = matchOneTailedWord(chars, inner);
    if (afterWord !== null) {
      const close = skipWs(chars, afterWord);
      if (close < chars.length && chars[close] === ")") return close + 1;
    }
    return null;
  }
  if (chars[cur] === ",") {
    const inner = skipWs(chars, cur + 1);
    const afterWord = matchOneTailedWord(chars, inner);
    if (afterWord !== null && !startsAnotherTest(chars, afterWord)) {
      return afterWord;
    }
  }
  return null;
}

const CJK_DELIM_RE = /[\u3000-\u303F\uFF00-\uFFEF\u2018-\u201F\u4E00-\u9FFF]/;

const isComma = (ch: string): boolean => ch === "," || ch === "\uFF0C";

const isTokenDelim = (ch: string): boolean =>
  isWs(ch) ||
  ch === "," ||
  ch === ";" ||
  ch === ")" ||
  ch === "]" ||
  ch === "(" ||
  ch === "[" ||
  ch === "!" ||
  ch === "?" ||
  CJK_DELIM_RE.test(ch);

function readValueToken(chars: string[], pos: number): [string, number] {
  let end = pos;
  while (end < chars.length) {
    const ch = chars[end]!;
    if (ch === ",") {
      if (
        end > pos &&
        isAsciiDigit(chars[end - 1]!) &&
        end + 1 < chars.length &&
        isAsciiDigit(chars[end + 1]!)
      ) {
        end++;
        continue;
      }
      break;
    }
    if (isTokenDelim(ch)) break;
    if (ch === ".") {
      const nxt = chars[end + 1];
      if (nxt === undefined || isTokenDelim(nxt)) {
        break;
      }
    }
    end++;
  }
  return [chars.slice(pos, end).join(""), end];
}

function isNumericCandidate(tok: string): boolean {
  if (!tok) return false;
  for (let i = 0; i < tok.length; i++) {
    if (isAsciiDigit(tok[i]!)) return true;
  }
  const low = tok.toLowerCase();
  return (
    low === "nan" ||
    low === "inf" ||
    low === "+inf" ||
    low === "-inf" ||
    low === "infinity" ||
    low === "+infinity" ||
    low === "-infinity"
  );
}

function isValidChi2NClause(clause: string): boolean {
  const m = /^[nN]\s*=\s*(.+)$/.exec(trimAsciiWs(clause));
  if (!m) return false;
  const parsed = parseDecimal(trimAsciiWs(m[1]!));
  return parsed.ok && isPositiveDecimal(parsed.value) && isIntegerDecimal(parsed.value);
}

function matchCompareOp(chars: string[], pos: number): [CompareOp, number] | null {
  if (pos >= chars.length) return null;
  const ch = chars[pos]!;
  if (ch === "=") return ["=", pos + 1];
  if (ch === "<") return chars[pos + 1] === "=" ? ["<=", pos + 2] : ["<", pos + 1];
  if (ch === ">") return chars[pos + 1] === "=" ? [">=", pos + 2] : [">", pos + 1];
  if (ch === "\u2264") return ["<=", pos + 1];
  if (ch === "\u2265") return [">=", pos + 1];
  return null;
}

function trySkipNamedNumeric(chars: string[], pos: number): number | null {
  let cur = skipWs(chars, pos);
  const nameStart = cur;
  while (
    cur < chars.length &&
    chars[cur] !== "=" &&
    !isComma(chars[cur]!) &&
    chars[cur] !== ";" &&
    chars[cur] !== ")"
  ) {
    if (
      chars[cur] === "." &&
      (cur + 1 === chars.length || isTokenDelim(chars[cur + 1]!))
    ) {
      return null;
    }
    cur++;
  }
  if (cur >= chars.length || chars[cur] !== "=") return null;
  const name = trimAsciiWs(chars.slice(nameStart, cur).join(""));
  if (!name || name.toLowerCase() === "p") return null;
  const valStart = skipWs(chars, cur + 1);
  const [tok, afterVal] = readValueToken(chars, valStart);
  if (!isNumericCandidate(tok)) return null;
  return afterVal;
}

export function parseApaText(text: string): StatEntry[] {
  const entries: StatEntry[] = [];
  const rawLines = text.split("\n");

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const rawLine = rawLines[lineIdx]!.endsWith("\r")
      ? rawLines[lineIdx]!.slice(0, -1)
      : rawLines[lineIdx]!;
    const chars = Array.from(rawLine);
    const lineNo = lineIdx + 1;
    let pos = 0;
    let lastEnd = 0;

    while (pos < chars.length) {
      const ident = matchTestIdent(chars, pos);
      if (!ident) {
        pos++;
        continue;
      }
      const [kind, afterIdent] = ident;
      let cur = skipWs(chars, afterIdent);
      let hasParens = false;
      let df1Raw: string | null = null;
      let df2Raw: string | null = null;
      let parseError: string | null = null;

      if (cur < chars.length && chars[cur] === "(") {
        let close = cur + 1;
        while (close < chars.length && chars[close] !== ")") close++;
        if (close >= chars.length) {
          pos++;
          continue;
        }
        hasParens = true;
        const inside = trimAsciiWs(chars.slice(cur + 1, close).join(""));
        const parts = inside.split(/[,，]/).map(trimAsciiWs);
        if (kind === "t" || kind === "r") {
          if (parts.length === 1) {
            if (parts[0]) df1Raw = parts[0]!;
          } else {
            parseError = "expected 1 df inside parentheses";
          }
        } else if (kind === "F") {
          if (parts.length === 2) {
            if (parts[0]) df1Raw = parts[0]!;
            if (parts[1]) df2Raw = parts[1]!;
          } else {
            parseError = "expected 2 dfs inside F(...)";
          }
        } else if (kind === "chi2") {
          if (parts.length === 1) {
            if (parts[0]) df1Raw = parts[0]!;
          } else if (parts.length === 2) {
            if (parts[0]) df1Raw = parts[0]!;
            if (!isValidChi2NClause(parts[1]!)) {
              parseError = "invalid N annotation in chi2(...)";
            }
          } else {
            parseError = "too many arguments inside chi2(...)";
          }
        } else {
          parseError = "z-test must not specify degrees of freedom";
        }
        cur = skipWs(chars, close + 1);
      }

      if (cur >= chars.length || chars[cur] !== "=") {
        pos++;
        continue;
      }
      const statStart = skipWs(chars, cur + 1);
      if (startsAnotherTest(chars, statStart)) {
        if (hasParens) {
          let entryStart = pos;
          let localOt = false;
          const hint = findPrefixOneTailed(chars, pos, lastEnd);
          if (hint !== null) {
            entryStart = hint;
            localOt = true;
          }
          entries.push({
            line: lineNo,
            snippet: chars.slice(entryStart, cur + 1).join(""),
            testKind: kind,
            df1Raw,
            df2Raw,
            statRaw: null,
            op: null,
            pRaw: null,
            tail: localOt ? { kind: "local_one_tailed" } : { kind: "default" },
            parseError: "missing statistic before next test",
          });
          lastEnd = cur + 1;
          pos = statStart;
          continue;
        }
        pos++;
        continue;
      }

      const [statTok, afterStat] = readValueToken(chars, statStart);
      if (!isNumericCandidate(statTok)) {
        if (!hasParens || !statTok) {
          pos++;
          continue;
        }
      }

      let entryStart = pos;
      let localOt = false;
      const hint = findPrefixOneTailed(chars, pos, lastEnd);
      if (hint !== null) {
        entryStart = hint;
        localOt = true;
      }

      let scan = afterStat;
      let op: CompareOp | null = null;
      let pRaw: string | null = null;
      let skipped = 0;
      let entryEnd = afterStat;

      while (true) {
        const next = skipWs(chars, scan);
        if (next >= chars.length || !isComma(chars[next]!)) break;
        const afterComma = skipWs(chars, next + 1);
        if (afterComma >= chars.length || startsAnotherTest(chars, afterComma)) break;

        const [candTok, afterCand] = readValueToken(chars, afterComma);
        if (candTok.toLowerCase() === "ns") {
          op = "ns";
          pRaw = null;
          entryEnd = afterCand;
          break;
        }
        const afterNsPrefix = matchCiLiteral(chars, afterComma, "ns");
        if (
          candTok.length > 2 &&
          afterNsPrefix !== null &&
          !isAsciiAlpha(chars[afterNsPrefix]!)
        ) {
          if (parseError === null) parseError = `invalid ns token '${candTok}'`;
          entryEnd = afterCand;
          break;
        }

        if (
          chars[afterComma]!.toLowerCase() === "p" &&
          (afterComma + 1 === chars.length || !isWordChar(chars[afterComma + 1]!))
        ) {
          const opPos = skipWs(chars, afterComma + 1);
          const opMatch = matchCompareOp(chars, opPos);
          if (opMatch) {
            const [parsedOp, afterOp] = opMatch;
            const valPos = skipWs(chars, afterOp);
            if (startsAnotherTest(chars, valPos)) {
              op = parsedOp;
              if (parseError === null) parseError = "missing p-value before next test";
              entryEnd = afterOp;
              break;
            }
            const [pTok, afterP] = readValueToken(chars, valPos);
            if (parsedOp === "=" && pTok.toLowerCase() === "ns") {
              op = "ns";
              pRaw = null;
              entryEnd = afterP;
              break;
            }
            op = parsedOp;
            if (!pTok) {
              if (parseError === null) parseError = "missing p-value after comparator";
              entryEnd = afterOp;
            } else {
              pRaw = pTok;
              entryEnd = afterP;
            }
            break;
          }
        }

        if (skipped < 2) {
          const afterSkip = trySkipNamedNumeric(chars, afterComma);
          if (afterSkip !== null) {
            skipped++;
            scan = afterSkip;
            continue;
          }
        }
        break;
      }

      if (op === null && parseError === null) {
        parseError = "missing p-value clause";
      } else if (op !== null) {
        const afterHint = matchSuffixOneTailed(chars, entryEnd);
        if (afterHint !== null) {
          localOt = true;
          entryEnd = afterHint;
        }
      }

      entries.push({
        line: lineNo,
        snippet: chars.slice(entryStart, entryEnd).join(""),
        testKind: kind,
        df1Raw,
        df2Raw,
        statRaw: statTok,
        op,
        pRaw,
        tail: localOt ? { kind: "local_one_tailed" } : { kind: "default" },
        parseError,
      });
      lastEnd = entryEnd;
      pos = entryEnd;
    }
  }

  return entries;
}

function parseCsvTestName(s: string): TestKind | null {
  const low = s.toLowerCase();
  if (low === "t") return "t";
  if (low === "f") return "F";
  if (low === "z") return "z";
  if (low === "r") return "r";
  if (
    low === "chi2" ||
    low === "chi-square" ||
    low === "x2" ||
    s === "\u03C7\u00B2" ||
    s === "\u03A7\u00B2" ||
    s === "\u03C72" ||
    s === "\u03A72"
  ) {
    return "chi2";
  }
  return null;
}

function parseCsvOp(s: string): CompareOp | null {
  const low = s.toLowerCase();
  if (low === "=") return "=";
  if (low === "<") return "<";
  if (low === "<=" || low === "\u2264") return "<=";
  if (low === ">") return ">";
  if (low === ">=" || low === "\u2265") return ">=";
  if (low === "ns") return "ns";
  return null;
}

export function parseStatCsv(text: string): StatEntry[] {
  const body = text.startsWith("\uFEFF") ? text.slice(1) : text;
  if (!body) throw new Error("CSV structure error at line 1: empty CSV input: missing header");

  const rawLines = body.split("\n");
  const lineCount = body.endsWith("\n") ? rawLines.length - 1 : rawLines.length;
  if (lineCount === 0) {
    throw new Error("CSV structure error at line 1: empty CSV input: missing header");
  }

  const validateLine = (idx: number): string => {
    const raw = rawLines[idx]!;
    const stripped = idx < rawLines.length - 1 && raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (stripped.includes("\r")) {
      throw new Error(`CSV structure error at line ${idx + 1}: unsupported bare CR line ending`);
    }
    if (stripped.includes('"')) {
      throw new Error(`CSV structure error at line ${idx + 1}: quoted CSV fields are not supported`);
    }
    return stripped;
  };

  const headerLine = validateLine(0);
  if (trimAsciiWs(headerLine) === "") {
    throw new Error("CSV structure error at line 1: missing CSV header");
  }
  const header = headerLine.split(",").map(trimAsciiWs);
  const baseHeader = ["test", "df1", "df2", "stat", "op", "p"];
  const extHeader = [...baseHeader, "one_tailed"];
  const eqArr = (a: string[], b: string[]) =>
    a.length === b.length && a.every((v, i) => v === b[i]);

  let hasTailCol = false;
  if (eqArr(header, baseHeader)) hasTailCol = false;
  else if (eqArr(header, extHeader)) hasTailCol = true;
  else {
    throw new Error(
      "CSV structure error at line 1: invalid CSV header: expected test,df1,df2,stat,op,p[,one_tailed]",
    );
  }
  const expectedCols = hasTailCol ? 7 : 6;

  const entries: StatEntry[] = [];
  for (let i = 1; i < lineCount; i++) {
    const lineNo = i + 1;
    const rawLine = validateLine(i);
    if (trimAsciiWs(rawLine) === "") continue;
    const cols = rawLine.split(",").map(trimAsciiWs);
    if (cols.length !== expectedCols) {
      throw new Error(
        `CSV structure error at line ${lineNo}: expected ${expectedCols} columns, got ${cols.length}`,
      );
    }
    const testKind = parseCsvTestName(cols[0]!);
    const df1Raw = cols[1] || null;
    const df2Raw = cols[2] || null;
    const statRaw = cols[3] || null;
    const op = parseCsvOp(cols[4]!);
    const pRaw = cols[5] || null;
    let parseError: string | null = null;
    if (testKind === null) parseError = `unknown test type '${cols[0]}'`;
    else if (op === null) parseError = `invalid comparison operator '${cols[4]}'`;

    let tail: TailSpec = { kind: "default" };
    if (hasTailCol) {
      const low = cols[6]!.toLowerCase();
      if (low === "true") tail = { kind: "explicit", oneTailed: true };
      else if (low === "false") tail = { kind: "explicit", oneTailed: false };
      else if (low !== "") {
        if (parseError === null) parseError = `invalid one_tailed boolean '${cols[6]}'`;
      }
    }

    entries.push({
      line: lineNo,
      snippet: rawLine,
      testKind,
      df1Raw,
      df2Raw,
      statRaw,
      op,
      pRaw,
      tail,
      parseError,
    });
  }
  return entries;
}
