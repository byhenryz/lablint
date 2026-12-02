/**
 * Pure TypeScript SPSS .sav ($FL2 uncompressed & bytecode) and .zsav ($FL3 zlib)
 * binary reader, dictionary inspector, and CSV/codebook exporter.
 * Works identically in Node.js and Web Browsers with zero uploads.
 */

import { unzlibSync } from "fflate";
import type {
  SavCell,
  SavDictionary,
  SavVariable,
} from "../../engines/types.js";
import {
  canonicalEncoding,
  machineCodeToEncoding,
  strictDecodeSpss,
} from "./codec.js";

export class SpssParseError extends Error {
  code: string;
  offset?: number;
  constructor(code: string, message: string, offset?: number) {
    super(message);
    this.name = "SpssParseError";
    this.code = code;
    this.offset = offset;
  }
}

export interface SpssOptions {
  encoding?: string;
  maxRows?: number;
  maxInputBytes?: number;
  maxInflatedBytes?: number;
}

class BinaryCursor {
  readonly view: DataView;
  readonly bytes: Uint8Array;
  readonly bigEndian: boolean;
  pos: number;

  constructor(bytes: Uint8Array, pos = 0, bigEndian = false) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = pos;
    this.bigEndian = bigEndian;
  }

  private ensure(n: number) {
    if (n < 0 || this.pos + n > this.bytes.length) {
      throw new SpssParseError("Truncated", "Unexpected end of SPSS file", this.pos);
    }
  }

  i32(): number {
    this.ensure(4);
    const v = this.view.getInt32(this.pos, !this.bigEndian);
    this.pos += 4;
    return v;
  }

  u64(): bigint {
    this.ensure(8);
    const v = this.view.getBigUint64(this.pos, !this.bigEndian);
    this.pos += 8;
    return v;
  }

  f64(): number {
    this.ensure(8);
    const v = this.view.getFloat64(this.pos, !this.bigEndian);
    this.pos += 8;
    return v;
  }

  take(n: number): Uint8Array {
    this.ensure(n);
    const slice = this.bytes.subarray(this.pos, this.pos + n);
    this.pos += n;
    return slice;
  }
}

function bytesAscii(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return s;
}

function trimNullAndSpace(s: string): string {
  return s.replace(/^[\x00 ]+|[\x00 ]+$/g, "");
}

function trimEndNullAndSpace(s: string): string {
  return s.replace(/[\x00 ]+$/, "");
}

function u64ToHex(bits: bigint): string {
  return bits.toString(16).padStart(16, "0");
}

function bitsToDouble(bits: bigint): number {
  const buf = new ArrayBuffer(8);
  const v = new DataView(buf);
  v.setBigUint64(0, bits, false);
  return v.getFloat64(0, false);
}

function doubleToBits(val: number): bigint {
  const buf = new ArrayBuffer(8);
  const v = new DataView(buf);
  v.setFloat64(0, val, false);
  return v.getBigUint64(0, false);
}

function rawBytesToBits(bytes: Uint8Array, bigEndian: boolean): bigint {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return v.getBigUint64(0, !bigEndian);
}

function bitsToBytes(bits: bigint, bigEndian: boolean): Uint8Array {
  const out = new Uint8Array(8);
  const v = new DataView(out.buffer);
  v.setBigUint64(0, bits, !bigEndian);
  return out;
}

function paddedEqual(a: Uint8Array, b: Uint8Array): boolean {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = i < a.length ? a[i]! : 0x20;
    const y = i < b.length ? b[i]! : 0x20;
    if (x !== y) return false;
  }
  return true;
}

interface RawVar {
  short: Uint8Array;
  width: number;
  slot: number;
  offset: number;
  print: number;
  write: number;
  label: Uint8Array | null;
  missingCount: number;
  missing: Uint8Array[];
  labels: Array<[Uint8Array, Uint8Array]>;
  slots: number;
}

interface InternalMissingSpec {
  kind: "discrete" | "range" | "range_plus_discrete";
  numValues: Array<{ val: number; endpoint?: "lowest" | "highest" | "finite" }>;
  strValues: Uint8Array[];
}

