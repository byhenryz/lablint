import { cpSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const codecsSrc = path.join(rootDir, "src", "core", "spss", "codecs");
const codecsDst = path.join(rootDir, "dist", "core", "spss", "codecs");
mkdirSync(codecsDst, { recursive: true });
cpSync(codecsSrc, codecsDst, { recursive: true });

const cliBin = path.join(rootDir, "dist", "cli", "index.js");
if (existsSync(cliBin)) {
  chmodSync(cliBin, 0o755);
}
console.log("[copy-assets] copied SPSS codepage tables to dist/.");
