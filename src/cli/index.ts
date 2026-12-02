#!/usr/bin/env node
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  anonymizePrivacyCsv,
  auditPrivacyCsv,
  auditStatsCsv,
  auditStatsText,
  exportSavToCsv,
  inferPrivacySchema,
  inspectSavPrivacySafe,
  roundTableCsv,
} from "../engines/index.js";
import type { KanonSchema, TabRoundLock } from "../engines/types.js";
import { extractDocumentFromFile } from "../extractors/index.js";
import {
  formatInferredSchemaMarkdown,
  formatKanonReportMarkdown,
  formatSavInspectMarkdown,
  formatStatCheckMarkdown,
  formatTabRoundMarkdown,
} from "../mcp/formatters.js";
import { startLabLintMcpServer } from "../mcp/server.js";
import { installLabLintSkill, type SkillTarget } from "./install-skill.js";

const VERSION = "0.1.0";

const HELP_TEXT = `LabLint v${VERSION} — Local-first linter for empirical papers & research datasets
Pure TypeScript deterministic engines (statcheck · spss · kanon · tabround).

Usage:
  lablint check-stats <file> [--alpha 0.05] [--one-tailed] [--strict] [--csv] [--json]
  lablint inspect-sav <file.sav> [--encoding utf-8] [--no-counts] [--json]
  lablint export-sav  <file.sav> --out <dir> [--encoding utf-8] [--json]
  lablint infer-schema <file.csv> [--out schema.json] [--json]
  lablint audit-privacy <file.csv> [--schema schema.json] [--k 3] [--distinct-l N] [--entropy-l F] [--t-closeness F] [--max-suppression N] [--json]
  lablint anonymize <file.csv> --out <out.csv> [--schema schema.json] [--k 3] [--distinct-l N] [--entropy-l F] [--t-closeness F] [--max-suppression N] [--relaxed] [--json]
  lablint round-table <file.csv> [--decimals 2] [--preserve-zero] [--row-totals a,b] [--col-totals c,d] [--lock r,c,v] [--format markdown|csv|latex|json] [--out <file>]
  lablint preflight <dir-or-file> [--alpha 0.05] [--k 3] [--json]
  lablint mcp
  lablint install-skill [--target claude|codex|agents|cursor|all]

Exit codes:
  0  Pass / compliant / optimal
  1  Statistical inconsistency, DecisionError, privacy non-compliance, or infeasible rounding
  2  CLI usage, malformed input, or I/O error
`;

interface ParsedArgs {
  positionals: string[];
  flags: Map<string, string[]>;
}