interface InternalVariable extends SavVariable {
  index: number;
  physicalStart: number;
  physicalSlots: number;
  segments: Array<[number, number]>;
  missingSpec: InternalMissingSpec;
  logicalWidth: number;
}

export interface ParsedDictionary extends SavDictionary {
  byte_order: "big" | "little";
  compression: number;
  bias: number;
  physicalSlots: number;
  dataOffset: number;
  systemMissingBits: bigint;
  lowestBits: bigint;
  highestBits: bigint;
  effectiveEncoding: string;
  internalVariables: InternalVariable[];
}

function detectHeaderOrder(input: Uint8Array): boolean {
  if (input.length < 4) {
    throw new SpssParseError("Truncated", "Missing SAV magic", 0);
  }
  const magic = bytesAscii(input.subarray(0, 4));
  if (magic !== "$FL2" && magic !== "$FL3") {
    if (input.length >= 17 && bytesAscii(input.subarray(8, 17)) === "ENCRYPTED") {
      throw new SpssParseError(
        "UnsupportedEncryptedFile",
        "Password-encrypted SAV files are not decrypted in browser/unwrapped mode",
        0,
      );
    }
    throw new SpssParseError("InvalidMagic", "Expected $FL2 or $FL3 SPSS system file", 0);
  }
  if (input.length < 176) {
    throw new SpssParseError("Truncated", "Incomplete 176-byte SAV header", input.length);
  }
  const layout = new BinaryCursor(input, 64, false).i32();
  if (layout === 0x02000000 || layout === 0x03000000) return true;
  if (layout !== 2 && layout !== 3) {
    throw new SpssParseError("UnsupportedLayout", "Unknown SAV layout code", 64);
  }
  return false;
}

function formatCodeString(raw: number): string {
  const fmtType = (raw >>> 16) & 0xff;
  const width = (raw >>> 8) & 0xff;
  const decimals = raw & 0xff;
  const names: Record<number, string> = {
    1: "A",
    5: "F",
    20: "DATE",
    22: "DATETIME",
    38: "EDATE",
    39: "SDATE",
  };
  const prefix = names[fmtType] ?? `FMT${fmtType}`;
  return decimals > 0 ? `${prefix}${width}.${decimals}` : `${prefix}${width}`;
}

function parseTextPairs(
  bytes: Uint8Array,
  dec: (b: Uint8Array) => string,
): Array<[string, string]> {
  const s = dec(bytes);
  const out: Array<[string, string]> = [];
  for (const rawItem of s.split("\t")) {
    const item = trimNullAndSpace(rawItem);
    if (!item) continue;
    const eq = item.indexOf("=");
    if (eq < 0) throw new SpssParseError("InvalidDictionary", "Malformed extension mapping");
    out.push([item.slice(0, eq), trimNullAndSpace(item.slice(eq + 1))]);
  }
  return out;
}

