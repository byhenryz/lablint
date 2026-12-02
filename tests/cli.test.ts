import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { installLabLintSkill } from "../dist/cli/install-skill.js";
import {
  getSampleSavBytes,
  SAMPLE_CROSSTAB_CSV,
  SAMPLE_MEDICAL_CSV,
  SAMPLE_PAPER_PROSE,
} from "../dist/samples/index.js";

const CLI = path.resolve("dist/cli/index.js");

function runCliProc(args: string[]): { status: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(process.execPath, [CLI, ...args], {
      encoding: "utf-8",
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: e.status ?? 1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? "",
    };
  }
}

describe("LabLint CLI End-to-End", () => {
  it("runs check-stats, inspect-sav, export-sav, anonymize, round-table, preflight, and install-skill", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "lablint-cli-test-"));
    try {
      const paperPath = path.join(tmp, "manuscript.tex");
      const savPath = path.join(tmp, "survey.sav");
      const csvPath = path.join(tmp, "cohort.csv");
      const tablePath = path.join(tmp, "crosstab.csv");

      writeFileSync(paperPath, SAMPLE_PAPER_PROSE, "utf-8");
      writeFileSync(savPath, getSampleSavBytes());
      writeFileSync(csvPath, SAMPLE_MEDICAL_CSV, "utf-8");
      writeFileSync(tablePath, SAMPLE_CROSSTAB_CSV, "utf-8");

      // 1. check-stats exits 1 due to DecisionError
      const statRes = runCliProc(["check-stats", paperPath, "--json"]);
      assert.equal(statRes.status, 1);
      const statJson = JSON.parse(statRes.stdout);
      assert.ok(statJson.summary.decision_error >= 1);

      // 2. inspect-sav exits 0 and returns dictionary only
      const savRes = runCliProc(["inspect-sav", savPath, "--json"]);
      assert.equal(savRes.status, 0);
      const savJson = JSON.parse(savRes.stdout);
      assert.equal(savJson.variable_count, 3);

      // 3. export-sav writes bundle files
      const savOut = path.join(tmp, "sav-out");
      const expRes = runCliProc(["export-sav", savPath, "--out", savOut]);
      assert.equal(expRes.status, 0);
      assert.ok(existsSync(path.join(savOut, "data.csv")));
      assert.ok(existsSync(path.join(savOut, "codebook.md")));

      // 4. audit-privacy fails on raw cohort, passes after anonymize
      const rawAudit = runCliProc(["audit-privacy", csvPath, "--k", "3", "--distinct-l", "2"]);
      assert.equal(rawAudit.status, 1);

      const anonCsv = path.join(tmp, "cohort_anon.csv");
      const anonRes = runCliProc([
        "anonymize",
        csvPath,
        "--out",
        anonCsv,
        "--k",
        "3",
        "--distinct-l",
        "2",
      ]);
      assert.equal(anonRes.status, 0);
      assert.ok(existsSync(anonCsv));
      assert.ok(existsSync(`${anonCsv}.certificate.json`));
      const cert = JSON.parse(readFileSync(`${anonCsv}.certificate.json`, "utf-8"));
      assert.equal(cert.verified, true);

      // 5. round-table outputs LaTeX booktabs
      const roundRes = runCliProc([
        "round-table",
        tablePath,
        "--decimals",
        "2",
        "--preserve-zero",
        "--format",
        "latex",
      ]);
      assert.equal(roundRes.status, 0);
      assert.ok(roundRes.stdout.includes("\\begin{tabular}"));
      assert.ok(roundRes.stdout.includes("100.00"));

      // 6. preflight sweeps directory and catches findings
      const preRes = runCliProc(["preflight", tmp, "--json"]);
      assert.equal(preRes.status, 1);
      const preJson = JSON.parse(preRes.stdout);
      assert.equal(preJson.stat_audits.length, 1);
      assert.equal(preJson.spss_files.length, 1);
      assert.ok(preJson.privacy_audits.length >= 1);

      // 7. install-skill copies SKILL.md cleanly into target home
      const fakeHome = path.join(tmp, "home");
      const skillRes = installLabLintSkill("all", fakeHome, tmp);
      assert.equal(skillRes.installed.length, 4);
      assert.ok(existsSync(path.join(fakeHome, ".claude", "skills", "lablint", "SKILL.md")));
      assert.ok(existsSync(path.join(fakeHome, ".codex", "skills", "lablint", "SKILL.md")));
      assert.ok(existsSync(path.join(fakeHome, ".agents", "skills", "lablint", "SKILL.md")));
      assert.ok(existsSync(path.join(tmp, ".cursor", "skills", "lablint", "SKILL.md")));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
