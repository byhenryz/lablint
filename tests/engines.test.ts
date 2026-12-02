import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { strToU8, zipSync } from "fflate";
import {
  anonymizePrivacyCsv,
  auditPrivacyCsv,
  auditStatsCsv,
  auditStatsText,
  ensureSpssCodecLoaded,
  exportSavToCsv,
  inferPrivacySchema,
  inspectSavPrivacySafe,
  normalizeTabularToCsv,
  roundTableCsv,
  TabRoundEngineError,
  verifyPrivacyCsv,
  verifyTableCsv,
} from "../dist/engines/index.js";
import { extractTextFromDocxBytes } from "../dist/extractors/docx.js";
import {
  getSampleSavBytes,
  SAMPLE_CROSSTAB_CSV,
  SAMPLE_CROSSTAB_CSV_ZH,
  SAMPLE_MEDICAL_CSV,
  SAMPLE_MEDICAL_CSV_ZH,
  SAMPLE_PAPER_PROSE,
  SAMPLE_PAPER_PROSE_ZH,
} from "../dist/samples/index.js";

describe("Pure TypeScript Deterministic Engines", () => {
  it("statcheck audits mixed APA + LaTeX prose with all 4 verdicts including ConsistentByRounding", () => {
    for (const prose of [SAMPLE_PAPER_PROSE, SAMPLE_PAPER_PROSE_ZH]) {
      const report = auditStatsText(prose);
      assert.equal(report.latex_normalized, true);
      assert.equal(report.summary.total, 6);
      assert.equal(report.summary.consistent, 3);
      assert.equal(report.summary.consistent_by_rounding, 1);
      assert.equal(report.summary.inconsistent, 1);
      assert.equal(report.summary.decision_error, 1);
      assert.equal(report.exit_code, 1);

      const decisionErr = report.results.find((r) => r.verdict === "DecisionError");
      assert.ok(decisionErr);
      assert.equal(decisionErr.test, "t");
      assert.equal(decisionErr.reported_p, 0.4);

      const roundingOk = report.results.find((r) => r.verdict === "ConsistentByRounding");
      assert.ok(roundingOk);
      assert.equal(roundingOk.reported_p, 0.049);
    }
  });

  it("statcheck audits CSV stat table mode", () => {
    const csv = "test,df1,df2,stat,op,p\nt,28,,2.20,=,0.40\nt,48,,2.41,=,0.020\n";
    const report = auditStatsCsv(csv);
    assert.equal(report.mode, "table");
    assert.equal(report.summary.total, 2);
    assert.equal(report.summary.decision_error, 1);
    assert.equal(report.summary.consistent, 1);
  });

  it("DOCX pure-JS extractor feeds statcheck cleanly", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Primary test: t(48) = 2.41, p = .020.</w:t></w:r></w:p>
          <w:p><w:r><w:t>Erroneous test: t(28) = 2.20, p = .40.</w:t></w:r></w:p>
        </w:body>
      </w:document>`;
    const docxBytes = zipSync({ "word/document.xml": strToU8(xml) });
    const extracted = extractTextFromDocxBytes(docxBytes);
    const report = auditStatsText(extracted);
    assert.equal(report.summary.total, 2);
    assert.equal(report.summary.decision_error, 1);
    assert.equal(report.summary.consistent, 1);
  });

  it("spss privacy-safely inspects SAV dictionary, value labels, descriptive stats & exports CSV", async () => {
    await ensureSpssCodecLoaded("gbk");
    const bytes = getSampleSavBytes();
    const summary = inspectSavPrivacySafe(bytes, {}, true);
    assert.equal(summary.variable_count, 3);
    assert.ok((summary.actual_rows ?? 0) > 0);
    const scoreCol = summary.columns.find((c) => c.name === "score");
    assert.ok(scoreCol);
    assert.equal(scoreCol.label, "得分");
    assert.ok(scoreCol.value_labels && Object.keys(scoreCol.value_labels).length >= 2);
    assert.ok(scoreCol.numeric_stats && scoreCol.numeric_stats.n > 0);
    assert.ok(scoreCol.numeric_stats.mean !== null);

    const exported = exportSavToCsv(bytes);
    assert.ok(exported.csv.includes("score"));
    assert.ok(exported.codebook.length > 0);
    assert.equal(exported.actualRows, summary.actual_rows);
  });

  it("spss pure-TS reader parses $FL3 ZSAV compressed files via fflate", () => {
    const zsavPath = path.resolve("tests/fixtures/be-zsav-survey-row.sav");
    const bytes = new Uint8Array(readFileSync(zsavPath));
    const summary = inspectSavPrivacySafe(bytes, {}, true);
    assert.equal(summary.variable_count, 6);
    assert.ok((summary.actual_rows ?? 0) > 0);
    assert.equal(summary.dictionary.byte_order, "big");
  });

  it("kanon infers schema (with 5-digit ZIP hierarchy), audits, anonymizes, and independently verifies", () => {
    const inferred = inferPrivacySchema(SAMPLE_MEDICAL_CSV);
    assert.equal(inferred.row_count, 12);
    const roleMap = Object.fromEntries(
      inferred.schema.columns.map((c) => [c.name, c.role]),
    );
    assert.equal(roleMap.patient_id, "direct_id");
    assert.equal(roleMap.age, "numeric_qid");
    assert.equal(roleMap.zip, "categorical_qid");
    assert.equal(roleMap.diagnosis, "categorical_sensitive");

    // Check 5-digit ZIP prefix tree auto-generation
    const zipCol = inferred.schema.columns.find((c) => c.name === "zip");
    assert.equal(zipCol?.parent?.["10001"], "100**");
    assert.equal(zipCol?.parent?.["100**"], "*");

    // Raw table must fail k=3, distinct_l=2
    const rawAudit = auditPrivacyCsv(SAMPLE_MEDICAL_CSV, inferred.schema, {
      k: 3,
      distinctL: 2,
    });
    assert.equal(rawAudit.compliant, false);

    // Anonymize locally via deterministic Mondrian
    const anon = anonymizePrivacyCsv(
      SAMPLE_MEDICAL_CSV,
      inferred.schema,
      { k: 3, distinctL: 2 },
      "strict",
    );
    assert.equal(anon.report.compliant, true);
    assert.ok((anon.report.actual_k ?? 0) >= 3);
    assert.ok((anon.report.actual_distinct_l ?? 0) >= 2);
    assert.ok(!anon.csv.includes("P001"), "direct_id must be stripped");

    // Independent verifier confirms compliance
    const verified = verifyPrivacyCsv(SAMPLE_MEDICAL_CSV, anon.csv, inferred.schema, {
      k: 3,
      distinctL: 2,
    });
    assert.equal(verified.compliant, true);

    // Chinese clinical CSV auto-inference works natively
    const zhInferred = inferPrivacySchema(SAMPLE_MEDICAL_CSV_ZH);
    const zhRoles = Object.fromEntries(
      zhInferred.schema.columns.map((c) => [c.name, c.role]),
    );
    assert.equal(zhRoles["病历号"], "direct_id");
    assert.equal(zhRoles["邮编"], "categorical_qid");
    assert.equal(zhRoles["诊断"], "categorical_sensitive");
  });

  it("tabround solves exact L1-optimal rounding, computes naive baseline, accepts TSV/Markdown & diagnoses infeasibility", () => {
    const res = roundTableCsv(SAMPLE_CROSSTAB_CSV, {
      decimals: 2,
      preserveZero: true,
    });
    assert.equal(res.verified, true);
    assert.equal(res.total, "100.00");
    assert.equal(res.naive_comparison?.naive_grand_total, "99.97");
    assert.ok((res.naive_comparison?.row_mismatches ?? 0) >= 2);
    assert.ok((res.naive_comparison?.col_mismatches ?? 0) >= 2);
    assert.equal(res.naive_comparison?.grand_total_mismatch, true);
    assert.ok(res.latex.includes("\\toprule"));
    assert.ok(res.latex.includes("\\bottomrule"));
    assert.ok(res.markdown.includes("**100.00**"));

    // Excel TSV + percent symbols auto-normalize seamlessly
    const tsvWithPct = "\tControl\tCBT-I\tWaitlist\nMild\t14.244%\t18.344%\t10.744%\nModerate\t11.644%\t15.544%\t9.644%\nSevere\t7.144%\t6.844%\t5.848%\n";
    const tsvRes = roundTableCsv(tsvWithPct, { decimals: 2, preserveZero: true });
    assert.equal(tsvRes.input_format, "tsv");
    assert.equal(tsvRes.stripped_percent, true);
    assert.equal(tsvRes.total, "100.00");

    // Markdown pipe table auto-normalizes cleanly
    const mdNorm = normalizeTabularToCsv(
      "| | A | B |\n| --- | ---: | ---: |\n| R1 | 14.244 | 18.344 |\n| R2 | 11.644 | 15.544 |\n",
    );
    assert.equal(mdNorm.format, "markdown");
    assert.ok(mdNorm.csv.includes("R1,14.244,18.344"));

    // Chinese sample works identically
    const zhRes = roundTableCsv(SAMPLE_CROSSTAB_CSV_ZH, { decimals: 2, preserveZero: true });
    assert.equal(zhRes.total, "100.00");

    const check = verifyTableCsv(SAMPLE_CROSSTAB_CSV, res.csv, {
      decimals: 2,
      preserveZero: true,
    });
    assert.equal(check.verified, true);

    // Infeasible min-cut diagnostic
    assert.throws(
      () =>
        roundTableCsv("0.5,0.5,0.5\n0.5,0.5,0.5\n0.5,0.5,0.5\n", {
          decimals: 0,
          rowTotals: ["1", "1", "1"],
          colTotals: ["1", "1", "1"],
          locks: [
            { row: 0, col: 1, value: "0" },
            { row: 0, col: 2, value: "0" },
            { row: 1, col: 1, value: "0" },
            { row: 1, col: 2, value: "0" },
          ],
        }),
      (err: unknown) =>
        err instanceof TabRoundEngineError &&
        err.code === "infeasible" &&
        err.message.includes("deficit"),
    );
  });
});