export function parseSavDictionary(
  input: Uint8Array,
  options: SpssOptions = {},
): ParsedDictionary {
  const maxInput = options.maxInputBytes ?? 268_435_456;
  if (input.length > maxInput) {
    throw new SpssParseError("ResourceLimit", "Input exceeds maxInputBytes");
  }
  const bigEndian = detectHeaderOrder(input);
  const magic = bytesAscii(input.subarray(0, 4));
  const c = new BinaryCursor(input, 68, bigEndian);
  const nominalSlots = c.i32();
  const compression = c.i32();
  c.i32(); // weight index
  const declaredCases = c.i32();
  const bias = c.f64();

  if (
    bias !== 100.0 &&
    new BinaryCursor(input, 84, !bigEndian).f64() === 100.0
  ) {
    throw new SpssParseError(
      "UnsupportedFloat",
      "Mixed integer and IEEE-754 byte order is unsupported",
      84,
    );
  }
  if (compression !== 0 && compression !== 1 && compression !== 2) {
    throw new SpssParseError("UnsupportedCompression", "Unknown SAV compression mode", 72);
  }
  if ((magic === "$FL3") !== (compression === 2)) {
    throw new SpssParseError("InvalidCompression", "Magic and compression mode disagree", 72);
  }
  if (!Number.isFinite(bias)) {
    throw new SpssParseError("InvalidCompression", "Compression bias must be finite", 84);
  }

  c.take(9); // creation date
  c.take(8); // creation time
  const fileLabelBytes = c.take(64);
  c.take(3); // padding

  const rawVars: RawVar[] = [];
  const bySlot = new Map<number, RawVar>();
  const extensions: Array<{ subtype: number; size: number; count: number; offset: number; bytes: Uint8Array }> = [];
  let physical = 0;
  let continuation = 0;
  let machineCode: number | null = null;
  let declaredEnc: string | null = null;
  let systemBits = 0xffefffffffffffffn;
  let lowestBits = 0xffeffffffffffffen;
  let highestBits = 0x7fefffffffffffffn;
  let extCases: number | null = null;

  while (true) {
    const offset = c.pos;
    const record = c.i32();
    if (record === 2) {
      const width = c.i32();
      const hasLabel = c.i32();
      const missingCount = c.i32();
      const printFmt = c.i32();
      const writeFmt = c.i32();
      const short = c.take(8);
      if (hasLabel !== 0 && hasLabel !== 1) {
        throw new SpssParseError("InvalidDictionary", "Invalid label flag", offset);
      }
      if (missingCount < -3 || missingCount > 3 || missingCount === -1) {
        throw new SpssParseError("InvalidDictionary", "Invalid missing definition count", offset);
      }
      let label: Uint8Array | null = null;
      if (hasLabel === 1) {
        const n = c.i32();
        if (n < 0) throw new SpssParseError("InvalidLength", "Negative variable label length", offset);
        label = c.take(n);
        c.take((4 - (n % 4)) % 4);
      }
      const missing: Uint8Array[] = [];
      for (let i = 0; i < Math.abs(missingCount); i++) missing.push(c.take(8));

      if (width === -1) {
        if (continuation <= 0 || rawVars.length === 0) {
          throw new SpssParseError("InvalidDictionary", "Unexpected continuation", offset);
        }
        rawVars[rawVars.length - 1]!.slots += 1;
        continuation--;
      } else {
        if (continuation !== 0) {
          throw new SpssParseError("InvalidDictionary", "Missing continuation record", offset);
        }
        if (width < 0 || width > 255) {
          throw new SpssParseError("InvalidDictionary", "Invalid physical variable width", offset);
        }
        const rv: RawVar = {
          short,
          width,
          slot: physical,
          offset,
          print: printFmt,
          write: writeFmt,
          label,
          missingCount,
          missing,
          labels: [],
          slots: 1,
        };
        rawVars.push(rv);
        bySlot.set(physical, rv);
        continuation = width === 0 ? 0 : Math.floor((width + 7) / 8) - 1;
      }
      physical++;
    } else if (record === 3) {
      const n = c.i32();
      if (n < 0) throw new SpssParseError("InvalidLength", "Negative value label count", offset);
      const pairs: Array<[Uint8Array, Uint8Array]> = [];
      for (let i = 0; i < n; i++) {
        const value = c.take(8);
        const len = c.take(1)[0]!;
        const lbl = c.take(len);
        c.take((8 - ((len + 1) % 8)) % 8);
        pairs.push([value, lbl]);
      }
      if (c.i32() !== 4) {
        throw new SpssParseError("InvalidDictionary", "Value labels require association record 4", c.pos - 4);
      }
      const nvars = c.i32();
      for (let i = 0; i < nvars; i++) {
        const slotIdx = c.i32() - 1;
        const rv = bySlot.get(slotIdx);
        if (!rv) {
          throw new SpssParseError("InvalidDictionary", "Label association points outside variable start", offset);
        }
        rv.labels.push(...pairs);
      }
    } else if (record === 6) {
      const n = c.i32();
      if (n < 0) throw new SpssParseError("InvalidLength", "Negative document line count", offset);
      c.take(n * 80);
    } else if (record === 7) {
      const subtype = c.i32();
      const size = c.i32();
      const count = c.i32();
      if (size <= 0 || count < 0) {
        throw new SpssParseError("InvalidLength", "Invalid extension size/count", offset);
      }
      const bytes = c.take(size * count);
      const e = new BinaryCursor(bytes, 0, bigEndian);
      if (subtype === 3 && size === 4 && count === 8) {
        e.i32(); e.i32(); e.i32(); e.i32();
        const floatRep = e.i32();
        e.i32();
        const endian = e.i32();
        machineCode = e.i32();
        if (floatRep !== 1) {
          throw new SpssParseError("UnsupportedFloat", "Non-IEEE754 representation", offset);
        }
        if (endian !== (bigEndian ? 1 : 2)) {
          throw new SpssParseError("InvalidDictionary", "Endianness mismatch in subtype 3", offset);
        }
      } else if (subtype === 4 && size === 8 && count === 3) {
        systemBits = e.u64();
        highestBits = e.u64();
        lowestBits = e.u64();
      } else if (subtype === 16 && size === 8 && count === 2) {
        e.u64(); // version
        const n = e.u64();
        if (n !== 0xffffffffffffffffn) extCases = Number(n);
      } else if (subtype === 20 && size === 1) {
        declaredEnc = trimNullAndSpace(bytesAscii(bytes));
      } else if (subtype === 11 || subtype === 13 || subtype === 14 || subtype === 21 || subtype === 22) {
        extensions.push({ subtype, size, count, offset, bytes });
      }
    } else if (record === 999) {
      if (c.i32() !== 0) {
        throw new SpssParseError("InvalidDictionary", "Invalid dictionary terminator", offset);
      }
      break;
    } else {
      throw new SpssParseError("InvalidDictionary", `Unexpected record type ${record}`, offset);
    }
  }

  if (rawVars.length === 0) {
    throw new SpssParseError("InvalidDictionary", "Dataset contains no variables");
  }

  // Determine effective encoding
  const machineEnc = machineCodeToEncoding(machineCode);
  let effectiveEncoding: string;
  if (options.encoding) {
    effectiveEncoding = canonicalEncoding(options.encoding);
  } else {
    const recEnc = declaredEnc ? canonicalEncoding(declaredEnc) : null;
    if (recEnc === "big5" && machineEnc === "cp950") effectiveEncoding = "big5-cp950";
    else if (recEnc && machineEnc && recEnc !== machineEnc) {
      throw new SpssParseError(
        "EncodingConflict",
        `Encoding mismatch between record 20 (${recEnc}) and machine code (${machineEnc}); pass encoding override`,
      );
    } else {
      effectiveEncoding = recEnc ?? machineEnc ?? "utf-8";
    }
  }

  const dec = (b: Uint8Array): string => strictDecodeSpss(b, effectiveEncoding);

  const longNames = new Map<string, string>();
  const longWidths = new Map<string, number>();
  let displayParams: number[] = [];

  for (const ext of extensions) {
    if (ext.subtype === 13 && ext.size === 1) {
      for (const [k, v] of parseTextPairs(ext.bytes, dec)) {
        longNames.set(k.toUpperCase(), v);
      }
    } else if (ext.subtype === 14 && ext.size === 1) {
      for (const [k, v] of parseTextPairs(ext.bytes, dec)) {
        const w = Number(v);
        if (Number.isInteger(w) && w > 255) longWidths.set(k.toUpperCase(), w);
      }
    } else if (ext.subtype === 11 && ext.size === 4) {
      const e = new BinaryCursor(ext.bytes, 0, bigEndian);
      displayParams = Array.from({ length: ext.count }, () => e.i32());
    }
  }

  const vars: InternalVariable[] = [];
  const stride = displayParams.length === rawVars.length * 3 ? 3 : 2;
  const hasDisplay = displayParams.length > 0;
  const measureNames: Record<number, string> = { 1: "nominal", 2: "ordinal", 3: "scale" };

  for (let i = 0; i < rawVars.length; ) {
    const rv = rawVars[i]!;
    const shortName = trimNullAndSpace(dec(rv.short));
    const key = shortName.toUpperCase();
    const name = longNames.get(key) ?? shortName;
    const logicalWidth = longWidths.get(key) ?? rv.width;
    const nSegments = logicalWidth > 255 ? Math.floor((logicalWidth + 251) / 252) : 1;

    const segments: Array<[number, number]> = [];
    let pSlots = 0;
    for (let j = 0; j < nSegments; j++) {
      const seg = rawVars[i + j]!;
      segments.push([seg.slot, seg.width]);
      pSlots += seg.slots;
    }

    const isNumeric = rv.width === 0;
    const missingSpec: InternalMissingSpec = {
      kind:
        rv.missingCount < 0
          ? rv.missingCount === -3
            ? "range_plus_discrete"
            : "range"
          : "discrete",
      numValues: [],
      strValues: [],
    };
    for (let j = 0; j < rv.missing.length; j++) {
      if (isNumeric) {
        const bits = rawBytesToBits(rv.missing[j]!, bigEndian);
        let endpoint: "lowest" | "highest" | "finite" | undefined;
        if (rv.missingCount < 0 && j < 2) {
          endpoint =
            bits === lowestBits ? "lowest" : bits === highestBits ? "highest" : "finite";
        }
        missingSpec.numValues.push({ val: bitsToDouble(bits), endpoint });
      } else {
        missingSpec.strValues.push(rv.missing[j]!);
      }
    }

    const valueLabels: Array<{ value: string; label: string }> = rv.labels.map(
      ([valBytes, lblBytes]) => ({
        value: isNumeric
          ? String(bitsToDouble(rawBytesToBits(valBytes, bigEndian)))
          : trimEndNullAndSpace(dec(valBytes)),
        label: dec(lblBytes),
      }),
    );

    vars.push({
      index: vars.length,
      name,
      short_name: shortName,
      label: rv.label ? dec(rv.label) : null,
      type: isNumeric ? "numeric" : "string",
      width: logicalWidth,
      logicalWidth,
      measure: hasDisplay ? (measureNames[displayParams[i * stride]!] ?? null) : null,
      print_format: formatCodeString(rv.print),
      write_format: formatCodeString(rv.write),
      value_labels: valueLabels,
      missing_values: missingSpec.kind,
      physicalStart: rv.slot,
      physicalSlots: pSlots,
      segments,
      missingSpec,
    });
    i += nSegments;
  }

  // Apply subtype 21 (long string value labels) & 22 (long string missing values)
  const byName = new Map<string, InternalVariable>();
  for (const v of vars) {
    byName.set(v.name.toUpperCase(), v);
    if (v.short_name) byName.set(v.short_name.toUpperCase(), v);
  }
  for (const ext of extensions) {
    if ((ext.subtype !== 21 && ext.subtype !== 22) || ext.size !== 1) continue;
    const ec = new BinaryCursor(ext.bytes, 0, bigEndian);
    while (ec.pos < ext.bytes.length) {
      const nLen = ec.i32();
      const vName = dec(ec.take(nLen));
      const v = byName.get(vName.toUpperCase());
      if (!v || v.type !== "string") {
        throw new SpssParseError("InvalidDictionary", "Dangling long string extension", ext.offset);
      }
      if (ext.subtype === 21) {
        ec.i32(); // width
        const nLabels = ec.i32();
        const list = (v.value_labels as Array<{ value: string; label: string }>) ?? [];
        for (let k = 0; k < nLabels; k++) {
          const valLen = ec.i32();
          const valStr = dec(ec.take(valLen));
          const lblLen = ec.i32();
          const lblStr = dec(ec.take(lblLen));
          list.push({ value: trimEndNullAndSpace(valStr), label: lblStr });
        }
        v.value_labels = list;
      } else {
        const cnt = ec.take(1)[0]!;
        const w = ec.i32();
        for (let k = 0; k < cnt; k++) {
          v.missingSpec.strValues.push(ec.take(w));
        }
      }
    }
  }

  const declaredRows = extCases !== null ? extCases : declaredCases < 0 ? null : declaredCases;

  return {
    product: trimEndNullAndSpace(dec(input.subarray(4, 64))),
    file_label: trimEndNullAndSpace(dec(fileLabelBytes)),
    encoding: effectiveEncoding,
    byte_order: bigEndian ? "big" : "little",
    compression,
    bias,
    declared_rows: declaredRows,
    actual_rows: null,
    variables: vars,
    physicalSlots: nominalSlots > 0 ? Math.max(nominalSlots, physical) : physical,
    dataOffset: c.pos,
    systemMissingBits: systemBits,
    lowestBits,
    highestBits,
    effectiveEncoding,
    internalVariables: vars,
  };
}

