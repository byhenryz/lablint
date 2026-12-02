/**
 * Pure-JS local PDF text extractor for Node.js using Mozilla pdfjs-dist.
 * Runs 100% locally with zero network calls.
 */
export async function extractTextFromPdfBytesNode(
  bytes: Uint8Array,
): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  const pageTexts: string[] = [];

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = "";

    for (const item of content.items) {
      if ("str" in item) {
        currentLine += item.str;
        if ("hasEOL" in item && item.hasEOL) {
          lines.push(currentLine.trim());
          currentLine = "";
        } else if (!currentLine.endsWith(" ")) {
          currentLine += " ";
        }
      }
    }
    if (currentLine.trim()) {
      lines.push(currentLine.trim());
    }
    pageTexts.push(lines.filter(Boolean).join("\n"));
  }

  await doc.destroy();
  return pageTexts.join("\n");
}