function parseFlags(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string[]>();

  const pushFlag = (k: string, v: string) => {
    const arr = flags.get(k) ?? [];
    arr.push(v);
    flags.set(k, arr);
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx > 0) {
        pushFlag(arg.slice(2, eqIdx), arg.slice(eqIdx + 1));
      } else {
        const name = arg.slice(2);
        const next = argv[i + 1];
        if (
          next !== undefined &&
          !next.startsWith("--") &&
          ![
            "json",
            "strict",
            "one-tailed",
            "csv",
            "no-counts",
            "relaxed",
            "preserve-zero",
            "help",
            "version",
          ].includes(name)
        ) {
          pushFlag(name, next);
          i++;
        } else {
          pushFlag(name, "true");
        }
      }
    } else if (arg === "-h") {
      pushFlag("help", "true");
    } else if (arg === "-v") {
      pushFlag("version", "true");
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function getFlag(flags: Map<string, string[]>, name: string): string | undefined {
  return flags.get(name)?.at(-1);
}

function hasFlag(flags: Map<string, string[]>, name: string): boolean {
  return flags.has(name);
}

function numFlag(flags: Map<string, string[]>, name: string): number | undefined {
  const raw = getFlag(flags, name);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid numeric value for --${name}: '${raw}'`);
  }
  return n;
}

async function loadOptionalSchema(
  csvText: string,
  schemaPath?: string,
): Promise<KanonSchema> {
  if (schemaPath) {
    return JSON.parse(await readFile(path.resolve(schemaPath), "utf-8")) as KanonSchema;
  }
  return inferPrivacySchema(csvText).schema;
}

async function runPreflight(
  targetPath: string,
  alpha: number,
  k: number,
  asJson: boolean,
): Promise<number> {
  const abs = path.resolve(targetPath);
  const st = await stat(abs);
  const files: string[] = [];

  if (st.isFile()) {
    files.push(abs);
  } else {
    const entries = await readdir(abs, { withFileTypes: true });
    for (const e of entries) {
      if (e.isFile() && !e.name.startsWith(".")) {
        files.push(path.join(abs, e.name));
      }
    }
  }

  const statReports: Array<{ file: string; summary: unknown; exit_code: number }> = [];
  const savReports: Array<{ file: string; variables: number; rows: number | null }> = [];
  const privacyReports: Array<{ file: string; compliant: boolean; actual_k: number | null }> = [];
  let hasFindings = false;

  for (const f of files.sort()) {
    const ext = path.extname(f).toLowerCase();
    const base = path.basename(f);
    if ([".txt", ".md", ".tex", ".docx", ".pdf"].includes(ext)) {
      const extracted = await extractDocumentFromFile(f);
      const report = auditStatsText(extracted.text, { alpha });
      if (report.summary.total > 0) {
        statReports.push({ file: base, summary: report.summary, exit_code: report.exit_code });
        if (report.exit_code !== 0) hasFindings = true;
      }
    } else if (ext === ".sav" || ext === ".zsav") {
      const bytes = new Uint8Array(await readFile(f));
      const summary = inspectSavPrivacySafe(bytes, {}, true);
      savReports.push({
        file: base,
        variables: summary.variable_count,
        rows: summary.actual_rows,
      });
    } else if (ext === ".csv") {
      const csvText = await readFile(f, "utf-8");
      try {
        const inferred = inferPrivacySchema(csvText);
        const rep = auditPrivacyCsv(csvText, inferred.schema, { k });
        privacyReports.push({
          file: base,
          compliant: rep.compliant,
          actual_k: rep.actual_k,
        });
        if (!rep.compliant) hasFindings = true;
      } catch {
        // Skip non-tabular or stat-only CSVs silently in folder sweep
      }
    }
  }

  const payload = {
    target: abs,
    files_scanned: files.length,
    stat_audits: statReports,
    spss_files: savReports,
    privacy_audits: privacyReports,
    passed: !hasFindings,
  };

  if (asJson) {
    process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
  } else {
    const lines = [
      `# LabLint Pre-Submission Preflight — ${path.basename(abs)}`,
      "",
      `- **Files scanned**: ${files.length} · **Overall**: ${hasFindings ? "⚠️ Findings detected" : "✅ Clean"}`,
    ];
    if (statReports.length > 0) {
      lines.push("", "## Statistical Checks");
      for (const r of statReports) {
        const s = r.summary as {
          total: number;
          inconsistent: number;
          decision_error: number;
        };
        lines.push(
          `- \`${r.file}\`: ${s.total} tests · ${s.decision_error} DecisionError · ${s.inconsistent} Inconsistent`,
        );
      }
    }
    if (savReports.length > 0) {
      lines.push("", "## SPSS Datasets (Privacy-Safe Dictionary Scan)");
      for (const s of savReports) {
        lines.push(`- \`${s.file}\`: ${s.variables} variables, ${s.rows ?? "?"} rows`);
      }
    }
    if (privacyReports.length > 0) {
      lines.push("", `## Privacy Audits (k = ${k})`);
      for (const p of privacyReports) {
        lines.push(
          `- \`${p.file}\`: ${p.compliant ? "✅ Compliant" : "🚨 Non-compliant"} (actual_k = ${p.actual_k ?? "—"})`,
        );
      }
    }
    process.stdout.write(lines.join("\n") + "\n");
  }
  return hasFindings ? 1 : 0;
}