// ---------- ZSAV ($FL3) Block Stream Reader ----------
class ZsavStream {
  private input: Uint8Array;
  private blocks: Array<{ offset: number; compressed: number; inflated: number }>;
  private index = 0;
  private block = new Uint8Array(0);
  private within = 0;

  constructor(input: Uint8Array, dict: ParsedDictionary, maxInflated: number) {
    const be = dict.byte_order === "big";
    const c = new BinaryCursor(input, dict.dataOffset, be);
    const base = Number(c.u64());
    const trailer = Number(c.u64());
    const length = Number(c.u64());
    if (
      base !== dict.dataOffset ||
      trailer < c.pos ||
      length < 24 ||
      (length - 24) % 24 !== 0 ||
      length !== input.length - trailer
    ) {
      throw new SpssParseError("InvalidCompression", "Inconsistent ZSAV header/trailer", dict.dataOffset);
    }
    const count = (length - 24) / 24;
    const t = new BinaryCursor(input, trailer, be);
    t.u64(); // -bias
    const zero = t.u64();
    const blockSize = t.i32();
    const declaredCount = t.i32();
    if (zero !== 0n || blockSize <= 0 || declaredCount !== count) {
      throw new SpssParseError("InvalidCompression", "Invalid ZSAV trailer fields", trailer);
    }

    const blocks: Array<{ offset: number; compressed: number; inflated: number }> = [];
    let totalInflated = 0;
    for (let i = 0; i < count; i++) {
      t.u64(); // logical offset
      const offset = Number(t.u64());
      const inflated = t.i32();
      const compressed = t.i32();
      if (compressed <= 0 || offset + compressed > trailer || inflated < 0) {
        throw new SpssParseError("InvalidCompression", "Invalid ZSAV block descriptor", trailer);
      }
      totalInflated += inflated;
      if (totalInflated > maxInflated) {
        throw new SpssParseError("ResourceLimit", "ZSAV inflated bytes exceeds limit");
      }
      blocks.push({ offset, compressed, inflated });
    }
    this.input = input;
    this.blocks = blocks;
  }

