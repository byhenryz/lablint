# LabLint — Roadmap

| Milestone | Prerequisites | Deliverables | PRD Criteria | Verification | Status |
| --- | --- | --- | --- | --- | --- |
| **M1: Pure TypeScript Core Engines** | Node 20+ | Zero-dependency TS engines under `src/core/{statcheck,spss,kanon,tabround}` with golden oracle cross-validation | R1–R5 | 19/19 golden parity checks (bit-exact / `<1e-12`) | Done |
| **M2: Ergonomic SDK & Extractors** | M1 | LaTeX math normalizer, pure-JS DOCX (`fflate`) & PDF (`pdfjs-dist`) extractors, auto-schema (incl. 5-digit ZIP hierarchy), LaTeX `booktabs` table exporter | R2–R5 | `tests/engines.test.ts` (7/7 pass) | Done |
| **M3: CLI, MCP Server & Agent Skill** | M2 | `lablint` CLI (`check-stats`, `inspect-sav`, `export-sav`, `infer-schema`, `audit-privacy`, `anonymize`, `round-table`, `preflight`, `mcp`, `install-skill`), 7-tool stdio MCP server, `skills/lablint/SKILL.md` | R6, R7 | `tests/cli.test.ts` + `tests/mcp.test.ts` | Done |
| **M4: Zero-Upload Browser Workbench** | M2 | Bilingual EN/中文 + Dark/Light 4-tab local Web UI (`web/`), 1-click samples, `.sav → Anonymizer` handoff, GitHub Pages workflow | R7 | `npm run build:web` + zero `node:*` bundle audit | Done |
| **M5: Docs, CI & Launch Kit** | M3, M4 | `README.md`, `README_CN.md`, CI/Pages workflows, `docs/LAUNCH_KIT_XHS.md` | R7 | Clean `npm run typecheck && npm test && npm run build` | Done |
