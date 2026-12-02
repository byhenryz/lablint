---
name: lablint
description: >
  Deterministic, privacy-first research pre-submission linter for empirical papers and datasets.
  Powered by pure TypeScript deterministic engines (statcheck, spss, kanon, tabround) via MCP tools or CLI.
  Use whenever the user asks to: (1) check or review statistical p-values / t / F / chi-square / z / r
  consistency in a paper draft, LaTeX, PDF, DOCX, or CSV (论文审稿/自查 p 值/统计验算);
  (2) open, inspect, or export SPSS .sav / .zsav datasets without SPSS or without leaking raw participant rows
  (打开/读取/转换 SPSS sav 文件); (3) audit or anonymize clinical/survey datasets for k-anonymity,
  l-diversity, or t-closeness before open-data sharing or AI analysis (数据脱敏/隐私合规/开源数据);
  or (4) balance rounded 2D summary/percentage tables so rows, columns, and totals sum exactly and export
  publication-ready LaTeX tables (表格四舍五入合计不等于 100%/三线表配平).
---

# LabLint — Executable Research Rigor & Privacy Skill

You are operating with **LabLint**, a deterministic, 100% local research verification suite powered by pure TypeScript engines (`statcheck`, `spss`, `kanon`, `tabround`).

## Non-Negotiable Rules

1. **Never mental-math statistics or rounding tables.**
   - LLMs frequently miscalculate $p$-values, rounding intervals, and 2D table totals.
   - Always delegate statistical verification to `lablint_audit_stats` (or `lablint check-stats`) and 2D table balancing to `lablint_round_table` (or `lablint round-table`).
2. **Never leak confidential participant rows into the LLM context.**
   - When the user points to an SPSS `.sav`/`.zsav` file or a sensitive participant CSV (clinical, psychology, survey, HR, finance):
     - **DO NOT** run `cat`, `head`, or `read_file` on raw participant rows first.
     - Run `lablint_inspect_sav` (returns dictionary + aggregate missingness counts ONLY, 0 raw rows) or `lablint_infer_privacy_schema` + `lablint_anonymize_table` locally on disk first.
     - Only read/analyze the **verified anonymized CSV** after local Mondrian generalization passes compliance.
3. **Report exact deterministic evidence.**
   - Always cite exact `[p_lo, p_hi]` rounding intervals, verdicts (`Consistent`, `ConsistentByRounding`, `Inconsistent`, `DecisionError`, `Incomplete`), `(k, l, t)` metrics, NCP/DM loss, or exact $L_1$ rounding error from LabLint's output. Never fabricate or round away engine diagnostics.

---

## Tool Routing (MCP Preferred, CLI Fallback)

Use the MCP tools if `lablint-mcp-server` is connected; otherwise execute the equivalent local CLI command (`lablint ...` or `npx lablint ...`).

| User Intent | MCP Tool | CLI Equivalent |
| --- | --- | --- |
| Audit paper stats (`.pdf`, `.docx`, `.tex`, `.md`, `.txt`, `.csv`, or pasted prose) | `lablint_audit_stats` | `lablint check-stats <file> [--alpha 0.05] [--one-tailed] [--json]` |
| Privacy-safe SPSS `.sav`/`.zsav` dictionary & missingness check | `lablint_inspect_sav` | `lablint inspect-sav <file.sav> [--json]` |
| Convert `.sav`/`.zsav` locally to CSV + codebook (0 rows to LLM) | `lablint_export_sav_csv` | `lablint export-sav <file.sav> --out <dir>` |
| Auto-infer CSV privacy schema (no hand-written JSON needed) | `lablint_infer_privacy_schema` | `lablint infer-schema <file.csv> [--out schema.json]` |
| Audit CSV for $k$-anonymity / $l$-diversity / $t$-closeness | `lablint_audit_privacy` | `lablint audit-privacy <file.csv> [--k 3] [--distinct-l 2]` |
| Anonymize CSV locally + generate Compliance Certificate | `lablint_anonymize_table` | `lablint anonymize <file.csv> --out <out.csv> --k 3 [--distinct-l 2]` |
| Balance 2D rounded table + export Markdown & LaTeX `tabular` | `lablint_round_table` | `lablint round-table <file.csv> --decimals 2 --preserve-zero [--format latex]` |
| Full folder pre-submission sweep | Combine tools above | `lablint preflight <folder> [--alpha 0.05] [--k 3]` |

---

## Core Workflows

### 1. Pre-Submission Paper Statistical Audit (`statcheck`)
1. Call `lablint_audit_stats` with `file_path` (supports `.pdf`, `.docx`, `.tex`, `.md`, `.txt`, `.csv`) or inline `text`. LaTeX math macros (`\chi^2`, `\textit{p}`, `\le`) are normalized automatically while preserving line numbers.
2. Triage findings by severity:
   - **`DecisionError` (Critical)**: Reported $p$ and feasible `[p_lo, p_hi]` lie on opposite sides of $\alpha$. Stop and flag immediately with line number, snippet, exact `p_point`, and `[p_lo, p_hi]`.
   - **`Inconsistent` (Warning)**: Disjoint intervals on the same side of $\alpha$ (e.g., typo in df, test statistic, or decimal place).
   - **`ConsistentByRounding` (OK — Note)**: Point estimate is slightly outside reported value, but exact decimal-rounding bounds overlap. Explicitly reassure the author this is **not** an error!
   - **`Incomplete`**: Missing df/stat/p or out-of-range value; inspect source line.
3. Offer concrete fixes (e.g., verify whether one-tailed testing was intended, re-check degrees of freedom, or draft a polite peer-review comment).

### 2. Confidential SPSS-to-Analysis Pipeline (`spss` → `kanon`)
1. Call `lablint_inspect_sav` on `<file.sav>` to view variable names, labels, value labels, and `[present, user_missing, system_missing]` counts with **zero raw rows exposed**.
2. If the user needs analysis or open-data release, call `lablint_export_sav_csv` to write `data.csv` and `codebook.md` locally.
3. Call `lablint_infer_privacy_schema` on `data.csv` and confirm column roles (`direct_id`, `numeric_qid`, `categorical_qid`, `categorical_sensitive` / `ordered_numeric`) with the user.
4. Call `lablint_anonymize_table` with `output_path` to produce a verified anonymized CSV + `.certificate.json` (attachable to journal supplementary material / OSF).

### 3. Publication Table Rounding & LaTeX Generation (`tabround`)
1. When a summary or percentage table's rounded cells fail to sum to row/column/grand totals (e.g., `99.98%` or `100.02%`), call `lablint_round_table` with `decimals` (0–4) and `preserve_zero: true`.
2. Present the verified balanced table, exact $L_1$ error, and publication-ready LaTeX `booktabs` snippet.
3. If constraints are `infeasible`, quote the exact min-cut deficit (`reachable_rows`, `reachable_cols`, `deficit`) and propose which explicit total or locked cell to relax.

For detailed multi-step recipes and peer-review templates, read [references/workflows.md](references/workflows.md).