  atEnd(): boolean {
    while (this.within === this.block.length && this.index < this.blocks.length) {
      const b = this.blocks[this.index++]!;
      const inflated = unzlibSync(this.input.subarray(b.offset, b.offset + b.compressed));
      if (inflated.length !== b.inflated) {
        throw new SpssParseError("InvalidCompression", "Inflated ZSAV size disagrees with directory", b.offset);
      }
      this.block = inflated;
      this.within = 0;
    }
    return this.within === this.block.length;
  }

  take(n: number): Uint8Array {
    const out = new Uint8Array(n);
    let written = 0;
    while (written < n) {
      if (this.atEnd()) {
        throw new SpssParseError("Truncated", "ZSAV bytecode ended inside an element");
      }
      const avail = this.block.length - this.within;
      const takeNow = Math.min(avail, n - written);
      out.set(this.block.subarray(this.within, this.within + takeNow), written);
      written += takeNow;
      this.within += takeNow;
    }
    return out;
  }
}

const EIGHT_SPACES = new Uint8Array([0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0x20]);

class SlotReader {
  private c: BinaryCursor;
  private zsav: ZsavStream | null;
  private compression: number;
  private bias: number;
  private bigEndian: boolean;
  private codes: Uint8Array = new Uint8Array(0);
  private codeIndex = 8;
  private ended = false;
  private sysmisBytes: Uint8Array;

