# LabLint — Technical & Architecture Design

## 1. Architectural Principle: 100% Pure TypeScript Deterministic Core, Four Surfaces

All four deterministic computation engines live in clean, human-readable, zero-native-dependency **TypeScript** under `src/core/`, running identically in **Node.js (CLI + MCP Server + Agent Skill)** and **Web Browsers (Zero-Upload Workbench)** with zero `node:*` imports:

- **`src/core/`** (Pure TypeScript Core — **zero `node:*` imports**):
  - `src/core/statcheck/`: high-precision cancellation-free special functions (`lnGamma`, `betaIncXY`, `gammaQ`, `erfc`), exact string-based decimal rounding bounds `[x - h, x + h]`, 5-tier open/closed interval classifier, and bounded APA/CSV parsers.
  - `src/core/spss/`: binary `$FL2` (uncompressed/bytecode) & `$FL3` (ZSAV zlib via pure-JS `fflate`) SPSS parser supporting little/big endianness, long names (subtype 13), very long strings (subtype 14), value labels (rec 3/4 + subtype 21), missing semantics (discrete/range/LOWEST/HIGHEST + subtype 22), and strict codepage tables (`UTF-8`, `GBK`, `GB18030`, `Windows-874/1250–1258`, `CP932/949/950/Big5`, `ISO-8859-1`).
  - `src/core/kanon/`: deterministic `k`-anonymity, distinct/entropy `l`-diversity, `t`-closeness auditing, Mondrian generalization (Strict & Relaxed), NCP/DM loss metrics, and independent row-by-row compliance verification.
  - `src/core/tabround/`: exact `BigInt` fixed-point (`SUB_SCALE = 1_000_000n`) Johnson-potential Min-Cost Max-Flow solver for $L_1$-optimal 2D controlled rounding, independent verifier, and min-cut infeasibility diagnostics.
- **`src/engines/`**: high-level ergonomic wrappers adding LaTeX math normalization, automatic CSV privacy schema inference (including 5-digit ZIP prefix hierarchies), and publication-ready Markdown/LaTeX `booktabs` formatters.
- **`src/extractors/`**: local `.tex`, `.docx` (pure-JS `fflate` XML), and `.pdf` (`pdfjs-dist`) document text extractors.
- **`src/mcp/server.ts`**: `@modelcontextprotocol/sdk` stdio server exposing 7 privacy-first `lablint_*` tools with Zod `.strict()` schemas, `openWorldHint: false`, and `CHARACTER_LIMIT = 25_000`.
- **`src/cli/`**: zero-config CLI (`check-stats`, `inspect-sav`, `export-sav`, `infer-schema`, `audit-privacy`, `anonymize`, `round-table`, `preflight`, `mcp`, `install-skill`).
- **`web/`**: Vite static Browser Workbench importing `@lablint/engines` directly — zero backend, zero uploads, deployable straight to GitHub Pages.

## 2. Privacy Boundary Contract (For AI Agent Workflows)

| Tool / Operation | Data Seen by Local Engine | Data Returned to LLM Context |
| --- | --- | --- |
| `lablint_inspect_sav` | Full `.sav`/`.zsav` bytes on local disk | Variable dictionary, value labels, aggregate `[present, user_missing, system_missing]` counts ONLY (**0 raw rows**) |
| `lablint_export_sav_csv` | Full `.sav`/`.zsav` bytes | Local output paths + aggregate counts (**0 raw rows**) |
| `lablint_infer_privacy_schema` | Local CSV columns | Inferred JSON schema + distinct value counts (**0 raw rows**) |
| `lablint_audit_privacy` | Local CSV + schema | Compliance boolean, `actual_k`, `actual_l`, `actual_t`, NCP, DM, violating group keys |
| `lablint_anonymize_table` | Local CSV + schema | Writes verified anonymized CSV + JSON certificate to local `--out` path; returns compliance summary |

## 3. Verification & Cross-Validation

All four pure-TypeScript core engines were cross-validated bit-for-bit against independent reference implementations (R `statcheck 1.6.1` / `scipy.stats`, Google OR-Tools CP-SAT, ReadStat / PSPP, and golden reference fixtures) before finalizing v0.1.
