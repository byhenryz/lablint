# LabLint Detailed Workflow Playbooks

## Playbook A: Peer-Reviewer Statistical Audit Report
When auditing a manuscript for peer review or pre-submission QA:
1. Run `lablint_audit_stats` with default `alpha = 0.05` (and re-run with `one_tailed = true` only for lines explicitly described as directional/one-tailed).
2. Group results into:
   - **Blocking (`DecisionError`)**: Explain exact recomputed `p_point` and feasible rounding range `[p_lo, p_hi]` vs reported `p`.
   - **Major (`Inconsistent`)**: Flag potential transcription error in statistic, df, or reported `p`.
   - **Verified (`Consistent` + `ConsistentByRounding`)**: Report count to give reviewers confidence.
3. Draft a neutral, constructive note to authors/co-authors citing exact line numbers and recomputed intervals.

## Playbook B: IRB / Journal Open-Data Release Package
When preparing human-subjects data (psychology, clinical, education, survey) for OSF, Harvard Dataverse, or Nature/Science supplementary repositories:
1. If starting from `.sav`/`.zsav`, run `lablint_inspect_sav` → `lablint_export_sav_csv`.
2. Run `lablint_infer_privacy_schema` and verify that:
   - All direct identifiers (`patient_id`, `name`, `email`, `phone`, `mrn`, etc.) are set to `direct_id` (dropped automatically).
   - Age, ZIP/postal code, site/ward, gender, education are set to `numeric_qid` or `categorical_qid`.
   - At most one primary sensitive outcome (e.g., `diagnosis`, `phq9_score`) is set to `categorical_sensitive` or `ordered_numeric`.
3. Run `lablint_audit_privacy` on the raw CSV first to quantify baseline risk (`actual_k`, violating equivalence classes).
4. Run `lablint_anonymize_table` with `k >= 5` (or `k = 3`, `distinct_l = 2` for small cohorts), saving both `dataset_anonymized.csv` and `dataset_anonymized.csv.certificate.json`.
5. If `unsatisfiable`, try in order: (a) `mode = "relaxed"`, (b) small `max_suppression` (e.g., 1–3% of rows), (c) relax `t_closeness` or coarsen categorical hierarchy.

## Playbook C: Fixing "Percentages Don't Sum to 100.00%" in LaTeX Tables
1. Extract the unrounded values into CSV (labeled format starts with `,Col1,Col2,...`).
2. Call `lablint_round_table` with `decimals = 2`, `preserve_zero = true`.
3. Paste the returned `booktabs` LaTeX `tabular` directly into the manuscript and note in the table caption: *"Values were controlled-rounded to preserve exact row, column, and grand totals with minimum L1 rounding error."*