  constructor(input: Uint8Array, dict: ParsedDictionary, maxInflated: number) {
    this.bigEndian = dict.byte_order === "big";
    this.c = new BinaryCursor(input, dict.dataOffset, this.bigEndian);
    this.zsav = dict.compression === 2 ? new ZsavStream(input, dict, maxInflated) : null;
    this.compression = dict.compression;
    this.bias = dict.bias;
    this.sysmisBytes = bitsToBytes(dict.systemMissingBits, this.bigEndian);
  }

  private atEnd(): boolean {
    return this.zsav ? this.zsav.atEnd() : this.c.pos >= this.c.bytes.length;
  }

  private take(n: number): Uint8Array {
    return this.zsav ? this.zsav.take(n) : this.c.take(n);
  }

  next(): [Uint8Array, number] | null {
    if (this.ended) return null;
    if (this.compression === 0) {
      if (this.atEnd()) {
        this.ended = true;
        return null;
      }
      return [this.take(8), 253];
    }
    while (true) {
      if (this.codeIndex === 8) {
        if (this.atEnd()) {
          this.ended = true;
          return null;
        }
        this.codes = this.take(8);
        this.codeIndex = 0;
      }
      const code = this.codes[this.codeIndex++]!;
      if (code === 0) continue;
      if (code === 252) {
        this.ended = true;
        return null;
      }
      if (code === 253) return [this.take(8), 253];
      if (code === 254) return [EIGHT_SPACES, 254];
      if (code === 255) return [this.sysmisBytes, 255];
      return [bitsToBytes(doubleToBits(code - this.bias), this.bigEndian), code];
    }
  }
}

