import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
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
import type { KanonSchema } from "../engines/types.js";
import { extractDocumentFromFile } from "../extractors/index.js";
import {
  formatInferredSchemaMarkdown,
  formatKanonReportMarkdown,
  formatSavInspectMarkdown,
  formatStatCheckMarkdown,
  formatTabRoundMarkdown,
  truncateOutput,
} from "./formatters.js";

const ResponseFormatEnum = z.enum(["markdown", "json"]).default("markdown");

const KanonColumnSchemaZod = z.object({
  name: z.string().min(1),
  role: z.enum([
    "direct_id",
    "numeric_qid",
    "categorical_qid",
    "categorical_sensitive",
    "ordered_numeric",
    "ignore",
  ]),
  decimals: z.number().int().min(0).max(4).optional(),
  parent: z.record(z.string(), z.string().nullable()).optional(),
});

const KanonSchemaZod = z.object({
  columns: z.array(KanonColumnSchemaZod).min(1),
});

function errorResult(message: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: `Error: ${message}` }],
  };
}

function textResult(text: string) {
  return {
    content: [{ type: "text" as const, text }],
  };
}

export function createLabLintMcpServer(): McpServer {
  const server = new McpServer({
    name: "lablint-mcp-server",
    version: "0.1.0",
  });

  // 1. lablint_audit_stats
  server.registerTool(
    "lablint_audit_stats",
    {
      title: "Audit Statistical p-Value Consistency",
      description: `Verify reported statistical test results (t, F, chi2, z, r) against exact rounding-interval p-values using LabLint's deterministic TypeScript engine (zero LLM arithmetic hallucination).

Supports raw APA prose, LaTeX source ($t(48)=2.41, \\textit{p}=.019$), CSV stat tables, or a local file path (.txt, .md, .tex, .docx, .pdf, .csv).
Returns 5-tier verdicts: Consistent, ConsistentByRounding, Inconsistent, DecisionError (crosses alpha significance threshold), and Incomplete.

Provide either 'text' OR 'file_path' (not both).`,
      inputSchema: z
        .object({
          text: z
            .string()
            .min(1)
            .optional()
            .describe("Inline APA prose, LaTeX manuscript excerpt, or CSV table text to audit"),
          file_path: z
            .string()
            .min(1)
            .optional()
            .describe("Absolute or relative local path to a .txt, .md, .tex, .docx, .pdf, or .csv file"),
          mode: z
            .enum(["auto", "prose", "csv"])
            .default("auto")
            .describe("Parsing mode: 'auto' detects CSV vs prose/LaTeX; 'prose' parses APA text; 'csv' parses stat table CSV"),
          alpha: z
            .number()
            .gt(0)
            .lt(1)
            .default(0.05)
            .describe("Significance threshold alpha strictly in (0, 1), default 0.05"),
          one_tailed: z
            .boolean()
            .default(false)
            .describe("Treat reported tests as one-tailed globally (default false)"),
          strict: z
            .boolean()
            .default(false)
            .describe("Flag Incomplete entries as non-zero exit status"),
          response_format: ResponseFormatEnum.describe("Output format: 'markdown' or 'json'"),
        })
        .strict(),
      annotations: {
        title: "Audit Statistical p-Value Consistency",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params) => {
      try {
        if ((!params.text && !params.file_path) || (params.text && params.file_path)) {
          return errorResult(
            "Provide exactly one of 'text' or 'file_path'. Example: { \"file_path\": \"./manuscript.pdf\" }.",
          );
        }
        let content = params.text ?? "";
        let detectedCsv = false;
        let label: string | undefined;

        if (params.file_path) {
          const resolved = path.resolve(params.file_path);
          label = path.basename(resolved);
          const extracted = await extractDocumentFromFile(resolved);
          content = extracted.text;
          detectedCsv = extracted.format === "csv";
        }

        const useCsv =
          params.mode === "csv" || (params.mode === "auto" && detectedCsv);
        const report = useCsv
          ? auditStatsCsv(content, {
              alpha: params.alpha,
              oneTailed: params.one_tailed,
              strict: params.strict,
            })
          : auditStatsText(content, {
              alpha: params.alpha,
              oneTailed: params.one_tailed,
              strict: params.strict,
            });

        if (params.response_format === "json") {
          return textResult(
            truncateOutput(
              JSON.stringify(report, null, 2),
              "Filter to a single manuscript section to reduce JSON output size.",
            ),
          );
        }
        return textResult(formatStatCheckMarkdown(report, label));
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  // 2. lablint_inspect_sav
  server.registerTool(
    "lablint_inspect_sav",
    {
      title: "Privacy-Safe SPSS (.sav/.zsav) Inspector",
      description: `Inspect an SPSS .sav or .zsav binary file 100% locally via LabLint's pure TypeScript binary SPSS parser.

PRIVACY GUARANTEE: Returns ONLY the variable dictionary (names, types, labels, value labels, missing value definitions) and optional aggregate [present, user_missing, system_missing] counts. NEVER leaks individual participant rows into the LLM context.

Use this FIRST whenever a user mentions an SPSS .sav/.zsav dataset.`,
      inputSchema: z
        .object({
          file_path: z
            .string()
            .min(1)
            .describe("Local path to the SPSS .sav or .zsav file"),
          include_missing_counts: z
            .boolean()
            .default(true)
            .describe("Scan rows locally to compute aggregate present/user-missing/system-missing counts (0 raw rows returned)"),
          encoding: z
            .string()
            .min(1)
            .optional()
            .describe("Optional strict character encoding override (e.g., 'utf-8', 'gbk', 'windows-1252')"),
          response_format: ResponseFormatEnum.describe("Output format: 'markdown' or 'json'"),
        })
        .strict(),
      annotations: {
        title: "Privacy-Safe SPSS Inspector",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params) => {
      try {
        const resolved = path.resolve(params.file_path);
        const bytes = new Uint8Array(await readFile(resolved));
        const summary = inspectSavPrivacySafe(
          bytes,
          { encoding: params.encoding },
          params.include_missing_counts,
        );
        if (params.response_format === "json") {
          return textResult(
            truncateOutput(
              JSON.stringify(summary, null, 2),
              "Pass include_missing_counts=false for smaller dictionary output.",
            ),
          );
        }
        return textResult(formatSavInspectMarkdown(summary, path.basename(resolved)));
      } catch (err) {
        return errorResult(
          `${err instanceof Error ? err.message : String(err)}. Check that file_path points to a valid uncompressed, bytecode, or ZSAV SPSS file.`,
        );
      }
    },
  );

  // 3. lablint_export_sav_csv
  server.registerTool(
    "lablint_export_sav_csv",
    {
      title: "Export SPSS (.sav/.zsav) to Local CSV + Codebook",
      description: `Convert a local SPSS .sav or .zsav file into a clean local CSV dataset, Markdown codebook, and JSON metadata bundle on disk without printing raw participant rows into the LLM context.

Chain this with lablint_infer_privacy_schema and lablint_anonymize_table before reading confidential datasets.`,
      inputSchema: z
        .object({
          file_path: z.string().min(1).describe("Local path to input .sav or .zsav file"),
          output_dir: z
            .string()
            .min(1)
            .describe("Local directory where data.csv, codebook.md, and metadata.json will be written"),
          encoding: z
            .string()
            .min(1)
            .optional()
            .describe("Optional character encoding override"),
          response_format: ResponseFormatEnum.describe("Output format: 'markdown' or 'json'"),
        })
        .strict(),
      annotations: {
        title: "Export SPSS to Local CSV",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params) => {
      try {
        const srcPath = path.resolve(params.file_path);
        const outDir = path.resolve(params.output_dir);
        const bytes = new Uint8Array(await readFile(srcPath));
        const exported = exportSavToCsv(bytes, { encoding: params.encoding });

        await mkdir(outDir, { recursive: true });
        const csvPath = path.join(outDir, "data.csv");
        const codebookPath = path.join(outDir, "codebook.md");
        const metaPath = path.join(outDir, "metadata.json");

        await writeFile(csvPath, exported.csv, "utf-8");
        await writeFile(codebookPath, exported.codebook, "utf-8");
        await writeFile(metaPath, exported.metadataJson, "utf-8");

        const payload = {
          source: srcPath,
          csv_path: csvPath,
          codebook_path: codebookPath,
          metadata_path: metaPath,
          variables: exported.dictionary.variables.length,
          actual_rows: exported.actualRows,
        };
        if (params.response_format === "json") {
          return textResult(JSON.stringify(payload, null, 2));
        }
        return textResult(
          [
            `# SPSS Exported Locally (${exported.actualRows} rows × ${exported.dictionary.variables.length} variables)`,
            "",
            "> 🔒 Raw participant rows were written directly to disk and NOT loaded into LLM context.",
            "",
            `- **CSV**: \`${csvPath}\``,
            `- **Codebook**: \`${codebookPath}\``,
            `- **Metadata**: \`${metaPath}\``,
            "",
            "Next step for confidential data: run `lablint_infer_privacy_schema` then `lablint_anonymize_table` on `data.csv`.",
          ].join("\n"),
        );
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  // 4. lablint_infer_privacy_schema
  server.registerTool(
    "lablint_infer_privacy_schema",
    {
      title: "Auto-Infer Privacy Schema from CSV",
      description: `Inspect a CSV dataset locally to automatically infer a valid kanon privacy schema (direct_id, numeric_qid, categorical_qid with hierarchy trees, categorical_sensitive / ordered_numeric, ignore) without exposing individual rows to the LLM.

Provide either 'file_path' (recommended for confidential data) or inline 'csv'.`,
      inputSchema: z
        .object({
          file_path: z.string().min(1).optional().describe("Local path to CSV file"),
          csv: z.string().min(1).optional().describe("Inline CSV content (for non-confidential samples)"),
          response_format: ResponseFormatEnum.describe("Output format: 'markdown' or 'json'"),
        })
        .strict(),
      annotations: {
        title: "Auto-Infer Privacy Schema",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params) => {
      try {
        if ((!params.csv && !params.file_path) || (params.csv && params.file_path)) {
          return errorResult("Provide exactly one of 'file_path' or 'csv'.");
        }
        const label = params.file_path ? path.basename(params.file_path) : undefined;
        const csvText = params.file_path
          ? await readFile(path.resolve(params.file_path), "utf-8")
          : params.csv!;
        const inferred = inferPrivacySchema(csvText);

        if (params.response_format === "json") {
          return textResult(JSON.stringify(inferred, null, 2));
        }
        return textResult(formatInferredSchemaMarkdown(inferred, label));
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  // 5. lablint_audit_privacy
  server.registerTool(
    "lablint_audit_privacy",
    {
      title: "Audit Dataset k-Anonymity / l-Diversity / t-Closeness",
      description: `Deterministically audit a CSV dataset for k-anonymity, distinct/entropy l-diversity, and t-closeness using LabLint's deterministic TypeScript privacy engine.

If 'schema' is omitted, LabLint automatically infers a schema locally first. Never exposes raw sensitive records outside violating equivalence class keys.`,
      inputSchema: z
        .object({
          file_path: z.string().min(1).optional().describe("Local path to CSV file"),
          csv: z.string().min(1).optional().describe("Inline CSV text"),
          schema: KanonSchemaZod.optional().describe("Optional explicit kanon schema; auto-inferred if omitted"),
          k: z.number().int().min(2).default(3).describe("Minimum equivalence class size k (default 3)"),
          distinct_l: z.number().int().min(1).optional().describe("Optional minimum distinct l-diversity"),
          entropy_l: z.number().min(1).optional().describe("Optional minimum entropy l-diversity"),
          t_closeness: z.number().min(0).max(1).optional().describe("Optional maximum t-closeness in [0, 1]"),
          max_suppression: z.number().int().min(0).default(0).describe("Maximum allowed suppressed rows (default 0)"),
          response_format: ResponseFormatEnum.describe("Output format: 'markdown' or 'json'"),
        })
        .strict(),
      annotations: {
        title: "Audit Dataset Privacy",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params) => {
      try {
        if ((!params.csv && !params.file_path) || (params.csv && params.file_path)) {
          return errorResult("Provide exactly one of 'file_path' or 'csv'.");
        }
        const csvText = params.file_path
          ? await readFile(path.resolve(params.file_path), "utf-8")
          : params.csv!;
        const schema: KanonSchema = params.schema ?? inferPrivacySchema(csvText).schema;
        const report = auditPrivacyCsv(csvText, schema, {
          k: params.k,
          distinctL: params.distinct_l,
          entropyL: params.entropy_l,
          tCloseness: params.t_closeness,
          maxSuppression: params.max_suppression,
        });

        if (params.response_format === "json") {
          return textResult(JSON.stringify({ report, schema }, null, 2));
        }
        return textResult(
          formatKanonReportMarkdown(report, "LabLint Privacy Audit Report"),
        );
      } catch (err) {
        return errorResult(
          `${err instanceof Error ? err.message : String(err)}. Tip: Run lablint_infer_privacy_schema first to inspect/adjust column roles.`,
        );
      }
    },
  );

  // 6. lablint_anonymize_table
  server.registerTool(
    "lablint_anonymize_table",
    {
      title: "Anonymize Dataset Locally via Deterministic Mondrian",
      description: `Anonymize a CSV dataset locally using LabLint's deterministic Mondrian engine (Strict or Relaxed) and independently verify compliance against k-anonymity, l-diversity, and t-closeness.

Direct identifiers (direct_id) are stripped automatically. When 'output_path' is provided, writes the anonymized CSV and a verifiable Privacy Compliance Certificate JSON (<output_path>.certificate.json) directly to disk.`,
      inputSchema: z
        .object({
          file_path: z.string().min(1).optional().describe("Local path to raw CSV file"),
          csv: z.string().min(1).optional().describe("Inline CSV content"),
          output_path: z
            .string()
            .min(1)
            .optional()
            .describe("Local output path for anonymized CSV (also writes <output_path>.certificate.json)"),
          schema: KanonSchemaZod.optional().describe("Optional explicit kanon schema; auto-inferred if omitted"),
          k: z.number().int().min(2).default(3).describe("Target k-anonymity (default 3)"),
          distinct_l: z.number().int().min(1).optional().describe("Optional distinct l-diversity target"),
          entropy_l: z.number().min(1).optional().describe("Optional entropy l-diversity target"),
          t_closeness: z.number().min(0).max(1).optional().describe("Optional t-closeness target in [0, 1]"),
          max_suppression: z.number().int().min(0).default(0).describe("Maximum suppressed rows budget (default 0)"),
          mode: z.enum(["strict", "relaxed"]).default("strict").describe("Mondrian split mode: 'strict' or 'relaxed'"),
          response_format: ResponseFormatEnum.describe("Output format: 'markdown' or 'json'"),
        })
        .strict(),
      annotations: {
        title: "Anonymize Dataset Locally",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params) => {
      try {
        if ((!params.csv && !params.file_path) || (params.csv && params.file_path)) {
          return errorResult("Provide exactly one of 'file_path' or 'csv'.");
        }
        const csvText = params.file_path
          ? await readFile(path.resolve(params.file_path), "utf-8")
          : params.csv!;
        const schema: KanonSchema = params.schema ?? inferPrivacySchema(csvText).schema;
        const result = anonymizePrivacyCsv(
          csvText,
          schema,
          {
            k: params.k,
            distinctL: params.distinct_l,
            entropyL: params.entropy_l,
            tCloseness: params.t_closeness,
            maxSuppression: params.max_suppression,
          },
          params.mode,
        );

        let writtenCsv: string | undefined;
        let writtenCert: string | undefined;
        if (params.output_path) {
          writtenCsv = path.resolve(params.output_path);
          writtenCert = `${writtenCsv}.certificate.json`;
          await mkdir(path.dirname(writtenCsv), { recursive: true });
          await writeFile(writtenCsv, result.csv, "utf-8");
          await writeFile(
            writtenCert,
            JSON.stringify(
              {
                tool: "lablint",
                engine: "lablint/kanon (Deterministic Mondrian)",
                verified: result.report.compliant,
                mode: result.mode,
                target: result.target,
                report: result.report,
                schema: result.schema,
              },
              null,
              2,
            ) + "\n",
            "utf-8",
          );
        }

        if (params.response_format === "json") {
          return textResult(
            truncateOutput(
              JSON.stringify(
                {
                  written_csv: writtenCsv,
                  written_certificate: writtenCert,
                  report: result.report,
                  csv: writtenCsv ? undefined : result.csv,
                },
                null,
                2,
              ),
              "Provide output_path to save large anonymized tables to disk.",
            ),
          );
        }

        const extra: string[] = [];
        if (writtenCsv && writtenCert) {
          extra.push(
            `- **Anonymized CSV**: \`${writtenCsv}\``,
            `- **Compliance Certificate**: \`${writtenCert}\``,
          );
        } else {
          extra.push("", "## Anonymized CSV", "```csv", result.csv.trimEnd(), "```");
        }
        return textResult(
          formatKanonReportMarkdown(
            result.report,
            `LabLint Local Anonymization (${params.mode})`,
            extra,
          ),
        );
      } catch (err) {
        return errorResult(
          `${err instanceof Error ? err.message : String(err)}. Tip: Try lowering k/l, enabling max_suppression, or switching mode='relaxed'.`,
        );
      }
    },
  );

  // 7. lablint_round_table
  server.registerTool(
    "lablint_round_table",
    {
      title: "Exact 2D Controlled Table Rounding (+ LaTeX Export)",
      description: `Solve exact L1-optimal controlled rounding for 2D statistical/percentage tables using LabLint's deterministic network-flow solver (verified 30/30 against Google OR-Tools CP-SAT).

Ensures rounded cells sum exactly to row totals, column totals, and grand total (e.g., fixing tables that naively sum to 99.9% or 100.1%), supports 0..4 decimals, zero-cell preservation, locked cells, and returns min-cut infeasibility diagnostics if constraints conflict. Outputs verified CSV, Markdown, and publication-ready LaTeX booktabs tabular.`,
      inputSchema: z
        .object({
          csv: z
            .string()
            .min(1)
            .optional()
            .describe("Inline 2D CSV table (unlabeled numeric grid, or labeled CSV starting with empty top-left cell ',ColA,ColB')"),
          file_path: z.string().min(1).optional().describe("Local path to input 2D CSV table"),
          decimals: z.number().int().min(0).max(4).default(2).describe("Output decimal places (0..4, default 2)"),
          preserve_zero: z.boolean().default(true).describe("Preserve exact zero cells as 0 (default true)"),
          row_totals: z
            .array(z.string())
            .optional()
            .describe("Optional explicit row totals (must be paired with col_totals)"),
          col_totals: z
            .array(z.string())
            .optional()
            .describe("Optional explicit column totals (must be paired with row_totals)"),
          locks: z
            .array(
              z.object({
                row: z.number().int().min(0),
                col: z.number().int().min(0),
                value: z.string(),
              }),
            )
            .optional()
            .describe("Optional locked cells (0-based row, col, adjacent grid value)"),
          response_format: ResponseFormatEnum.describe("Output format: 'markdown' or 'json'"),
        })
        .strict(),
      annotations: {
        title: "Exact 2D Controlled Table Rounding",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params) => {
      try {
        if ((!params.csv && !params.file_path) || (params.csv && params.file_path)) {
          return errorResult("Provide exactly one of 'csv' or 'file_path'.");
        }
        const csvText = params.file_path
          ? await readFile(path.resolve(params.file_path), "utf-8")
          : params.csv!;
        const result = roundTableCsv(csvText, {
          decimals: params.decimals,
          preserveZero: params.preserve_zero,
          rowTotals: params.row_totals,
          colTotals: params.col_totals,
          locks: params.locks,
        });

        if (params.response_format === "json") {
          return textResult(JSON.stringify(result, null, 2));
        }
        return textResult(formatTabRoundMarkdown(result));
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  return server;
}

export async function startLabLintMcpServer(): Promise<void> {
  const server = createLabLintMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("LabLint MCP server running on stdio (100% local deterministic engines)");
}
