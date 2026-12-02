import { extractTextFromDocxBytes } from "./docx.js";
import { normalizeLatexForStatCheck, looksLikeLatex } from "./latex.js";

export { extractTextFromDocxBytes, normalizeLatexForStatCheck, looksLikeLatex };

/**
 * Pure-JS local PDF text extractor for Browser (zero external worker CDN fetch).
 */
export async function extractTextFromPdfBytesBrowser(
  bytes: Uint8Array,
): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  // Inline worker disabled for zero-CDN single-origin static deployment
  pdfjs.GlobalWorkerOptions.workerSrc = "";
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  const pages: string[] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let current = "";
    for (const item of content.items) {
      if ("str" in item) {
        current += item.str;
        if ("hasEOL" in item && item.hasEOL) {
          lines.push(current.trim());
          current = "";
        } else if (!current.endsWith(" ")) {
          current += " ";
        }
      }
    }
    if (current.trim()) lines.push(current.trim());
    pages.push(lines.filter(Boolean).join("\n"));
  }
  await doc.destroy();
  return pages.join("\n");
}

export async function extractDocumentTextBrowser(
  fileName: string,
  bytes: Uint8Array,
): Promise<{ text: string; format: "pdf" | "docx" | "tex" | "text" }> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) {
    return { text: await extractTextFromPdfBytesBrowser(bytes), format: "pdf" };
  }
  if (lower.endsWith(".docx")) {
    return { text: extractTextFromDocxBytes(bytes), format: "docx" };
  }
  const text = new TextDecoder("utf-8").decode(bytes);
  if (lower.endsWith(".tex")) {
    return { text, format: "tex" };
  }
  return { text, format: "text" };
}