function isUserMissing(v: InternalVariable, numVal: number | null, strBytes: Uint8Array | null): boolean {
  if (v.type === "numeric" && numVal !== null) {
    const spec = v.missingSpec;
    for (let i = 0; i < spec.numValues.length; i++) {
      const m = spec.numValues[i]!;
      if (spec.kind !== "discrete" && i === 0) {
        const lo = m.endpoint === "lowest" ? -Number.MAX_VALUE : m.val;
        const hiSpec = spec.numValues[1]!;
        const hi = hiSpec.endpoint === "highest" ? Number.MAX_VALUE : hiSpec.val;
        if (numVal >= lo && numVal <= hi) return true;
      } else if (spec.kind === "discrete" || i > 1) {
        if (m.val === numVal) return true;
      }
    }
    return false;
  }
  if (v.type === "string" && strBytes !== null) {
    for (const m of v.missingSpec.strValues) {
      if (paddedEqual(strBytes, m)) return true;
    }
  }
  return false;
}

export function scanSavRows(
  input: Uint8Array,
  onRow: (row: SavCell[]) => void,
  options: SpssOptions = {},
): { dictionary: ParsedDictionary; actualRows: number } {
  const dict = parseSavDictionary(input, options);
  const maxRows = options.maxRows ?? 1_000_000;
  const maxInflated = options.maxInflatedBytes ?? 268_435_456;
  const reader = new SlotReader(input, dict, maxInflated);
  const bigEndian = dict.byte_order === "big";
  const sysmisHex = u64ToHex(dict.systemMissingBits);

  let actualRows = 0;
  while (true) {
    const first = reader.next();
    if (!first) break;
    if (actualRows >= maxRows) {
      throw new SpssParseError("ResourceLimit", `Row count exceeds maxRows (${maxRows})`);
    }
    const slots: Array<[Uint8Array, number]> = [first];
    for (let s = 1; s < dict.physicalSlots; s++) {
      const nxt = reader.next();
      if (!nxt) throw new SpssParseError("Truncated", "Data ended in middle of a case");
      slots.push(nxt);
    }

    const row: SavCell[] = [];
    for (const v of dict.internalVariables) {
      if (v.type === "numeric") {
        const [chunk, opcode] = slots[v.physicalStart]!;
        const bits = opcode === 255 ? dict.systemMissingBits : rawBytesToBits(chunk, bigEndian);
        const hex = u64ToHex(bits);
        const isSys = hex === sysmisHex;
        const val = bitsToDouble(bits);
        const missing = isSys
          ? "system"
          : isUserMissing(v, val, null)
            ? "user"
            : "none";
        row.push({
          kind: "numeric",
          missing,
          decimal: isSys ? null : Object.is(val, -0) ? "0" : String(val),
          value: isSys ? null : val,
          raw_hex: hex,
        });
      } else {
        const out = new Uint8Array(v.logicalWidth);
        let pos = 0;
        for (const [segStart, segWidth] of v.segments) {
          const segSlots = Math.floor((segWidth + 7) / 8);
          for (let j = 0; j < segSlots; j++) {
            const [chunk] = slots[segStart + j]!;
            const take = Math.min(8, segWidth - j * 8, v.logicalWidth - pos);
            for (let k = 0; k < take; k++) out[pos++] = chunk[k]!;
          }
        }
        const text = strictDecodeSpss(out, dict.effectiveEncoding);
        row.push({
          kind: "string",
          missing: isUserMissing(v, null, out) ? "user" : "none",
          text,
          value: text,
        });
      }
    }
    onRow(row);
    actualRows++;
  }

  dict.actual_rows = actualRows;
  return { dictionary: dict, actualRows };
}

