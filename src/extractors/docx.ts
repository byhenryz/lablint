import { unzipSync, strFromU8 } from "fflate";

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    );
}

/**
 * Pure-JS universal DOCX text extractor (works identically in Node & Browser).
 * Extracts paragraph and table text from word/document.xml, preserving line breaks.
 */
export function extractTextFromDocxBytes(bytes: Uint8Array): string {
  const files = unzipSync(bytes);
  const docXmlBytes = files["word/document.xml"];
  if (!docXmlBytes) {
    throw new Error(
      "Invalid DOCX archive: missing word/document.xml. Ensure the file is a standard .docx document.",
    );
  }
  const xml = strFromU8(docXmlBytes);

  // Split by Word paragraphs (<w:p ...>...</w:p>) and extract all <w:t> runs + <w:tab/>/<w:br/>
  const paragraphs: string[] = [];
  const pMatches = xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) ?? [];
  for (const p of pMatches) {
    const tokens: string[] = [];
    const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(p)) !== null) {
      if (m[1] !== undefined) {
        tokens.push(decodeXmlEntities(m[1]));
      } else if (m[0].startsWith("<w:tab")) {
        tokens.push("\t");
      } else {
        tokens.push("\n");
      }
    }
    const line = tokens.join("").trim();
    if (line.length > 0) {
      paragraphs.push(line);
    }
  }
  return paragraphs.join("\n");
}
