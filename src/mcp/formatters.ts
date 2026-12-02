import type {
  InferredSchemaResult,
  KanonReport,
  SavInspectSummary,
  StatCheckReport,
  TabRoundResult,
} from "../engines/types.js";

export const CHARACTER_LIMIT = 25_000;

export function truncateOutput(text: string, hint: string): string {
  if (text.length <= CHARACTER_LIMIT) return text;
  const kept = text.slice(0, CHARACTER_LIMIT - 260);
  return `${kept}\n\n---\n*[Output truncated at ${CHARACTER_LIMIT} chars. ${hint}]*`;
}

function fmtNum(v: number | null, digits = 5): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  if (v === 0) return "0";
  if (Math.abs(v) < 1e-4) return v.toExponential(2);
  return Number(v.toFixed(digits)).toString();
}

export function formatStatCheckMarkdown(
  report: StatCheckReport,
  sourceLabel?: string,
): string {
  const s = report.summary;
  const lines: string[] = [
    `# LabLint Statistical Audit${sourceLabel ? ` — ${sourceLabel}` : ""}`,
    "",
    `- **Engine**: LabLint deterministic rounding-interval \`statcheck\` (alpha = \`${report.alpha}\`, one-tailed = \`${report.one_tailed}\`${report.latex_normalized ? ", LaTeX normalized" : ""})`,
    `- **Summary**: **${s.total}** test(s) found — ✅ ${s.consistent} Consistent · 🟡 ${s.consistent_by_rounding} ConsistentByRounding · ⚠️ ${s.inconsistent} Inconsistent · 🚨 ${s.decision_error} DecisionError · ❓ ${s.incomplete} Incomplete`,
    "",
  ];

  if (report.results.length === 0) {
    lines.push("No APA-formatted statistical tests (`t`, `F`, `chi2`, `z`, `r`) were detected.");
    return lines.join("\n");
  }

  lines.push("| Line | Verdict | Reported Snippet | Exact p_point | Feasible [p_lo, p_hi] | Notes |");
  lines.push("| ---: | --- | --- | ---: | --- | --- |");
  for (const r of report.results) {
    const badge =
      r.verdict === "DecisionError"
        ? "🚨 DecisionError"
        : r.verdict === "Inconsistent"
          ? "⚠️ Inconsistent"
          : r.verdict === "ConsistentByRounding"
            ? "🟡 ConsistentByRounding"
            : r.verdict === "Consistent"
              ? "✅ Consistent"
              : "❓ Incomplete";
    const interval =
      r.p_lo !== null && r.p_hi !== null
        ? `[${fmtNum(r.p_lo)}, ${fmtNum(r.p_hi)}]`
        : "—";
    const snippet = r.snippet.replace(/\|/g, "\\|");
    const reason = (r.reason ?? "").replace(/\|/g, "\\|");
    lines.push(
      `| ${r.line} | ${badge} | \`${snippet}\` | ${fmtNum(r.p_point)} | ${interval} | ${reason} |`,
    );
  }

  return truncateOutput(
    lines.join("\n"),
    "Use response_format='json' or pass a smaller section/file to inspect all entries.",
  );
}

export function formatSavInspectMarkdown(
  summary: SavInspectSummary,
  fileLabel?: string,
): string {
  const d = summary.dictionary;
  const lines: string[] = [
    `# LabLint Privacy-Safe SPSS Inspection${fileLabel ? ` — ${fileLabel}` : ""}`,
    "",
    "> 🔒 **Zero raw participant rows returned to LLM context.** Dictionary and aggregate missingness counts only.",
    "",
    `- **Variables**: ${summary.variable_count}`,
    `- **Rows**: declared = \`${d.declared_rows ?? "unknown"}\`, scanned = \`${summary.actual_rows ?? "not scanned"}\``,
    `- **Encoding / Byte Order**: \`${d.encoding ?? "unknown"}\` / \`${d.byte_order ?? "unknown"}\``,
    `- **Product**: ${d.product ?? "—"}`,
    "",
    "| Variable | Type | Label | Value Labels | Present | User Missing | System Missing |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: |",
  ];

  for (const c of summary.columns) {
    const lbl = c.label.replace(/\|/g, "\\|") || "—";
    lines.push(
      `| \`${c.name}\` | ${c.type} | ${lbl} | ${c.value_label_count} | ${c.present} | ${c.user_missing} | ${c.system_missing} |`,
    );
  }

  return truncateOutput(
    lines.join("\n"),
    "Use response_format='json' or export locally via lablint_export_sav_csv.",
  );
}

