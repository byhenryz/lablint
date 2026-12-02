/**
 * Line-preserving LaTeX normalizer for APA statistical expressions.
 * Turns Overleaf / LaTeX prose such as:
 *   `$t(48) = 2.41, \textit{p} = .019$`
 *   `$\chi^2(2, N = 120) = 9.45, p \le .01$`
 * into clean APA text that LabLint's statcheck engine parses with exact line numbers.
 */
export function looksLikeLatex(text: string): boolean {
  return (
    /\\(documentclass|begin\{|textit|emph|chi\^|leq|geq|le\b|ge\b|mathrm|text\{)/.test(
      text,
    ) || /\$[^$\n]*[tFzrp]\s*\(?[^$\n]*[=<>]/.test(text)
  );
}

export function normalizeLatexForStatCheck(input: string): string {
  const lines = input.split(/\r?\n/);
  const out = lines.map((rawLine) => {
    // Strip unescaped LaTeX comments while keeping line count 1:1
    let line = rawLine.replace(/(^|[^\\])%.*$/, "$1");

    // Common statistical symbols & comparators
    line = line
      .replace(/\\chi\s*\^\s*\{?\s*2\s*\}?/g, "χ²")
      .replace(/\\chi\b/g, "χ")
      .replace(/\\(leqslant|leq|le)\b/g, "<=")
      .replace(/\\(geqslant|geq|ge)\b/g, ">=")
      .replace(/\\times\b/g, "×")
      .replace(/\\minus\b/g, "-")
      .replace(/\\,/g, " ")
      .replace(/\\;/g, " ")
      .replace(/\\:/g, " ")
      .replace(/\\!/g, "")
      .replace(/\\quad\b/g, " ")
      .replace(/\\qquad\b/g, " ")
      .replace(/~/g, " ")
      .replace(/\\left\b/g, "")
      .replace(/\\right\b/g, "");

    // Unwrap formatting macros iteratively (handles nested \textit{\textbf{p}})
    const unwrapRe =
      /\\(?:textit|textbf|emph|mathrm|mathit|mathbf|text|operatorname)\{([^{}]*)\}/g;
    for (let pass = 0; pass < 4; pass++) {
      const next = line.replace(unwrapRe, "$1");
      if (next === line) break;
      line = next;
    }

    // Remove inline/display math delimiters
    line = line
      .replace(/\\\(|\\\)|\\\[|\\\]/g, "")
      .replace(/\$\$/g, "")
      .replace(/\$/g, "");

    // Normalize whitespace around parentheses/equals without breaking APA structure
    line = line.replace(/\s{2,}/g, " ");
    return line;
  });

  return out.join("\n");
}
