# LabLint

**The local-first linter for empirical papers & research datasets.**  
Four zero-dependency **pure TypeScript** deterministic engines (`statcheck` · `spss` · `kanon` · `tabround`) unified into an **Executable AI Agent Skill**, **7-Tool Local MCP Server**, **Zero-Config CLI**, and **Zero-Upload Browser Workbench**.

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/core-100%25%20TypeScript-3178c6.svg)](src/core/)
[![Local-First](https://img.shields.io/badge/privacy-100%25%20local%20%C2%B7%200%20uploads-34d399.svg)](#privacy-boundary-for-ai-workflows)
[![MCP](https://img.shields.io/badge/MCP-7%20local%20tools-a78bfa.svg)](#privacy-boundary-for-ai-workflows)

[**Live Browser Workbench (0 Uploads)**](https://byhenryz.github.io/lablint/) · [**中文文档**](README_CN.md) · [**Agent Skill**](skills/lablint/SKILL.md) · [**PRD**](PRD.md) · [**Architecture**](TECH_DESIGN.md)

---

## Why LabLint?

Researchers using AI coding and writing agents (Claude Code, Codex, Cursor, Antigravity) hit **two critical failure modes**:

1. **Arithmetic Hallucination**: LLMs routinely miscalculate $p$-values, decimal-rounding bounds, and 2D table totals.
2. **Data Confidentiality / IRB Compliance**: Clinical, psychology, and survey datasets (`.sav` / `.csv`) cannot be pasted into cloud LLM prompts or uploaded to online converter sites.

**LabLint solves both at once** with clean, readable, zero-dependency **pure TypeScript** deterministic engines that run identically in **Node.js and Web Browsers** — no R, no Python virtualenvs, no IBM SPSS, no Java GUI, and no cloud uploads:

| Module | Real Research Pain Point | Deterministic Engine & Cross-Validation |
| --- | --- | --- |
| **01. Paper Stat Audit** (`statcheck`) | Catching misreported $t, F, \chi^2, z, r$ and $p$-values (especially $\alpha$-crossing `DecisionError`s) in `.pdf`, `.docx`, `.tex`, `.md`, or `.csv` | Exact decimal rounding-interval arithmetic `[p_lo, p_hi]` + cancellation-free special functions + LaTeX & CJK punctuation normalizer + 1-click peer-review notes; cross-checked against R `statcheck 1.6.1` & `scipy.stats` |
| **02. SPSS Local Reader** (`spss`) | Opening `.sav` / `.zsav` files without paying for IBM SPSS or uploading confidential records | Pure TypeScript `$FL2`/`$FL3` binary parser (little/big-endian, UTF-8, on-demand GBK/GB18030/Big5/Windows codepages, value labels, descriptive stats `Mean ± SD`, missingness); cross-checked against ReadStat & PSPP |
| **03. Privacy Anonymizer** (`kanon`) | Preparing participant tables for AI analysis or open-data release (OSF / Nature / Psych Science) | Deterministic Mondrian $k$-anonymity, distinct/entropy $l$-diversity, $t$-closeness + independent row-by-row verifier + **automatic CSV/TSV schema inference** + cell-by-cell diff view |
| **04. Exact Table Rounding** (`tabround`) | Fixing published percentage/count tables whose rounded rows/columns sum to `99.99%` or `100.01%` | Exact `BigInt` network-flow $L_1$-optimal controlled rounding + Excel/Word/Markdown paste + interactive click-to-lock cells + naive-rounding comparison + **LaTeX `booktabs` export**; verified against Google OR-Tools CP-SAT |

---

## Quick Start (60 Seconds)

### 1. Install as an Executable AI Agent Skill (Claude Code · Codex · Cursor · Agents)

```bash
npx lablint install-skill --target all
```

Or target a single agent (`claude`, `codex`, `cursor`, `agents`):

```bash
npx lablint install-skill --target claude
```

### 2. Connect the Local MCP Server

Add to your Claude Desktop, Claude Code, Cursor, or Codex MCP configuration:

```json
{
  "mcpServers": {
    "lablint": {
      "command": "npx",
      "args": ["-y", "lablint", "mcp"]
    }
  }
}
```

### 3. Run Directly from the CLI

```bash
# Audit statistical consistency in a LaTeX, PDF, DOCX, Markdown, or CSV paper
npx lablint check-stats manuscript.pdf --alpha 0.05

# Inspect SPSS dictionary & missingness counts (0 raw participant rows printed)
npx lablint inspect-sav clinical_survey.sav

# Export SPSS locally to CSV + Markdown codebook
npx lablint export-sav clinical_survey.sav --out ./local_export

# Auto-infer privacy schema, audit risk, and anonymize locally with a Compliance Certificate
npx lablint audit-privacy cohort.csv --k 3 --distinct-l 2
npx lablint anonymize cohort.csv --out cohort_anon.csv --k 3 --distinct-l 2

# Balance a 2D cross-tab table and emit publication-ready LaTeX booktabs
npx lablint round-table crosstab.csv --decimals 2 --preserve-zero --format latex

# One-command pre-submission sweep across an entire study folder
npx lablint preflight ./study-submission --alpha 0.05 --k 3
```

### 4. Zero-Upload Browser Workbench

Open **[https://byhenryz.github.io/lablint/](https://byhenryz.github.io/lablint/)** — drag and drop `.pdf`, `.docx`, `.tex`, `.sav`/`.zsav`, or `.csv` files directly into your browser with **0 network requests**, instant **Load Sample** demos, and a 1-click **EN / 中文** switcher.

---

## Privacy Boundary for AI Workflows

Unlike pure-prompt skills that ask you to paste sensitive tables into chat, LabLint enforces a strict local privacy boundary:

| MCP Tool | Local Computation | Returned to LLM Context |
| --- | --- | --- |
| `lablint_inspect_sav` | Full `.sav`/`.zsav` binary parse on disk | Variable dictionary, value labels, aggregate `[present, user_missing, system_missing]` counts **ONLY (0 raw rows)** |
| `lablint_export_sav_csv` | Writes `data.csv` + `codebook.md` to disk | Local output paths & aggregate counts **ONLY (0 raw rows)** |
| `lablint_infer_privacy_schema` | Scans CSV column distributions locally | Inferred JSON schema & distinct counts **ONLY (0 raw rows)** |
| `lablint_audit_privacy` | Audits `(k, l, t)` locally | Compliance verdict, metrics, NCP/DM loss, violating group keys |
| `lablint_anonymize_table` | Deterministic Mondrian + independent `verify()` | Writes verified anonymized CSV + `.certificate.json` locally |
| `lablint_audit_stats` | Exact rounding-interval $p$-value computation | Structured 5-tier diagnostics & `[p_lo, p_hi]` intervals |
| `lablint_round_table` | Network-flow exact $L_1$ controlled rounding | Verified CSV, Markdown, and LaTeX `booktabs` table |

---

## Architecture

```mermaid
flowchart LR
  subgraph Core["Pure TypeScript Core (src/core/ · Browser + Node Universal)"]
    M1["statcheck: special fns + rounding intervals"]
    M2["spss: $FL2/$FL3 binary parser + strict codecs"]
    M3["kanon: Mondrian k/l/t + independent verifier"]
    M4["tabround: BigInt min-cost flow solver"]
  end

  subgraph Adapters["Adapters & Extractors"]
    U1["Auto Privacy Schema"]
    U2["LaTeX / DOCX / PDF Extractors"]
  end

  subgraph Surfaces["Four Surfaces"]
    S1["Executable Agent Skill"]
    S2["7-Tool Stdio MCP Server"]
    S3["Zero-Config CLI"]
    S4["Zero-Upload Web Workbench"]
  end

  Core --> Adapters --> Surfaces
```

---

## Development & Contributing

Everything is standard, strict **TypeScript** — clone, edit, test, and open a PR in 10 seconds:

```bash
npm install
npm run typecheck
npm test          # Engine unit tests + CLI E2E + real stdio MCP client-server tests
npm run dev:web   # Local Browser Workbench at http://localhost:4173
npm run build     # Production build (dist/ + dist-web/)
```

---

## License

Apache-2.0 © [Henry Z (@byhenryz)](https://github.com/byhenryz). See [LICENSE](LICENSE).