export async function runCli(argv: string[]): Promise<number> {
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    process.stdout.write(HELP_TEXT);
    return 0;
  }
  if (argv[0] === "-v" || argv[0] === "--version") {
    process.stdout.write(`lablint ${VERSION}\n`);
    return 0;
  }

  const cmd = argv[0]!;
  const { positionals, flags } = parseFlags(argv.slice(1));
  if (hasFlag(flags, "help")) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }

  try {
    switch (cmd) {
      case "mcp": {
        await startLabLintMcpServer();
        return 0;
      }

      case "install-skill": {
        const target = (getFlag(flags, "target") ?? "agents") as SkillTarget;
        if (!["claude", "codex", "agents", "cursor", "all"].includes(target)) {
          throw new Error(
            `Unknown --target '${target}'. Expected claude, codex, agents, cursor, or all.`,
          );
        }
        const res = installLabLintSkill(target);
        for (const item of res.installed) {
          process.stdout.write(
            `[ok] Installed LabLint skill (${item.target}) -> ${item.destination}\n`,
          );
        }
        process.stdout.write(
          `\nOptional MCP config (paste into Claude Desktop / Cursor / Codex MCP config):\n${res.mcpConfigSnippet}\n`,
        );
        return 0;
      }

      case "check-stats": {
        const file = positionals[0];
        if (!file) throw new Error("check-stats requires <file>");
        const alpha = numFlag(flags, "alpha") ?? 0.05;
        const oneTailed = hasFlag(flags, "one-tailed");
        const strict = hasFlag(flags, "strict");
        const extracted = await extractDocumentFromFile(path.resolve(file));
        const useCsv = hasFlag(flags, "csv") || extracted.format === "csv";
        const report = useCsv
          ? auditStatsCsv(extracted.text, { alpha, oneTailed, strict })
          : auditStatsText(extracted.text, { alpha, oneTailed, strict });

        if (hasFlag(flags, "json")) {
          process.stdout.write(JSON.stringify(report, null, 2) + "\n");
        } else {
          process.stdout.write(
            formatStatCheckMarkdown(report, path.basename(file)) + "\n",
          );
        }
        return report.exit_code;
      }

      case "inspect-sav": {
        const file = positionals[0];
        if (!file) throw new Error("inspect-sav requires <file.sav>");
        const bytes = new Uint8Array(await readFile(path.resolve(file)));
        const summary = inspectSavPrivacySafe(
          bytes,
          { encoding: getFlag(flags, "encoding") },
          !hasFlag(flags, "no-counts"),
        );
        if (hasFlag(flags, "json")) {
          process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
        } else {
          process.stdout.write(
            formatSavInspectMarkdown(summary, path.basename(file)) + "\n",
          );
        }
        return 0;
      }

      case "export-sav": {
        const file = positionals[0];
        const outDir = getFlag(flags, "out");
        if (!file || !outDir) {
          throw new Error("export-sav requires <file.sav> --out <dir>");
        }
        const bytes = new Uint8Array(await readFile(path.resolve(file)));
        const exported = exportSavToCsv(bytes, {
          encoding: getFlag(flags, "encoding"),
        });
        const absOut = path.resolve(outDir);
        await mkdir(absOut, { recursive: true });
        await writeFile(path.join(absOut, "data.csv"), exported.csv, "utf-8");
        await writeFile(path.join(absOut, "codebook.md"), exported.codebook, "utf-8");
        await writeFile(path.join(absOut, "metadata.json"), exported.metadataJson, "utf-8");
        const out = {
          out_dir: absOut,
          rows: exported.actualRows,
          variables: exported.dictionary.variables.length,
        };
        if (hasFlag(flags, "json")) {
          process.stdout.write(JSON.stringify(out, null, 2) + "\n");
        } else {
          process.stdout.write(
            `Exported ${out.rows} rows × ${out.variables} variables -> ${absOut}\n`,
          );
        }
        return 0;
      }

      case "infer-schema": {
        const file = positionals[0];
        if (!file) throw new Error("infer-schema requires <file.csv>");
        const csvText = await readFile(path.resolve(file), "utf-8");
        const inferred = inferPrivacySchema(csvText);
        const outPath = getFlag(flags, "out");
        if (outPath) {
          await writeFile(
            path.resolve(outPath),
            JSON.stringify(inferred.schema, null, 2) + "\n",
            "utf-8",
          );
        }
        if (hasFlag(flags, "json")) {
          process.stdout.write(JSON.stringify(inferred, null, 2) + "\n");
        } else {
          process.stdout.write(
            formatInferredSchemaMarkdown(inferred, path.basename(file)) + "\n",
          );
        }
        return 0;
      }

      case "audit-privacy": {
        const file = positionals[0];
        if (!file) throw new Error("audit-privacy requires <file.csv>");
        const csvText = await readFile(path.resolve(file), "utf-8");
        const schema = await loadOptionalSchema(csvText, getFlag(flags, "schema"));
        const report = auditPrivacyCsv(csvText, schema, {
          k: numFlag(flags, "k") ?? 3,
          distinctL: numFlag(flags, "distinct-l"),
          entropyL: numFlag(flags, "entropy-l"),
          tCloseness: numFlag(flags, "t-closeness"),
          maxSuppression: numFlag(flags, "max-suppression") ?? 0,
        });
        if (hasFlag(flags, "json")) {
          process.stdout.write(JSON.stringify(report, null, 2) + "\n");
        } else {
          process.stdout.write(
            formatKanonReportMarkdown(report, `LabLint Privacy Audit — ${path.basename(file)}`) +
              "\n",
          );
        }
        return report.compliant ? 0 : 1;
      }

      case "anonymize": {
        const file = positionals[0];
        const outPath = getFlag(flags, "out");
        if (!file || !outPath) {
          throw new Error("anonymize requires <file.csv> --out <out.csv>");
        }
        const csvText = await readFile(path.resolve(file), "utf-8");
        const schema = await loadOptionalSchema(csvText, getFlag(flags, "schema"));
        const mode = hasFlag(flags, "relaxed") ? "relaxed" : "strict";
        const res = anonymizePrivacyCsv(
          csvText,
          schema,
          {
            k: numFlag(flags, "k") ?? 3,
            distinctL: numFlag(flags, "distinct-l"),
            entropyL: numFlag(flags, "entropy-l"),
            tCloseness: numFlag(flags, "t-closeness"),
            maxSuppression: numFlag(flags, "max-suppression") ?? 0,
          },
          mode,
        );
        const absOut = path.resolve(outPath);
        await mkdir(path.dirname(absOut), { recursive: true });
        await writeFile(absOut, res.csv, "utf-8");
        const certPath = `${absOut}.certificate.json`;
        await writeFile(
          certPath,
          JSON.stringify(
            {
              tool: "lablint",
              version: VERSION,
              verified: res.report.compliant,
              mode,
              target: res.target,
              report: res.report,
              schema: res.schema,
            },
            null,
            2,
          ) + "\n",
          "utf-8",
        );

        if (hasFlag(flags, "json")) {
          process.stdout.write(
            JSON.stringify({ out: absOut, certificate: certPath, report: res.report }, null, 2) +
              "\n",
          );
        } else {
          process.stdout.write(
            formatKanonReportMarkdown(res.report, `LabLint Anonymization (${mode})`, [
              `- **Output CSV**: \`${absOut}\``,
              `- **Certificate**: \`${certPath}\``,
            ]) + "\n",
          );
        }
        return res.report.compliant ? 0 : 1;
      }

      case "round-table": {
        const file = positionals[0];
        if (!file) throw new Error("round-table requires <file.csv>");
        const csvText = await readFile(path.resolve(file), "utf-8");
        const locks: TabRoundLock[] = (flags.get("lock") ?? []).map((item) => {
          const [r, c, v] = item.split(",");
          if (r === undefined || c === undefined || v === undefined) {
            throw new Error(`Invalid --lock '${item}', expected row,col,value`);
          }
          return { row: Number(r), col: Number(c), value: v };
        });
        const res = roundTableCsv(csvText, {
          decimals: numFlag(flags, "decimals") ?? 2,
          preserveZero: hasFlag(flags, "preserve-zero"),
          rowTotals: getFlag(flags, "row-totals")?.split(","),
          colTotals: getFlag(flags, "col-totals")?.split(","),
          locks,
        });
        const fmt = hasFlag(flags, "json")
          ? "json"
          : (getFlag(flags, "format") ?? "markdown");
        let output: string;
        if (fmt === "json") output = JSON.stringify(res, null, 2) + "\n";
        else if (fmt === "csv") output = res.csv;
        else if (fmt === "latex") output = res.latex + "\n";
        else output = formatTabRoundMarkdown(res) + "\n";

        const outPath = getFlag(flags, "out");
        if (outPath) {
          await writeFile(path.resolve(outPath), output, "utf-8");
        } else {
          process.stdout.write(output);
        }
        return 0;
      }

      case "preflight": {
        const target = positionals[0] ?? ".";
        return await runPreflight(
          target,
          numFlag(flags, "alpha") ?? 0.05,
          numFlag(flags, "k") ?? 3,
          hasFlag(flags, "json"),
        );
      }

      default:
        throw new Error(`Unknown command '${cmd}'. Run 'lablint --help'.`);
    }
  } catch (err) {
    const code = (err as { code?: string })?.code;
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`error: ${msg}\n`);
    return code === "infeasible" || code === "unsatisfiable" ? 1 : 2;
  }
}

// Run when invoked directly as CLI binary
const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]).endsWith(path.join("cli", "index.js"));
if (isMain) {
  runCli(process.argv.slice(2)).then((code) => {
    if (code !== 0) process.exit(code);
  });
}
