import { readFile } from "node:fs/promises";
import path from "node:path";
import { extractTextFromDocxBytes } from "./docx.js";
import { extractTextFromPdfBytesNode } from "./pdf.js";
import { looksLikeLatex, normalizeLatexForStatCheck } from "./latex.js";

export {
  extractTextFromDocxBytes,
  extractTextFromPdfBytesNode,
  looksLikeLatex,
  normalizeLatexForStatCheck,
};

export type SupportedDocumentFormat = "pdf" | "docx" | "tex" | "csv" | "text";

export async function extractDocumentFromFile(filePath: string): Promise<{
  text: string;
  format: SupportedDocumentFormat;
}> {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".pdf") {
    const buf = await readFile(filePath);
    return {
      text: await extractTextFromPdfBytesNode(new Uint8Array(buf)),
      format: "pdf",
    };
  }
  if (ext === ".docx") {
    const buf = await readFile(filePath);
    return {
      text: extractTextFromDocxBytes(new Uint8Array(buf)),
      format: "docx",
    };
  }
  const text = await readFile(filePath, "utf-8");
  if (ext === ".tex") return { text, format: "tex" };
  if (ext === ".csv") return { text, format: "csv" };
  return { text, format: "text" };
}
