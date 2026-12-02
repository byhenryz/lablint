# LabLint Agent & Contributor Guidelines

## Build & Test Commands

```bash
# Typecheck strict TypeScript
npm run typecheck

# Build CLI, MCP server, and library + run unit, CLI E2E, and stdio MCP tests
npm test

# Start local Browser Workbench (http://localhost:4173)
npm run dev:web

# Full production build (dist/ + dist-web/)
npm run build
```

## Architecture Conventions

- **Keep `src/core/` and `src/engines/` strictly browser-safe**: NEVER import `node:*` modules inside `src/core/` or `src/engines/`. Node-specific file I/O belongs in `src/cli/`, `src/mcp/`, or `src/extractors/pdf.ts`.
- **Keep MCP stdout strictly clean**: `src/mcp/server.ts` communicates via JSON-RPC over `stdout`; write diagnostic logs only to `console.error`.
- **Preserve privacy boundaries**: MCP tools inspecting `.sav` or sensitive CSV files must never dump raw participant rows into tool responses unless explicitly passed inline text by the caller.
- **Deterministic core owns all math**: Keep statistical special functions, Mondrian partitioning, SPSS binary decoding, and controlled rounding strictly deterministic and covered by `tests/engines.test.ts`.
