# LabLint — Product Requirements Document (PRD)

> **Product**: **LabLint** (`byhenryz/lablint`)
> **Tagline**: *The local-first linter for empirical papers & research datasets — pure TypeScript deterministic engines for AI Agents (Skill + MCP + CLI) & zero-upload Browser Workbench.*

## 1. Core Scenarios & Users

1. **AI-Assisted Researchers (95% primary workflow — Claude Code, Codex, Cursor, Antigravity)**
   - Researchers review or write empirical manuscripts (`.tex`, `.md`, `.docx`, `.pdf`) and analyze survey/clinical datasets (`.sav`, `.csv`) inside AI coding/research agents.
   - Two critical blockers exist today:
     1. **Arithmetic hallucination**: LLMs frequently miscalculate $p$-values, rounding intervals, and table marginal sums.
     2. **Confidentiality / IRB compliance**: Sensitive `.sav` and participant CSV files cannot be pasted into cloud LLM prompts or uploaded to online converter websites.
   - **Solution**: Install `LabLint` as an **Executable Agent Skill + MCP Server + CLI**. The agent invokes local deterministic TypeScript engines on local file paths; raw participant rows never enter the LLM prompt until locally anonymized and verified.
2. **Confidential / Non-Coder Researchers (Secondary + Visual Demo Surface)**
   - Researchers who do not want to install SPSS, R, Python, or Java open the static **Local Web Workbench** (`https://byhenryz.github.io/lablint/`), drag in a manuscript, `.sav` file, or table, and inspect/verify/anonymize/round with **0 network requests**.

## 2. v0.1 Scope

- **Four Pure TypeScript Deterministic Engines (`src/core/`)**:
  1. `statcheck`: Exact rounding-interval $p$-value checker (`t`, `F`, `chi2`, `z`, `r`) with 5-tier verdicts (`Consistent`, `ConsistentByRounding`, `Inconsistent`, `DecisionError`, `Incomplete`) + LaTeX math normalizer + local PDF/DOCX/LaTeX/Markdown/CSV extractors.
  2. `spss`: Native pure-TS SPSS `.sav`/`.zsav` dictionary & row reader (`$FL2`/`$FL3`, little/big-endian, long strings, value labels, user/system missingness) running identically in **both Node and Browser**.
  3. `kanon`: Deterministic privacy auditing ($k$-anonymity, distinct/entropy $l$-diversity, $t$-closeness) + Mondrian generalization + independent row-by-row verifier + **automatic CSV privacy schema inference**.
  4. `tabround`: Exact `BigInt` $L_1$-optimal 2D controlled rounding via network flow (`0..4` decimals, `preserve_zero`, locked cells, explicit/auto marginals, min-cut infeasibility diagnosis) + **CSV / Markdown / LaTeX publication table export**.
- **Four Unified Surfaces**: Executable Agent Skill (`skills/lablint/SKILL.md`), 7-tool stdio MCP Server, Zero-Config CLI, and Zero-Upload Browser Workbench.

## 3. Acceptance Criteria

- **R1 (Pure TypeScript Core)**: All 4 engines live in clean, strict TypeScript under `src/core/` with zero `node:*` imports and run identically in Node and Browser.
- **R2 (Statistical Audit + Document Formats)**: `statcheck` accurately flags `DecisionError`, `Inconsistent`, `ConsistentByRounding`, and `Consistent` across APA prose, LaTeX math, `.docx`, `.pdf`, and CSV stat tables (`< 1e-12` parity with reference oracle).
- **R3 (Privacy-Safe SPSS Pipeline)**: `inspectSavPrivacySafe` returns dictionary metadata, value labels, and aggregate missingness counts **without exposing raw participant rows**; supports `$FL2` and `$FL3` ZSAV in Node and Browser.
- **R4 (Auto-Schema + Verifiable Anonymization)**: `inferPrivacySchema` automatically detects direct IDs, numeric/categorical QIDs (incl. 5-digit ZIP prefix hierarchies), and sensitive columns; `anonymizePrivacyCsv` passes independent `verifyPrivacyCsv()`.
- **R5 (Exact Table Balancing + LaTeX Export)**: `roundTableCsv` solves exact $L_1$-optimal controlled rounding, surfaces min-cut diagnostics when infeasible, and exports publication-ready Markdown and LaTeX `booktabs`.
- **R6 (MCP Server & CLI Contract)**: Real stdio MCP client connects to `lablint mcp`, discovers all 7 `lablint_*` tools (`openWorldHint: false`), executes all workflows cleanly, and returns `isError: true` on invalid inputs.
- **R7 (Zero-Upload Web Workbench & Skill Pack)**: Vite static build succeeds cleanly with zero `node:*` leakage; bilingual EN/中文 UI, 1-click samples, `SKILL.md`, and launch kit are complete.
