import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  getSampleSavBytes,
  SAMPLE_CROSSTAB_CSV,
  SAMPLE_MEDICAL_CSV,
  SAMPLE_PAPER_PROSE,
} from "../dist/samples/index.js";

const CLI = path.resolve("dist/cli/index.js");

describe("LabLint MCP Server Stdio Integration", () => {
  it("registers all 7 local tools and executes every research workflow over JSON-RPC stdio", async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "lablint-mcp-test-"));
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI, "mcp"],
      stderr: "pipe",
    });
    const client = new Client({
      name: "lablint-test-client",
      version: "0.1.0",
    });

    try {
      await client.connect(transport);

      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name).sort();
      assert.deepEqual(names, [
        "lablint_anonymize_table",
        "lablint_audit_privacy",
        "lablint_audit_stats",
        "lablint_export_sav_csv",
        "lablint_infer_privacy_schema",
        "lablint_inspect_sav",
        "lablint_round_table",
      ]);
      for (const t of tools) {
        assert.equal(t.annotations?.openWorldHint, false, `${t.name} must be local-only`);
      }

      // Write temp confidential fixtures on disk
      const savPath = path.join(tmp, "clinical.sav");
      const csvPath = path.join(tmp, "cohort.csv");
      writeFileSync(savPath, getSampleSavBytes());
      writeFileSync(csvPath, SAMPLE_MEDICAL_CSV, "utf-8");

      // 1. lablint_audit_stats
      const statCall = await client.callTool({
        name: "lablint_audit_stats",
        arguments: { text: SAMPLE_PAPER_PROSE, response_format: "json" },
      });
      assert.ok(!statCall.isError);
      const statText = (statCall.content as Array<{ text: string }>)[0]!.text;
      const statData = JSON.parse(statText);
      assert.ok(statData.summary.decision_error >= 1);

      // 2. lablint_inspect_sav (privacy-safe: zero raw participant text)
      const savCall = await client.callTool({
        name: "lablint_inspect_sav",
        arguments: { file_path: savPath, response_format: "markdown" },
      });
      assert.ok(!savCall.isError);
      const savMd = (savCall.content as Array<{ text: string }>)[0]!.text;
      assert.ok(savMd.includes("Zero raw participant rows"));
      assert.ok(savMd.includes("得分"));

      // 3. lablint_export_sav_csv
      const exportDir = path.join(tmp, "exported");
      const expCall = await client.callTool({
        name: "lablint_export_sav_csv",
        arguments: { file_path: savPath, output_dir: exportDir },
      });
      assert.ok(!expCall.isError);
      assert.ok(existsSync(path.join(exportDir, "data.csv")));

      // 4. lablint_infer_privacy_schema
      const schemaCall = await client.callTool({
        name: "lablint_infer_privacy_schema",
        arguments: { file_path: csvPath, response_format: "json" },
      });
      assert.ok(!schemaCall.isError);
      const schemaData = JSON.parse(
        (schemaCall.content as Array<{ text: string }>)[0]!.text,
      );
      assert.equal(schemaData.row_count, 12);

      // 5. lablint_audit_privacy
      const auditCall = await client.callTool({
        name: "lablint_audit_privacy",
        arguments: { file_path: csvPath, k: 3, distinct_l: 2, response_format: "json" },
      });
      assert.ok(!auditCall.isError);
      const auditData = JSON.parse(
        (auditCall.content as Array<{ text: string }>)[0]!.text,
      );
      assert.equal(auditData.report.compliant, false);

      // 6. lablint_anonymize_table
      const anonOut = path.join(tmp, "anon.csv");
      const anonCall = await client.callTool({
        name: "lablint_anonymize_table",
        arguments: {
          file_path: csvPath,
          output_path: anonOut,
          k: 3,
          distinct_l: 2,
          response_format: "json",
        },
      });
      assert.ok(!anonCall.isError);
      const anonData = JSON.parse(
        (anonCall.content as Array<{ text: string }>)[0]!.text,
      );
      assert.equal(anonData.report.compliant, true);
      assert.ok(existsSync(anonOut));
      assert.ok(existsSync(`${anonOut}.certificate.json`));

      // 7. lablint_round_table
      const roundCall = await client.callTool({
        name: "lablint_round_table",
        arguments: {
          csv: SAMPLE_CROSSTAB_CSV,
          decimals: 2,
          preserve_zero: true,
          response_format: "json",
        },
      });
      assert.ok(!roundCall.isError);
      const roundData = JSON.parse(
        (roundCall.content as Array<{ text: string }>)[0]!.text,
      );
      assert.equal(roundData.verified, true);
      assert.equal(roundData.total, "100.00");

      // 8. Structured error handling when caller supplies neither text nor file_path
      const badCall = await client.callTool({
        name: "lablint_audit_stats",
        arguments: {},
      });
      assert.equal(badCall.isError, true);
    } finally {
      await client.close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