export function formatInferredSchemaMarkdown(
  inferred: InferredSchemaResult,
  fileLabel?: string,
): string {
  const lines: string[] = [
    `# LabLint Auto-Inferred Privacy Schema${fileLabel ? ` — ${fileLabel}` : ""}`,
    "",
    `- **Rows scanned locally**: ${inferred.row_count} (0 raw rows exposed)`,
    "",
    "| Column | Inferred Role | Distinct | Missing | Decimals | Rationale |",
    "| --- | --- | ---: | ---: | ---: | --- |",
  ];
  for (const p of inferred.column_profiles) {
    lines.push(
      `| \`${p.name}\` | \`${p.inferred_role}\` | ${p.distinct_count} | ${p.missing_count} | ${p.decimals} | ${p.rationale} |`,
    );
  }
  if (inferred.warnings.length > 0) {
    lines.push("", "## Warnings");
    for (const w of inferred.warnings) lines.push(`- ⚠️ ${w}`);
  }
  lines.push(
    "",
    "## Generated `kanon` Schema JSON",
    "```json",
    JSON.stringify(inferred.schema, null, 2),
    "```",
  );
  return truncateOutput(lines.join("\n"), "Use response_format='json' for compact schema.");
}

export function formatKanonReportMarkdown(
  report: KanonReport,
  title: string,
  extraLines: string[] = [],
): string {
  const status = report.compliant ? "✅ COMPLIANT" : "🚨 NON-COMPLIANT";
  const lines: string[] = [
    `# ${title}`,
    "",
    `- **Verdict**: **${status}**`,
    `- **Actual k-anonymity**: \`${report.actual_k ?? "—"}\``,
    `- **Actual distinct l-diversity**: \`${report.actual_distinct_l ?? "—"}\``,
    `- **Actual entropy l-diversity**: \`${fmtNum(report.actual_entropy_l, 4)}\``,
    `- **Actual t-closeness**: \`${fmtNum(report.actual_t_closeness, 4)}\``,
    `- **Suppressed rows**: \`${report.suppressed}\` (over_budget = \`${report.over_budget}\`)`,
    `- **Information Loss**: NCP = \`${fmtNum(report.ncp, 6)}\`, DM = \`${report.dm}\``,
    ...extraLines,
  ];

  if (report.violations.length > 0) {
    lines.push("", `## Violations (${report.violations.length} equivalence class(es))`);
    for (const v of report.violations.slice(0, 25)) {
      lines.push(
        `- Key \`[${v.key.join(", ")}]\` · rows \`[${v.rows.slice(0, 10).join(", ")}${v.rows.length > 10 ? ", ..." : ""}]\` · failed: \`${v.constraints.join(", ")}\``,
      );
    }
    if (report.violations.length > 25) {
      lines.push(`- *... and ${report.violations.length - 25} more violating class(es)*`);
    }
  }

  return truncateOutput(lines.join("\n"), "Use response_format='json' for full report.");
}

export function formatTabRoundMarkdown(result: TabRoundResult): string {
  const lines: string[] = [
    "# LabLint Exact 2D Controlled Rounding",
    "",
    `- **Status**: ${result.verified ? "✅ Independently Verified Optimal" : "⚠️ Unverified"} (${result.rows}×${result.cols}, decimals = \`${result.decimals}\`)`,
    `- **Grand Total**: \`${result.total}\` · **Exact L1 Error**: \`${result.l1_error}\` (raw units: \`${result.raw_error}\`)`,
    "",
    "## Balanced Table (Markdown)",
    result.markdown,
    "",
    "## Publication-Ready LaTeX (`booktabs`)",
    "```latex",
    result.latex,
    "```",
    "",
    "## Rounded CSV",
    "```csv",
    result.csv.trimEnd(),
    "```",
  ];
  return truncateOutput(lines.join("\n"), "Use response_format='json' for compact payload.");
}