function escapeCsvCell(s: string): string {
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function formatSavCsvAndCodebook(
  dict: ParsedDictionary,
  rows: SavCell[][],
): { csv: string; codebook: string; metadataJson: string } {
  const header = dict.variables.map((v) => escapeCsvCell(v.name)).join(",");
  const csvLines = [header];
  for (const row of rows) {
    const fields = row.map((cell) => {
      if (cell.kind === "numeric") {
        return cell.missing === "system" ? "" : escapeCsvCell(cell.decimal ?? "");
      }
      return escapeCsvCell((cell.text ?? "").trimEnd());
    });
    csvLines.push(fields.join(","));
  }

  const cbLines = [
    `# SPSS Variable Codebook`,
    "",
    `- **Product**: ${dict.product || "—"}`,
    `- **Encoding / Byte Order**: \`${dict.effectiveEncoding}\` / \`${dict.byte_order}\``,
    `- **Variables**: ${dict.variables.length} · **Rows**: ${rows.length}`,
    "",
    "| # | Name | Type | Width | Label | Print Format | Value Labels |",
    "| ---: | --- | --- | ---: | --- | --- | --- |",
  ];
  dict.variables.forEach((v, idx) => {
    const labelsArr = Array.isArray(v.value_labels) ? v.value_labels : [];
    const preview = labelsArr
      .slice(0, 6)
      .map((x) => `${x.value}=${x.label}`)
      .join("; ");
    cbLines.push(
      `| ${idx + 1} | \`${v.name}\` | ${v.type} | ${v.width ?? 0} | ${(v.label ?? "—").replace(/\|/g, "\\|")} | ${v.print_format ?? "—"} | ${preview.replace(/\|/g, "\\|") || "—"} |`,
    );
  });

  const metadataJson =
    JSON.stringify(
      {
        product: dict.product,
        file_label: dict.file_label,
        encoding: dict.effectiveEncoding,
        byte_order: dict.byte_order,
        compression: dict.compression,
        declared_rows: dict.declared_rows,
        actual_rows: rows.length,
        variables: dict.variables.map((v) => ({
          name: v.name,
          short_name: v.short_name,
          type: v.type,
          width: v.width,
          label: v.label,
          measure: v.measure,
          print_format: v.print_format,
          value_labels: v.value_labels,
        })),
      },
      null,
      2,
    ) + "\n";

  return {
    csv: csvLines.join("\n") + "\n",
    codebook: cbLines.join("\n") + "\n",
    metadataJson,
  };
}
