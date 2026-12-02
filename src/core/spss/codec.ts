import { unzlibSync } from "fflate";

export class SpssCodecError extends Error {
  code: string;
  encoding?: string;
  constructor(code: string, message: string, encoding?: string) {
    super(message);
    this.name = "SpssCodecError";
    this.code = code;
    this.encoding = encoding;
  }
}

export interface GbCodecTables {
  gb18030_two: string;
  cp936: Record<string, number>;
  ranges: Array<[number, number]>;
}

export interface WindowsCodecTables {
  upper_half: Record<string, Array<number | null>>;
}

export interface LocalCodecTables {
  profiles: Record<string, { leads: Record<string, number>; compressed_mapping: string }>;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const decoders: Record<string, TextDecoder> = {};
for (const enc of ["utf-8", "windows-1252", "gbk", "gb18030"]) {
  try {
    decoders[enc] = new TextDecoder(enc, { fatal: true, ignoreBOM: true });
  } catch {
    // Fallback handled at decode time
  }
}

let gbTwoView: DataView | null = null;
let cp936Table: Record<string, number> | null = null;
let gbRanges: Array<[number, number]> | null = null;

let windowsUpperHalf: Record<string, Array<number | null>> | null = null;

let localProfiles: Record<
  string,
  { leads: Record<string, number>; compressed_mapping: string }
> | null = null;
const localMappings = new Map<
  string,
  { leads: Record<string, number>; points: DataView }
>();

const LOCAL_ENCODINGS = new Set(["cp932", "cp949", "cp950", "big5", "big5-cp950"]);
const WINDOWS_TABLE_ENCODINGS = new Set([
  "windows-874",
  "windows-1250",
  "windows-1251",
  "windows-1253",
  "windows-1254",
  "windows-1255",
  "windows-1256",
  "windows-1257",
  "windows-1258",
]);

export function registerGbTables(tables: GbCodecTables): void {
  if (gbTwoView) return;
  const gbTwoBytes = base64ToUint8Array(tables.gb18030_two);
  gbTwoView = new DataView(
    gbTwoBytes.buffer,
    gbTwoBytes.byteOffset,
    gbTwoBytes.byteLength,
  );
  cp936Table = tables.cp936;
  gbRanges = tables.ranges;
}

export function registerWindowsTables(windows: WindowsCodecTables): void {
  if (windowsUpperHalf) return;
  windowsUpperHalf = windows.upper_half;
}

export function registerLocalTables(local: LocalCodecTables): void {
  if (localProfiles) return;
  localProfiles = local.profiles;
}

/**
 * Lazily loads legacy SPSS codepage lookup tables on demand.
 * Modern encodings (utf-8, iso-8859-1, windows-1252) require zero extra tables.
 */
export async function ensureSpssCodecLoaded(encoding?: string): Promise<void> {
  const enc = encoding ? canonicalEncoding(encoding) : "all";
  if (enc === "utf-8" || enc === "iso-8859-1" || enc === "windows-1252") {
    return;
  }

  const jobs: Array<Promise<void>> = [];
  if ((enc === "all" || enc === "gbk" || enc === "gb18030") && !gbTwoView) {
    jobs.push(
      import("./codecs/codec-data.json", { with: { type: "json" } }).then((m) =>
        registerGbTables(m.default as unknown as GbCodecTables),
      ),
    );
  }
  if ((enc === "all" || WINDOWS_TABLE_ENCODINGS.has(enc)) && !windowsUpperHalf) {
    jobs.push(
      import("./codecs/windows-codepages.json", { with: { type: "json" } }).then((m) =>
        registerWindowsTables(m.default as unknown as WindowsCodecTables),
      ),
    );
  }
  if ((enc === "all" || LOCAL_ENCODINGS.has(enc)) && !localProfiles) {
    jobs.push(
      import("./codecs/local-codepages.json", { with: { type: "json" } }).then((m) =>
        registerLocalTables(m.default as unknown as LocalCodecTables),
      ),
    );
  }
  await Promise.all(jobs);
}

function getLocalMapping(encoding: string) {
  if (!localProfiles) {
    throw new SpssCodecError(
      "LegacyCodecNotLoaded",
      `Legacy SPSS codepage '${encoding}' table is not loaded yet.`,
      encoding,
    );
  }
  let cached = localMappings.get(encoding);
  if (!cached) {
    const profile = localProfiles[encoding];
    if (!profile) {
      throw new SpssCodecError("UnsupportedEncodingVariant", `Unsupported encoding: ${encoding}`);
    }
    const raw = unzlibSync(base64ToUint8Array(profile.compressed_mapping));
    cached = {
      leads: profile.leads,
      points: new DataView(raw.buffer, raw.byteOffset, raw.byteLength),
    };
    localMappings.set(encoding, cached);
  }
  return cached;
}

function decodeLocal(bytes: Uint8Array, encoding: string): string {
  const joint = encoding === "big5-cp950";
  const { leads, points } = getLocalMapping(joint ? "cp950" : encoding);
  const comparison = joint ? getLocalMapping("big5") : null;
  const text: string[] = [];

  for (let i = 0; i < bytes.length; ) {
    const first = bytes[i++]!;
    let point = points.getUint16(first * 2, true);
    if (point === 0xffff) {
      const offset = leads[String(first)];
      if (offset === undefined || i === bytes.length) {
        throw new SpssCodecError("InvalidEncoding", "Illegal encoding bytes");
      }
      const second = bytes[i++]!;
      point = points.getUint16((offset + second) * 2, true);
      const alternate = comparison?.leads[String(first)];
      if (comparison && alternate !== undefined) {
        const other = comparison.points.getUint16((alternate + second) * 2, true);
        if (other !== point) {
          throw new SpssCodecError(
            "UnsupportedEncodingVariant",
            "Ambiguous or unsupported code page variant",
          );
        }
      } else if (comparison && point !== 0xffff) {
        throw new SpssCodecError(
          "UnsupportedEncodingVariant",
          "Ambiguous or unsupported code page variant",
        );
      }
      if (point === 0xffff) {
        throw new SpssCodecError("InvalidEncoding", "Illegal encoding bytes");
      }
    }
    text.push(String.fromCodePoint(point));
  }
  return text.join("");
}

export function canonicalEncoding(name: string): string {
  const n = name.toLowerCase().trim();
  if (n === "utf-8" || n === "utf8" || n === "65001") return "utf-8";
  if (n === "windows-874" || n === "cp874" || n === "874") return "windows-874";
  const winMatch = /^(?:windows-|cp)?(125[0-8])$/.exec(n);
  if (winMatch) return `windows-${winMatch[1]}`;
  if (n === "gbk" || n === "cp936" || n === "936") return "gbk";
  if (n === "gb18030" || n === "54936") return "gb18030";
  if (n === "cp932" || n === "windows-932" || n === "windows-31j" || n === "932") return "cp932";
  if (n === "cp949" || n === "windows-949" || n === "uhc" || n === "949") return "cp949";
  if (n === "cp950" || n === "windows-950" || n === "950") return "cp950";
  if (n === "big5" || n === "big5-cp950") return n;
  if (n === "iso-8859-1" || n === "iso8859-1" || n === "latin1" || n === "28591") {
    return "iso-8859-1";
  }
  throw new SpssCodecError("UnsupportedEncoding", `Encoding '${name}' is unsupported`);
}

export function machineCodeToEncoding(code: number | null): string | null {
  if (code === null) return null;
  if (code === 65001) return "utf-8";
  if (code === 874) return "windows-874";
  if (code >= 1250 && code <= 1258) return `windows-${code}`;
  if (code === 936) return "gbk";
  if (code === 54936) return "gb18030";
  if (code === 932) return "cp932";
  if (code === 949) return "cp949";
  if (code === 950) return "cp950";
  if (code === 28591) return "iso-8859-1";
  return null;
}

export function strictDecodeSpss(bytes: Uint8Array, encoding: string): string {
  if (encoding === "iso-8859-1") {
    let out = "";
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]!);
    return out;
  }
  if (LOCAL_ENCODINGS.has(encoding)) {
    return decodeLocal(bytes, encoding);
  }
  if (WINDOWS_TABLE_ENCODINGS.has(encoding)) {
    if (!windowsUpperHalf) {
      throw new SpssCodecError(
        "LegacyCodecNotLoaded",
        `Legacy SPSS codepage '${encoding}' table is not loaded yet.`,
        encoding,
      );
    }
    const table = windowsUpperHalf[encoding]!;
    const text: string[] = [];
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i]!;
      const cp = b < 128 ? b : table[b - 128];
      if (cp === null || cp === undefined) {
        throw new SpssCodecError("InvalidEncoding", "Illegal encoding bytes");
      }
      text.push(String.fromCodePoint(cp));
    }
    return text.join("");
  }
  const decoder = decoders[encoding];
  if (!decoder) {
    throw new SpssCodecError("UnsupportedEncodingVariant", `Unsupported encoding: ${encoding}`);
  }
  if (encoding === "utf-8") {
    return decoder.decode(bytes);
  }
  if (encoding === "windows-1252") {
    for (let i = 0; i < bytes.length; i++) {
      const x = bytes[i]!;
      if (x === 0x81 || x === 0x8d || x === 0x8f || x === 0x90 || x === 0x9d) {
        throw new SpssCodecError("InvalidEncoding", "Illegal windows-1252 byte");
      }
    }
    return decoder.decode(bytes);
  }

  if (!gbTwoView || !cp936Table || !gbRanges) {
    throw new SpssCodecError(
      "LegacyCodecNotLoaded",
      `Legacy SPSS codepage '${encoding}' table is not loaded yet.`,
      encoding,
    );
  }

  const out: string[] = [];
  for (let i = 0; i < bytes.length; ) {
    const a = bytes[i++]!;
    if (a < 128) {
      out.push(String.fromCodePoint(a));
      continue;
    }
    if (a === 0x80) {
      throw new SpssCodecError("UnsupportedEncodingVariant", "Ambiguous 0x80 byte");
    }
    if (a < 0x81 || a > 0xfe || i >= bytes.length) {
      throw new SpssCodecError("InvalidEncoding", "Illegal multi-byte sequence");
    }
    const b = bytes[i++]!;
    let expected: number | undefined;
    if (encoding === "gb18030" && b >= 0x30 && b <= 0x39) {
      if (i + 1 >= bytes.length) {
        throw new SpssCodecError("InvalidEncoding", "Truncated GB18030 4-byte sequence");
      }
      const c = bytes[i++]!;
      const d = bytes[i++]!;
      if (c < 0x81 || c > 0xfe || d < 0x30 || d > 0x39) {
        throw new SpssCodecError("InvalidEncoding", "Illegal GB18030 4-byte sequence");
      }
      const pointer = (((a - 0x81) * 10 + (b - 0x30)) * 126 + (c - 0x81)) * 10 + (d - 0x30);
      if ((pointer > 39419 && pointer < 189000) || pointer > 1237575) {
        throw new SpssCodecError("InvalidEncoding", "GB18030 pointer out of range");
      }
      let range = gbRanges[0]!;
      for (const r of gbRanges) {
        if (r[0] > pointer) break;
        range = r;
      }
      expected = range[1] + pointer - range[0];
      const decoded = decoder.decode(Uint8Array.of(a, b, c, d));
      if (decoded !== String.fromCodePoint(expected)) {
        throw new SpssCodecError("UnsupportedEncodingVariant", "GB18030 revision mismatch");
      }
      out.push(decoded);
    } else {
      if (b < 0x40 || b > 0xfe || b === 0x7f) {
        throw new SpssCodecError("InvalidEncoding", "Illegal GBK/GB18030 trailing byte");
      }
      if (encoding === "gbk") {
        expected = cp936Table[String(a * 256 + b)];
        if (expected === undefined) {
          throw new SpssCodecError("InvalidEncoding", "Unmapped CP936 pair");
        }
      } else {
        expected = gbTwoView.getUint32(((a - 0x81) * 191 + (b - 0x40)) * 4, true);
        if (expected === 0xffffffff) {
          throw new SpssCodecError("InvalidEncoding", "Unmapped GB18030 pair");
        }
      }
      const decoded = decoder.decode(Uint8Array.of(a, b));
      if (decoded !== String.fromCodePoint(expected)) {
        throw new SpssCodecError("UnsupportedEncodingVariant", "Codepage mapping mismatch");
      }
      out.push(decoded);
    }
  }
  return out.join("");
}
