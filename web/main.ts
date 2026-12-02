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
  SpssCodecError,
  type KanonColumnSchema,
  type KanonReport,
  type KanonSchema,
  type SavInspectSummary,
  type StatCheckItem,
  type StatCheckReport,
  type StatVerdict,
  type TabRoundLock,
  type TabRoundResult,
} from "@lablint/engines";
import { extractDocumentTextBrowser } from "@lablint/extractors";
import {
  getSampleSavBytes,
  SAMPLE_CROSSTAB_CSV,
  SAMPLE_CROSSTAB_CSV_ZH,
  SAMPLE_MEDICAL_CSV,
  SAMPLE_MEDICAL_CSV_ZH,
  SAMPLE_PAPER_PROSE,
  SAMPLE_PAPER_PROSE_ZH,
} from "@lablint/samples";
import { buildStandaloneHtmlReport } from "./report.js";

type Lang = "en" | "zh";

// ---------- Bilingual I18N (EN / 中文) ----------
const I18N: Record<Lang, Record<string, string>> = {
  en: {
    tagline: "Local-First Linter for Empirical Papers & Datasets",
    localBadge: "100% Local · 0 Uploads",
    localTitle: "All deterministic engines run directly in your browser. Zero bytes are uploaded.",
    installSkillBtn: "AI Skill / MCP",
    heroTitle: "Zero-hallucination verification for papers, SPSS files & sensitive datasets.",
    heroDesc:
      "Pure TypeScript deterministic engines running 100% locally in your browser, CLI, and Claude Code / Codex / Cursor AI workflows.",
    tabStats: "Paper Stat Audit",
    tabSpss: "SPSS Local Reader",
    tabPrivacy: "Privacy Anonymizer",
    tabRound: "Table Rounding",
    statsInputTitle: "Manuscript or Statistical Table",
    statsInputHint:
      "Paste APA prose / LaTeX math, or drop a .pdf, .docx, .tex, .md, .txt, or .csv/.tsv file.",
    loadSample: "Load Sample",
    dropStatsLabel: "Drop .pdf / .docx / .tex / .csv here or click to browse (runs locally)",
    oneTailed: "One-tailed",
    csvTableMode: "CSV / Excel Table Mode",
    runAudit: "Audit p-Values",
    statsOutTitle: "Deterministic Rounding-Interval Report",
    copyReview: "Review Note",
    copyMd: "Markdown",
    exportHtml: "HTML Report",
    downloadJson: "JSON",
    statsEmpty:
      "Click Load Sample or paste text to verify every reported statistic with exact [p_lo, p_hi] rounding bounds.",
    spssTitle: "Zero-Upload SPSS (.sav / .zsav) Inspector",
    spssHint:
      "Inspect variable dictionaries, value labels, descriptive stats, and missingness distributions without installing SPSS.",
    loadSampleSav: "Load Sample (.sav)",
    sendToPrivacy: "Send CSV → Anonymizer →",
    downloadCsv: "CSV",
    downloadCodebook: "Codebook",
    dropSpssLabel: "Drop an SPSS .sav or .zsav file here or click to browse (100% local binary parse)",
    spssEmpty:
      "Click Load Sample (.sav) or drop your own SPSS file to inspect variables, labels, descriptive stats, and missing codes locally.",
    spssSearchPlaceholder: "Filter variables by name or label...",
    privacyInputTitle: "Dataset & Auto-Inferred Privacy Schema",
    privacyInputHint:
      "Direct IDs are stripped automatically. Paste CSV / Excel TSV and adjust column roles below.",
    dropCsvLabel: "Drop a .csv / .tsv dataset here or click to browse",
    distinctLLabel: "distinct l",
    entropyLLabel: "entropy l",
    tCloseLabel: "t-close",
    maxSuppLabel: "max supp",
    relaxedMode: "Relaxed",
    runAnonymize: "Audit & Anonymize",
    privacyOutTitle: "Before vs. After Compliance & Certificate",
    downloadSchema: "schema.json",
    downloadCert: "Certificate",
    privacyEmpty:
      "Click Load Sample to watch raw clinical records fail k=3/l=2, then become deterministically anonymized and verified in milliseconds.",
    roundInputTitle: "2D Statistical Table (CSV / Excel / Markdown)",
    roundInputHint:
      "Paste directly from Excel, Word, SPSS, or Markdown tables to fix 99.99% / 100.01% rounding sums with exact L1-optimal flow.",
    roundAdvancedSummary: "Advanced Constraints: Custom Row/Col Totals & Locked Cells",
    rowTotalsLabel: "Custom Row Totals (comma-separated, optional)",
    colTotalsLabel: "Custom Col Totals (comma-separated, optional)",
    decimalsLabel: "Decimals",
    preserveZero: "Preserve Zero",
    runRound: "Balance Table",
    roundOutTitle: "Verified Balanced Table & LaTeX",
    copyLatex: "Copy LaTeX",
    roundEmpty:
      "Click Load Sample to solve exact L1-optimal controlled rounding and export publication-ready LaTeX.",
    modalTitle: "Use LabLint inside Claude Code, Codex, Cursor & MCP",
    modalDesc:
      "Let your AI coding/research agent run deterministic local checks without arithmetic hallucinations or uploading confidential datasets to cloud models.",
    modalStep1: "1. Install Executable Agent Skill (Claude Code / Codex / Cursor / Agents)",
    modalStep2: "2. Connect Local MCP Server (7 Privacy-First Tools)",
    modalStep3: "3. Or Run Pre-Submission CLI Sweep Directly",
    copyBtn: "Copy",
    copiedBtn: "Copied ✓",
    footerPrefix: "LabLint · Open Source (Apache-2.0) by",
    footerSuffix: "· Pure TypeScript Deterministic Engines · 0 Uploads",
    // Dynamic KPI & table strings
    kpiTotal: "Total",
    kpiConsistent: "Consistent",
    kpiRounding: "Rounding OK",
    kpiInconsistent: "Inconsistent",
    kpiDecisionError: "Decision Error",
    thLine: "Line",
    thVerdict: "Verdict",
    thSnippet: "Reported Snippet & Diagnosis",
    thPPoint: "p_point",
    thFeasible: "Feasible [p_lo, p_hi]",
    filterAll: "All",
    filterIssues: "Issues Only",
    filterDecision: "Decision Errors",
    noStatsDetected: "No APA statistical expressions (t, F, χ², z, r) detected.",
    noFilterMatch: "No items match the selected filter.",
    spssKpiFile: "File",
    spssKpiRows: "Rows",
    spssKpiVars: "Variables",
    spssKpiEnc: "Encoding",
    spssKpiSpeed: "Local Parse",
    spssSectionDict: "Variable Dictionary, Descriptive Stats & Missingness [Present / User / Sys]",
    spssSectionPreview: "Local CSV Preview (First 10 Rows — Browser Memory Only)",
    spssThVar: "Variable",
    spssThType: "Type",
    spssThLabel: "Label & Value Labels",
    spssThStats: "Descriptive Stats",
    spssThCounts: "Counts",
    spssThComplete: "Complete",
    spssViewValLabels: "value labels",
    spssMatchFmt: "Showing {shown} / {total} variables",
    privKpiBefore: "Before (Raw)",
    privKpiAfter: "After (Verified)",
    privKpiNcp: "Info Loss (NCP)",
    privKpiDm: "DM Score",
    privKpiSupp: "Suppressed",
    privViewAnon: "Anonymized Table",
    privViewDiff: "Before → After Diff",
    privSectionAnon: "Anonymized & Independently Verified Table ({rows} rows · direct_id stripped)",
    privSectionDiff: "Cell-by-Cell Generalization Diff (First 20 rows)",
    privStrippedBadge: "Stripped (direct_id)",
    roundKpiVerified: "Verified",
    roundKpiTotal: "Grand Total",
    roundKpiL1: "Exact L1 Error",
    roundKpiGrid: "Grid",
    roundTotalCol: "Total",
    roundLatexHead: "Publication-Ready LaTeX (booktabs)",
    roundLockHint: "Tip: Click any cell below to lock/unlock its rounded value.",
    roundNoLocks: "No locked cells yet — click any cell in the balanced result table to lock it.",
    roundClearLocks: "Clear locks",
    roundOptimal: "Optimal ✓",
    roundNaiveFixed:
      "Naive rounding gives grand total <span class=\"banner-tag-bad\">{naive}</span> ({mismatches} marginal mismatch{s}) ❌ → LabLint L1-optimal: <span class=\"banner-tag-ok\">{exact}</span> (0 mismatches) ✅",
    roundNaiveAlreadyOk:
      "Naive rounding totals already match (<span class=\"banner-tag-ok\">{exact}</span>); LabLint verified L1 optimality ✅",
    latexNormTag: "LaTeX normalized",
    loadingCodec: "Loading local SPSS legacy codepage table ({enc})...",
    extractingLocal: "Extracting {name} locally...",
  },
  zh: {
    tagline: "纯本地科研论文与敏感数据自检工作台",
    localBadge: "100% 纯本地 · 零上传",
    localTitle: "所有确定性引擎均在本地浏览器运行，零字节数据上传。",
    installSkillBtn: "安装 AI Skill / MCP",
    heroTitle: "论文统计验算、免装 SPSS 读取与临床数据脱敏——零幻觉、零上传。",
    heroDesc:
      "纯 TypeScript 零依赖确定性引擎，100% 本地运行于浏览器、命令行及 Claude Code / Codex / Cursor 工作流。",
    tabStats: "论文 p 值审稿",
    tabSpss: "免装 SPSS 读取",
    tabPrivacy: "隐私审计与脱敏",
    tabRound: "表格精确配平",
    statsInputTitle: "论文草稿或统计结果表",
    statsInputHint: "粘贴 APA 段落 / LaTeX 公式，或拖入 .pdf / .docx / .tex / .md / .csv 文件。",
    loadSample: "载入示例",
    dropStatsLabel: "拖入 .pdf / .docx / .tex / .csv 文件或点击选择（全程本地解析）",
    oneTailed: "单侧检验",
    csvTableMode: "CSV / Excel 表格模式",
    runAudit: "开始验算 p 值",
    statsOutTitle: "精确舍入区间诊断报告",
    copyReview: "复制审稿说明",
    copyMd: "复制 Markdown",
    exportHtml: "导出 HTML 报告",
    downloadJson: "下载 JSON",
    statsEmpty: "点击「载入示例」或粘贴论文段落，精确计算每条检验的 [p_lo, p_hi] 舍入区间并揪出结论反转。",
    spssTitle: "免装 SPSS 纯本地读取器（.sav / .zsav）",
    spssHint: "无需付费 SPSS 软件，也不必把问卷/临床数据传到在线网站，毫秒级读取字典、值标签与描述性统计。",
    loadSampleSav: "载入示例 (.sav)",
    sendToPrivacy: "一键送去隐私脱敏 →",
    downloadCsv: "导出 CSV",
    downloadCodebook: "变量字典",
    dropSpssLabel: "拖入 SPSS .sav 或 .zsav 文件或点击选择（零字节离开浏览器）",
    spssEmpty: "点击「载入示例 (.sav)」或拖入你自己的 SPSS 文件，立即查看中文变量标签、编码表与描述统计。",
    spssSearchPlaceholder: "按变量名或中文标签搜索...",
    privacyInputTitle: "数据集与自动推断隐私 Schema",
    privacyInputHint: "自动识别并剥离直接标识符（姓名/病历号/学号），支持直接粘贴 Excel 表格或 CSV。",
    dropCsvLabel: "拖入 .csv / .tsv 数据文件或点击选择",
    distinctLLabel: "多样性 l",
    entropyLLabel: "熵多样性",
    tCloseLabel: "t-相近度",
    maxSuppLabel: "抑制上限",
    relaxedMode: "宽松模式",
    runAnonymize: "审计并执行脱敏",
    privacyOutTitle: "脱敏前后合规对比与核验证书",
    downloadSchema: "导出 schema.json",
    downloadCert: "合规证书",
    privacyEmpty: "点击「载入示例」，体验原始临床表触发隐私违规后，如何被确定性 Mondrian 引擎毫秒级脱敏并核验。",
    roundInputTitle: "二维统计/百分比表（支持 Excel / Markdown / CSV）",
    roundInputHint: "直接从 Excel / Word / SPSS 复制粘贴，解决四舍五入后行和/列和变成 99.99% 或 100.01% 的痛点。",
    roundAdvancedSummary: "高级约束：自定义行列总计 & 锁定单元格",
    rowTotalsLabel: "自定义行总计（逗号分隔，留空自动推断）",
    colTotalsLabel: "自定义列总计（逗号分隔，留空自动推断）",
    decimalsLabel: "小数位数",
    preserveZero: "保持零值",
    runRound: "精确配平表格",
    roundOutTitle: "独立核验配平结果与 LaTeX 三线表",
    copyLatex: "复制 LaTeX",
    roundEmpty: "点击「载入示例」，一键配平百分比交叉表并生成可直接粘贴进论文的 LaTeX booktabs 代码。",
    modalTitle: "在 Claude Code / Codex / Cursor 中安装 LabLint Skill & MCP",
    modalDesc: "让你的 AI 科研助手调用本地确定性引擎：敏感数据不离本机，统计验算零幻觉。",
    modalStep1: "1. 一键安装可执行 Agent Skill（支持 Claude Code / Codex / Cursor）",
    modalStep2: "2. 接入本地 MCP 服务（7 个隐私优先工具，原始数据不进云端上下文）",
    modalStep3: "3. 或直接使用命令行执行投稿前全文件夹体检",
    copyBtn: "复制",
    copiedBtn: "已复制 ✓",
    footerPrefix: "LabLint · Apache-2.0 开源项目，作者",
    footerSuffix: "· 纯 TypeScript 确定性引擎 · 零数据上传",
    // Dynamic KPI & table strings
    kpiTotal: "检验总数",
    kpiConsistent: "完全一致",
    kpiRounding: "舍入相容",
    kpiInconsistent: "数值偏差",
    kpiDecisionError: "结论反转",
    thLine: "行号",
    thVerdict: "判定结果",
    thSnippet: "原文统计片段与诊断",
    thPPoint: "精确 p 值",
    thFeasible: "舍入可行区间 [p_lo, p_hi]",
    filterAll: "全部",
    filterIssues: "仅看异常",
    filterDecision: "仅看结论反转",
    noStatsDetected: "未检测到标准 APA 统计检验表达式（t、F、χ²、z、r）。",
    noFilterMatch: "当前筛选条件下无匹配条目。",
    spssKpiFile: "文件名",
    spssKpiRows: "样本行数",
    spssKpiVars: "变量数",
    spssKpiEnc: "文件编码",
    spssKpiSpeed: "本地解析耗时",
    spssSectionDict: "变量字典、描述性统计与缺失分布 [有效 / 用户缺失 / 系统缺失]",
    spssSectionPreview: "本地 CSV 预览（前 10 行 · 仅在浏览器内存中）",
    spssThVar: "变量名",
    spssThType: "类型",
    spssThLabel: "变量标签与值编码",
    spssThStats: "描述性统计",
    spssThCounts: "计数",
    spssThComplete: "完整度",
    spssViewValLabels: "项值标签",
    spssMatchFmt: "当前显示 {shown} / {total} 个变量",
    privKpiBefore: "脱敏前（原始）",
    privKpiAfter: "脱敏后（已核验）",
    privKpiNcp: "信息损失 (NCP)",
    privKpiDm: "DM 惩罚分",
    privKpiSupp: "抑制行数",
    privViewAnon: "脱敏结果表",
    privViewDiff: "脱敏前后逐格对比",
    privSectionAnon: "独立核验通过的脱敏数据表（共 {rows} 行 · 已剥离直接标识符）",
    privSectionDiff: "脱敏前后逐单元格泛化对比（前 20 行）",
    privStrippedBadge: "已剥离（直接标识）",
    roundKpiVerified: "核验状态",
    roundKpiTotal: "总计",
    roundKpiL1: "L1 最小总误差",
    roundKpiGrid: "表格维度",
    roundTotalCol: "合计",
    roundLatexHead: "论文级 LaTeX 三线表（booktabs）",
    roundLockHint: "提示：点击下方结果表中的任意数值格，可锁定/解锁该格不参与调整。",
    roundNoLocks: "尚未锁定单元格——点击右侧配平表里的任意数字即可锁定该格。",
    roundClearLocks: "清空锁定",
    roundOptimal: "最优解 ✓",
    roundNaiveFixed:
      "普通四舍五入总计为 <span class=\"banner-tag-bad\">{naive}</span>（{mismatches} 处行/列合计失配）❌ → LabLint 配平后：<span class=\"banner-tag-ok\">{exact}</span>（0 失配）✅",
    roundNaiveAlreadyOk:
      "普通四舍五入已对齐总计（<span class=\"banner-tag-ok\">{exact}</span>），LabLint 已验证 L1 最优 ✅",
    latexNormTag: "已自动解析 LaTeX",
    loadingCodec: "正在按需加载本地 SPSS 历史编码表（{enc}）...",
    extractingLocal: "正在本地解析 {name}...",
  },
};

const ROLE_LABELS: Record<Lang, Record<KanonColumnSchema["role"], string>> = {
  en: {
    direct_id: "direct_id (strip)",
    numeric_qid: "numeric_qid",
    categorical_qid: "categorical_qid",
    categorical_sensitive: "categorical_sensitive",
    ordered_numeric: "ordered_numeric",
    ignore: "ignore",
  },
  zh: {
    direct_id: "直接标识 (剥离)",
    numeric_qid: "数值准标识符",
    categorical_qid: "分类准标识符",
    categorical_sensitive: "敏感分类属性",
    ordered_numeric: "敏感有序数值",
    ignore: "忽略保留",
  },
};

const VERDICT_LABELS: Record<Lang, Record<StatVerdict, string>> = {
  en: {
    Consistent: "Consistent",
    ConsistentByRounding: "Rounding OK",
    Inconsistent: "Inconsistent",
    DecisionError: "DecisionError",
    Incomplete: "Incomplete",
  },
  zh: {
    Consistent: "完全一致",
    ConsistentByRounding: "舍入相容",
    Inconsistent: "数值偏差",
    DecisionError: "结论反转",
    Incomplete: "信息不全",
  },
};

function t(key: string, vars?: Record<string, string | number>): string {
  let str = I18N[currentLang][key] ?? I18N.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`{${k}}`, String(v));
    }
  }
  return str;
}

function loadPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePref(key: string, val: string): void {
  try {
    window.localStorage.setItem(key, val);
  } catch {
    // ignore storage quota errors
  }
}

let currentLang: Lang = loadPref("lablint-lang") === "zh" ? "zh" : "en";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtNum(v: number | null | undefined, digits = 5): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  if (v === 0) return "0";
  if (Math.abs(v) < 1e-4) return v.toExponential(2);
  return Number(v.toFixed(digits)).toString();
}

function downloadFile(filename: string, content: string, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function copyText(text: string, btn: HTMLButtonElement) {
  const prev = btn.textContent;
  await navigator.clipboard.writeText(text);
  btn.textContent = t("copiedBtn");
  setTimeout(() => {
    btn.textContent = prev;
  }, 1500);
}

function bindDropzone(
  zoneId: string,
  inputId: string,
  onFile: (file: File) => void,
) {
  const zone = document.getElementById(zoneId)!;
  const input = document.getElementById(inputId) as HTMLInputElement;
  zone.addEventListener("dragover", (e) => {
    e.preventDefault();
    zone.classList.add("dragover");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("dragover");
    const f = e.dataTransfer?.files?.[0];
    if (f) onFile(f);
  });
  input.addEventListener("change", () => {
    const f = input.files?.[0];
    if (f) onFile(f);
    input.value = "";
  });
}

// ---------- Tabs, Theme, Language, Modal ----------
function switchTab(tabName: string) {
  document.querySelectorAll<HTMLButtonElement>(".tab").forEach((tabEl) => {
    const active = tabEl.dataset.tab === tabName;
    tabEl.classList.toggle("active", active);
    tabEl.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll<HTMLElement>(".panel").forEach((p) => {
    const active = p.id === `panel-${tabName}`;
    p.classList.toggle("active", active);
    p.hidden = !active;
  });
}

document.querySelectorAll<HTMLButtonElement>(".tab").forEach((tabEl) => {
  tabEl.addEventListener("click", () => switchTab(tabEl.dataset.tab!));
});

const btnTheme = document.getElementById("btn-theme") as HTMLButtonElement;
function applyTheme(theme: "dark" | "light") {
  document.documentElement.dataset.theme = theme;
  btnTheme.textContent = theme === "dark" ? "☀" : "☾";
  savePref("lablint-theme", theme);
}
const savedTheme = loadPref("lablint-theme");
if (savedTheme === "light" || savedTheme === "dark") {
  applyTheme(savedTheme);
}
btnTheme.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
});

const btnLang = document.getElementById("btn-lang") as HTMLButtonElement;
const spssSearchInput = document.getElementById("spss-search") as HTMLInputElement;

const skillModal = document.getElementById("skill-modal")!;
document.getElementById("btn-skill-modal")!.addEventListener("click", () => {
  skillModal.hidden = false;
});
document.getElementById("btn-close-modal")!.addEventListener("click", () => {
  skillModal.hidden = true;
});
skillModal.addEventListener("click", (e) => {
  if (e.target === skillModal) skillModal.hidden = true;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !skillModal.hidden) skillModal.hidden = true;
});
document.querySelectorAll<HTMLButtonElement>(".btn-copy-snippet").forEach((btn) => {
  btn.addEventListener("click", () => {
    const targetId = btn.dataset.copyTarget!;
    const el = document.getElementById(targetId);
    if (el?.textContent) void copyText(el.textContent, btn);
  });
});

// ---------- TAB 1: STATCHECK ----------
const inputStats = document.getElementById("input-stats") as HTMLTextAreaElement;
const statsAlpha = document.getElementById("stats-alpha") as HTMLInputElement;
const statsOneTailed = document.getElementById("stats-onetailed") as HTMLInputElement;
const statsCsvMode = document.getElementById("stats-csvmode") as HTMLInputElement;
const statsKpis = document.getElementById("stats-kpis")!;
const statsFilters = document.getElementById("stats-filters")!;
const statsOutput = document.getElementById("stats-output")!;
const statsTiming = document.getElementById("stats-timing")!;
const btnStatsCopyReview = document.getElementById("btn-stats-copy-review") as HTMLButtonElement;
const btnStatsCopyMd = document.getElementById("btn-stats-copy-md") as HTMLButtonElement;
const btnStatsDlHtml = document.getElementById("btn-stats-dl-html") as HTMLButtonElement;
const btnStatsDlJson = document.getElementById("btn-stats-dl-json") as HTMLButtonElement;

let lastStatReport: StatCheckReport | null = null;
let lastStatMs = "0.00";
let statFilter: "all" | "issues" | "decision" = "all";

function verdictBadgeClass(v: StatVerdict): string {
  if (v === "DecisionError") return "badge-bad";
  if (v === "Inconsistent") return "badge-warn";
  if (v === "ConsistentByRounding") return "badge-info";
  if (v === "Incomplete") return "badge-muted";
  return "badge-ok";
}

function buildStatDiagnosis(r: StatCheckItem, alpha: number): { tone: string; text: string } | null {
  const interval =
    r.p_lo !== null && r.p_hi !== null ? `[${fmtNum(r.p_lo)}, ${fmtNum(r.p_hi)}]` : "—";
  if (r.verdict === "DecisionError") {
    const trueSig = r.p_hi !== null && r.p_hi < alpha;
    if (currentLang === "zh") {
      return {
        tone: "bad",
        text: trueSig
          ? `显著性结论反转：原文报告看似不显著，但精确重算 p ∈ ${interval} < α (${alpha})，请核对是否误抄统计量或 p 值。`
          : `显著性结论反转：原文报告看似显著，但精确重算 p ∈ ${interval} ≥ α (${alpha})，建议复核原表数据。`,
      };
    }
    return {
      tone: "bad",
      text: trueSig
        ? `Significance flipped: reported non-significant, yet exact recomputed p ∈ ${interval} < α (${alpha}). Check for typo or copy-paste error.`
        : `Significance flipped: reported significant, yet exact recomputed p ∈ ${interval} ≥ α (${alpha}). Verify against raw output.`,
    };
  }
  if (r.verdict === "Inconsistent") {
    if (currentLang === "zh") {
      return {
        tone: "warn",
        text: `数值偏差：精确 p_point = ${fmtNum(r.p_point)}（舍入区间 ${interval}）与原文报告不符，未改变 α = ${alpha} 下的显著性结论。`,
      };
    }
    return {
      tone: "warn",
      text: `Numerical mismatch: recomputed p_point = ${fmtNum(r.p_point)} (interval ${interval}) disagrees with reported p (same decision at α = ${alpha}).`,
    };
  }
  if (r.verdict === "ConsistentByRounding") {
    if (currentLang === "zh") {
      return {
        tone: "info",
        text: `舍入边界相容：点估计 p = ${fmtNum(r.p_point)} 虽有尾差，但可行区间 ${interval} 与原文舍入范围重叠（普通点验算会误报）。`,
      };
    }
    return {
      tone: "info",
      text: `Rounding-consistent: point p = ${fmtNum(r.p_point)} differs slightly, yet feasible bounds ${interval} overlap the reported rounding box (avoids false alarms).`,
    };
  }
  if (r.verdict === "Incomplete" && r.reason) {
    return { tone: "", text: r.reason };
  }
  return null;
}

function buildReviewNote(report: StatCheckReport): string {
  const issues = report.results.filter(
    (r) => r.verdict === "DecisionError" || r.verdict === "Inconsistent",
  );
  if (currentLang === "zh") {
    if (issues.length === 0) {
      return `【统计一致性核查通过】已使用精确舍入区间法（α = ${report.alpha}）核验全文共 ${report.summary.total} 项统计检验，所有 p 值与自由度及检验统计量一致（含 ${report.summary.consistent_by_rounding} 项舍入边界相容），未发现显著性结论反转。`;
    }
    const items = issues.map((r, i) => {
      const tag = r.verdict === "DecisionError" ? "【结论反转】" : "【数值偏差】";
      return `${i + 1}. 第 ${r.line} 行 ${tag}\`${r.snippet}\`：重算 p = ${fmtNum(r.p_point)}，舍入可行区间 [${fmtNum(r.p_lo)}, ${fmtNum(r.p_hi)}]。建议对照原始统计输出核实。`;
    });
    return `【统计一致性核查意见（α = ${report.alpha}）】\n共核验 ${report.summary.total} 项统计检验，发现 ${issues.length} 处不一致（其中 ${report.summary.decision_error} 处涉及显著性结论反转）：\n${items.join("\n")}`;
  }
  if (issues.length === 0) {
    return `Statistical Consistency Check (α = ${report.alpha}): Verified ${report.summary.total} reported statistics using exact rounding intervals. All reported p-values are consistent (${report.summary.consistent_by_rounding} consistent within rounding bounds), with 0 decision errors.`;
  }
  const items = issues.map((r, i) => {
    const tag = r.verdict === "DecisionError" ? "[Decision Error]" : "[Inconsistent]";
    return `${i + 1}. Line ${r.line} ${tag} \`${r.snippet}\`: recomputed p = ${fmtNum(r.p_point)}, feasible interval [${fmtNum(r.p_lo)}, ${fmtNum(r.p_hi)}]. Please verify against the original statistical output.`;
  });
  return `Statistical Consistency Verification Note (α = ${report.alpha}):\nAudited ${report.summary.total} reported statistics and identified ${issues.length} discrepancy(ies) (${report.summary.decision_error} decision error(s)):\n${items.join("\n")}`;
}

function renderStatCheckReport() {
  if (!lastStatReport) return;
  const report = lastStatReport;
  const s = report.summary;
  statsTiming.textContent = `statcheck · ${lastStatMs} ms${report.latex_normalized ? ` · ${t("latexNormTag")}` : ""}`;

  statsKpis.innerHTML = `
    <div class="kpi"><div class="kpi-label">${t("kpiTotal")}</div><div class="kpi-val">${s.total}</div></div>
    <div class="kpi ok"><div class="kpi-label">${t("kpiConsistent")}</div><div class="kpi-val">${s.consistent}</div></div>
    <div class="kpi info"><div class="kpi-label">${t("kpiRounding")}</div><div class="kpi-val">${s.consistent_by_rounding}</div></div>
    <div class="kpi warn"><div class="kpi-label">${t("kpiInconsistent")}</div><div class="kpi-val">${s.inconsistent}</div></div>
    <div class="kpi bad"><div class="kpi-label">${t("kpiDecisionError")}</div><div class="kpi-val">${s.decision_error}</div></div>
  `;

  const issueCount = s.inconsistent + s.decision_error + s.incomplete;
  if (report.results.length > 0) {
    statsFilters.hidden = false;
    statsFilters.innerHTML = `
      <button type="button" class="filter-pill ${statFilter === "all" ? "active" : ""}" data-sf="all">${t("filterAll")} (${s.total})</button>
      <button type="button" class="filter-pill ${statFilter === "issues" ? "active" : ""}" data-sf="issues">${t("filterIssues")} (${issueCount})</button>
      <button type="button" class="filter-pill ${statFilter === "decision" ? "active" : ""}" data-sf="decision">${t("filterDecision")} (${s.decision_error})</button>
    `;
    statsFilters.querySelectorAll<HTMLButtonElement>(".filter-pill").forEach((b) => {
      b.addEventListener("click", () => {
        statFilter = b.dataset.sf as typeof statFilter;
        renderStatCheckReport();
      });
    });
  } else {
    statsFilters.hidden = true;
  }

  if (report.results.length === 0) {
    statsOutput.innerHTML = `<div class="empty-state">${escapeHtml(t("noStatsDetected"))}</div>`;
    return;
  }

  const visible = report.results.filter((r) => {
    if (statFilter === "issues") {
      return r.verdict === "DecisionError" || r.verdict === "Inconsistent" || r.verdict === "Incomplete";
    }
    if (statFilter === "decision") {
      return r.verdict === "DecisionError";
    }
    return true;
  });

  if (visible.length === 0) {
    statsOutput.innerHTML = `<div class="empty-state">${escapeHtml(t("noFilterMatch"))}</div>`;
    return;
  }

  const rows = visible
    .map((r) => {
      const cls = verdictBadgeClass(r.verdict);
      const label = VERDICT_LABELS[currentLang][r.verdict];
      const interval =
        r.p_lo !== null && r.p_hi !== null
          ? `[${fmtNum(r.p_lo)}, ${fmtNum(r.p_hi)}]`
          : "—";
      const diag = buildStatDiagnosis(r, report.alpha);
      const diagHtml = diag
        ? `<div class="diag-note ${diag.tone}">${escapeHtml(diag.text)}</div>`
        : "";
      return `<tr>
        <td class="mono">${r.line}</td>
        <td><span class="badge ${cls}">${escapeHtml(label)}</span></td>
        <td class="snippet-cell">${escapeHtml(r.snippet)}${diagHtml}</td>
        <td class="mono">${fmtNum(r.p_point)}</td>
        <td class="mono">${interval}</td>
      </tr>`;
    })
    .join("");

  statsOutput.innerHTML = `<table class="data-table">
    <thead><tr>
      <th>${t("thLine")}</th>
      <th>${t("thVerdict")}</th>
      <th>${t("thSnippet")}</th>
      <th>${t("thPPoint")}</th>
      <th>${t("thFeasible")}</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function runStatCheck() {
  const text = inputStats.value.trim();
  if (!text) return;
  try {
    const t0 = performance.now();
    const opts = {
      alpha: Number(statsAlpha.value) || 0.05,
      oneTailed: statsOneTailed.checked,
    };
    const report = statsCsvMode.checked
      ? auditStatsCsv(text, opts)
      : auditStatsText(text, opts);
    lastStatMs = (performance.now() - t0).toFixed(2);
    lastStatReport = report;
    statFilter = "all";
    renderStatCheckReport();
    btnStatsCopyReview.disabled = false;
    btnStatsCopyMd.disabled = false;
    btnStatsDlHtml.disabled = false;
    btnStatsDlJson.disabled = false;
  } catch (err) {
    statsKpis.innerHTML = "";
    statsFilters.hidden = true;
    statsOutput.innerHTML = `<div class="error-box">${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
  }
}

document.getElementById("btn-stats-run")!.addEventListener("click", runStatCheck);
document.getElementById("btn-stats-sample")!.addEventListener("click", () => {
  statsCsvMode.checked = false;
  inputStats.value = currentLang === "zh" ? SAMPLE_PAPER_PROSE_ZH : SAMPLE_PAPER_PROSE;
  runStatCheck();
});
btnStatsCopyReview.addEventListener("click", () => {
  if (!lastStatReport) return;
  void copyText(buildReviewNote(lastStatReport), btnStatsCopyReview);
});
btnStatsCopyMd.addEventListener("click", () => {
  if (!lastStatReport) return;
  const md = [
    `# LabLint Statistical Audit (α = ${lastStatReport.alpha})`,
    "",
    "| Line | Verdict | Snippet | p_point | [p_lo, p_hi] |",
    "| ---: | --- | --- | ---: | --- |",
    ...lastStatReport.results.map(
      (r) =>
        `| ${r.line} | ${r.verdict} | \`${r.snippet}\` | ${fmtNum(r.p_point)} | [${fmtNum(r.p_lo)}, ${fmtNum(r.p_hi)}] |`,
    ),
  ].join("\n");
  void copyText(md, btnStatsCopyMd);
});
btnStatsDlHtml.addEventListener("click", () => {
  if (!lastStatReport) return;
  const r = lastStatReport;
  const s = r.summary;
  const rows = r.results
    .map((item) => {
      const diag = buildStatDiagnosis(item, r.alpha);
      return `<tr>
        <td class="mono">${item.line}</td>
        <td><span class="badge ${verdictBadgeClass(item.verdict)}">${escapeHtml(VERDICT_LABELS[currentLang][item.verdict])}</span></td>
        <td class="mono">${escapeHtml(item.snippet)}${diag ? `<div class="note">${escapeHtml(diag.text)}</div>` : ""}</td>
        <td class="mono">${fmtNum(item.p_point)}</td>
        <td class="mono">${item.p_lo !== null && item.p_hi !== null ? `[${fmtNum(item.p_lo)}, ${fmtNum(item.p_hi)}]` : "—"}</td>
      </tr>`;
    })
    .join("");
  const html = buildStandaloneHtmlReport({
    lang: currentLang,
    moduleName: "statcheck",
    title: t("statsOutTitle"),
    subtitle: `α = ${r.alpha} · ${r.one_tailed ? t("oneTailed") : "two-tailed"} · ${lastStatMs} ms`,
    kpis: [
      { label: t("kpiTotal"), value: String(s.total) },
      { label: t("kpiConsistent"), value: String(s.consistent), tone: "ok" },
      { label: t("kpiRounding"), value: String(s.consistent_by_rounding), tone: "info" },
      { label: t("kpiInconsistent"), value: String(s.inconsistent), tone: "warn" },
      { label: t("kpiDecisionError"), value: String(s.decision_error), tone: "bad" },
    ],
    bodyHtml: `<table><thead><tr><th>${t("thLine")}</th><th>${t("thVerdict")}</th><th>${t("thSnippet")}</th><th>${t("thPPoint")}</th><th>${t("thFeasible")}</th></tr></thead><tbody>${rows}</tbody></table>`,
    notes: buildReviewNote(r),
  });
  downloadFile("lablint-statcheck-report.html", html, "text/html;charset=utf-8");
});
btnStatsDlJson.addEventListener("click", () => {
  if (!lastStatReport) return;
  downloadFile(
    "lablint-statcheck-report.json",
    JSON.stringify(lastStatReport, null, 2),
    "application/json",
  );
});

bindDropzone("drop-stats", "file-stats", async (file) => {
  try {
    statsTiming.textContent = t("extractingLocal", { name: file.name });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (/\.(csv|tsv)$/i.test(file.name)) {
      statsCsvMode.checked = true;
      inputStats.value = new TextDecoder("utf-8").decode(bytes);
    } else {
      statsCsvMode.checked = false;
      const extracted = await extractDocumentTextBrowser(file.name, bytes);
      inputStats.value = extracted.text;
    }
    runStatCheck();
  } catch (err) {
    statsOutput.innerHTML = `<div class="error-box">${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
  }
});

// ---------- TAB 2: SPSS ----------
const spssMeta = document.getElementById("spss-meta")!;
const spssToolbar = document.getElementById("spss-toolbar")!;
const spssMatchCount = document.getElementById("spss-match-count")!;
const spssOutput = document.getElementById("spss-output")!;
const btnSpssToPrivacy = document.getElementById("btn-spss-to-privacy") as HTMLButtonElement;
const btnSpssDlHtml = document.getElementById("btn-spss-dl-html") as HTMLButtonElement;
const btnSpssDlCsv = document.getElementById("btn-spss-dl-csv") as HTMLButtonElement;
const btnSpssDlCodebook = document.getElementById("btn-spss-dl-codebook") as HTMLButtonElement;

let lastSavState: {
  summary: SavInspectSummary;
  csv: string;
  codebook: string;
  fileName: string;
  ms: string;
} | null = null;

function formatSpssStatsCell(c: SavInspectSummary["columns"][number]): string {
  if (c.numeric_stats && c.numeric_stats.n > 0) {
    const ns = c.numeric_stats;
    const meanSd = `${fmtNum(ns.mean, 2)} ± ${fmtNum(ns.sd, 2)}`;
    const range = `[${fmtNum(ns.min, 2)}, ${fmtNum(ns.max, 2)}]`;
    return `<div>${escapeHtml(meanSd)}</div><div class="muted" style="font-size:11px;margin:0">${escapeHtml(range)} · n=${ns.n}</div>`;
  }
  if (c.unique_count !== undefined) {
    return currentLang === "zh"
      ? `${c.unique_count} 唯一值`
      : `${c.unique_count} unique`;
  }
  return "—";
}

function renderSpssView() {
  if (!lastSavState) return;
  const { summary, csv, fileName, ms } = lastSavState;
  const q = spssSearchInput.value.trim().toLowerCase();

  spssMeta.innerHTML = `
    <div class="kpi"><div class="kpi-label">${t("spssKpiFile")}</div><div class="kpi-val" style="font-size:14px">${escapeHtml(fileName)}</div></div>
    <div class="kpi ok"><div class="kpi-label">${t("spssKpiRows")}</div><div class="kpi-val">${summary.actual_rows ?? 0}</div></div>
    <div class="kpi"><div class="kpi-label">${t("spssKpiVars")}</div><div class="kpi-val">${summary.variable_count}</div></div>
    <div class="kpi"><div class="kpi-label">${t("spssKpiEnc")}</div><div class="kpi-val" style="font-size:14px">${escapeHtml(String(summary.dictionary.encoding ?? "utf-8"))}</div></div>
    <div class="kpi ok"><div class="kpi-label">${t("spssKpiSpeed")}</div><div class="kpi-val">${ms} ms</div></div>
  `;

  const filtered = summary.columns.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.label.toLowerCase().includes(q) ||
      Object.values(c.value_labels ?? {}).some((lbl) => lbl.toLowerCase().includes(q)),
  );
  spssToolbar.hidden = false;
  spssMatchCount.textContent = t("spssMatchFmt", {
    shown: filtered.length,
    total: summary.columns.length,
  });

  const rowsHtml = filtered
    .map((c) => {
      const total = Math.max(1, c.present + c.user_missing + c.system_missing);
      const pPct = (c.present / total) * 100;
      const uPct = (c.user_missing / total) * 100;
      const sPct = (c.system_missing / total) * 100;
      const vlEntries = Object.entries(c.value_labels ?? {});
      const vlHtml =
        vlEntries.length > 0
          ? `<details class="val-labels-details" ${vlEntries.length <= 5 ? "open" : ""}>
              <summary>${vlEntries.length} ${t("spssViewValLabels")}</summary>
              <div class="val-label-chips">
                ${vlEntries
                  .slice(0, 30)
                  .map(([k, v]) => `<span class="val-chip">${escapeHtml(k)} = ${escapeHtml(v)}</span>`)
                  .join("")}
              </div>
            </details>`
          : "";
      return `<tr>
        <td class="mono"><strong>${escapeHtml(c.name)}</strong></td>
        <td class="mono">${escapeHtml(c.type)}</td>
        <td><div>${escapeHtml(c.label || "—")}</div>${vlHtml}</td>
        <td class="mono">${formatSpssStatsCell(c)}</td>
        <td class="mono">${c.present} / ${c.user_missing} / ${c.system_missing}</td>
        <td>
          <div class="missing-bar" title="Present ${c.present}, User Missing ${c.user_missing}, System Missing ${c.system_missing}">
            <span class="bar-present" style="width:${pPct}%"></span>
            <span class="bar-user" style="width:${uPct}%"></span>
            <span class="bar-sys" style="width:${sPct}%"></span>
          </div>
        </td>
      </tr>`;
    })
    .join("");

  const previewLines = csv.trim().split("\n").slice(0, 12).join("\n");
  spssOutput.innerHTML = `
    <h3 class="section-subhead">${escapeHtml(t("spssSectionDict"))}</h3>
    <table class="data-table">
      <thead><tr>
        <th>${t("spssThVar")}</th>
        <th>${t("spssThType")}</th>
        <th>${t("spssThLabel")}</th>
        <th>${t("spssThStats")}</th>
        <th>${t("spssThCounts")}</th>
        <th>${t("spssThComplete")}</th>
      </tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <h3 class="section-subhead">${escapeHtml(t("spssSectionPreview"))}</h3>
    <pre class="code-pre">${escapeHtml(previewLines)}</pre>
  `;
}

async function processSavBytes(bytes: Uint8Array, fileName: string) {
  try {
    const parseAll = () => {
      const t0 = performance.now();
      const summary = inspectSavPrivacySafe(bytes, {}, true);
      const exported = exportSavToCsv(bytes);
      const ms = (performance.now() - t0).toFixed(2);
      return { summary, exported, ms };
    };

    let parsed: ReturnType<typeof parseAll>;
    try {
      parsed = parseAll();
    } catch (err) {
      if (err instanceof SpssCodecError && err.code === "LegacyCodecNotLoaded") {
        spssOutput.innerHTML = `<div class="empty-state">${escapeHtml(t("loadingCodec", { enc: err.encoding ?? "legacy" }))}</div>`;
        await ensureSpssCodecLoaded(err.encoding);
        parsed = parseAll();
      } else {
        throw err;
      }
    }

    lastSavState = {
      summary: parsed.summary,
      csv: parsed.exported.csv,
      codebook: parsed.exported.codebook,
      fileName,
      ms: parsed.ms,
    };
    spssSearchInput.value = "";
    renderSpssView();
    btnSpssToPrivacy.disabled = false;
    btnSpssDlHtml.disabled = false;
    btnSpssDlCsv.disabled = false;
    btnSpssDlCodebook.disabled = false;
  } catch (err) {
    spssMeta.innerHTML = "";
    spssToolbar.hidden = true;
    spssOutput.innerHTML = `<div class="error-box">${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
  }
}

spssSearchInput.addEventListener("input", renderSpssView);
document.getElementById("btn-spss-sample")!.addEventListener("click", () => {
  void processSavBytes(getSampleSavBytes(), "survey-row.sav");
});
bindDropzone("drop-spss", "file-spss", async (file) => {
  await processSavBytes(new Uint8Array(await file.arrayBuffer()), file.name);
});
btnSpssDlCsv.addEventListener("click", () => {
  if (!lastSavState) return;
  downloadFile(lastSavState.fileName.replace(/\.z?sav$/i, "") + ".csv", lastSavState.csv, "text/csv");
});
btnSpssDlCodebook.addEventListener("click", () => {
  if (!lastSavState) return;
  downloadFile(
    lastSavState.fileName.replace(/\.z?sav$/i, "") + "-codebook.md",
    lastSavState.codebook,
    "text/markdown",
  );
});
btnSpssDlHtml.addEventListener("click", () => {
  if (!lastSavState) return;
  const { summary, fileName, ms } = lastSavState;
  const rows = summary.columns
    .map((c) => {
      const vl = Object.entries(c.value_labels ?? {})
        .map(([k, v]) => `${k}=${v}`)
        .join(", ");
      return `<tr>
        <td class="mono"><strong>${escapeHtml(c.name)}</strong></td>
        <td class="mono">${escapeHtml(c.type)}</td>
        <td>${escapeHtml(c.label || "—")}${vl ? `<div class="note">${escapeHtml(vl)}</div>` : ""}</td>
        <td class="mono">${formatSpssStatsCell(c)}</td>
        <td class="mono">${c.present} / ${c.user_missing} / ${c.system_missing}</td>
      </tr>`;
    })
    .join("");
  const html = buildStandaloneHtmlReport({
    lang: currentLang,
    moduleName: "spss",
    title: `${t("spssTitle")} — ${fileName}`,
    subtitle: `${summary.actual_rows ?? 0} rows · ${summary.variable_count} vars · ${summary.dictionary.encoding ?? "utf-8"} · ${ms} ms`,
    kpis: [
      { label: t("spssKpiRows"), value: String(summary.actual_rows ?? 0), tone: "ok" },
      { label: t("spssKpiVars"), value: String(summary.variable_count) },
      { label: t("spssKpiEnc"), value: String(summary.dictionary.encoding ?? "utf-8") },
      { label: t("spssKpiSpeed"), value: `${ms} ms`, tone: "ok" },
    ],
    bodyHtml: `<table><thead><tr><th>${t("spssThVar")}</th><th>${t("spssThType")}</th><th>${t("spssThLabel")}</th><th>${t("spssThStats")}</th><th>${t("spssThCounts")}</th></tr></thead><tbody>${rows}</tbody></table>`,
  });
  downloadFile(fileName.replace(/\.z?sav$/i, "") + "-audit-report.html", html, "text/html;charset=utf-8");
});
btnSpssToPrivacy.addEventListener("click", () => {
  if (!lastSavState) return;
  inputPrivacy.value = lastSavState.csv;
  refreshPrivacySchemaEditor();
  switchTab("privacy");
});

// ---------- TAB 3: KANON ----------
const inputPrivacy = document.getElementById("input-privacy") as HTMLTextAreaElement;
const schemaEditor = document.getElementById("privacy-schema-editor")!;
const privacyK = document.getElementById("privacy-k") as HTMLInputElement;
const privacyL = document.getElementById("privacy-l") as HTMLInputElement;
const privacyEntropyL = document.getElementById("privacy-entropy-l") as HTMLInputElement;
const privacyT = document.getElementById("privacy-t") as HTMLInputElement;
const privacyMaxSupp = document.getElementById("privacy-max-supp") as HTMLInputElement;
const privacyRelaxed = document.getElementById("privacy-relaxed") as HTMLInputElement;
const privacyKpis = document.getElementById("privacy-kpis")!;
const privacyViewSwitch = document.getElementById("privacy-view-switch")!;
const privacyOutput = document.getElementById("privacy-output")!;
const privacyTiming = document.getElementById("privacy-timing")!;
const btnPrivacyDlSchema = document.getElementById("btn-privacy-dl-schema") as HTMLButtonElement;
const btnPrivacyDlCsv = document.getElementById("btn-privacy-dl-csv") as HTMLButtonElement;
const btnPrivacyDlCert = document.getElementById("btn-privacy-dl-cert") as HTMLButtonElement;
const btnPrivacyDlHtml = document.getElementById("btn-privacy-dl-html") as HTMLButtonElement;

let currentKanonSchema: KanonSchema | null = null;
let privacyViewMode: "anon" | "diff" = "anon";
let lastPrivacyState: {
  rawCsv: string;
  anonCsv: string;
  certJson: string;
  rawAudit: KanonReport;
  afterReport: KanonReport;
  schema: KanonSchema;
  ms: string;
} | null = null;

function splitCsvSimple(csv: string): string[][] {
  return csv
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const cells: string[] = [];
      let cur = "";
      let inQ = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i]!;
        if (ch === '"') {
          if (inQ && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQ = !inQ;
          }
        } else if (ch === "," && !inQ) {
          cells.push(cur);
          cur = "";
        } else {
          cur += ch;
        }
      }
      cells.push(cur);
      return cells;
    });
}

function renderSchemaEditor() {
  if (!currentKanonSchema) {
    schemaEditor.innerHTML = "";
    btnPrivacyDlSchema.disabled = true;
    return;
  }
  btnPrivacyDlSchema.disabled = false;
  const roles: Array<KanonColumnSchema["role"]> = [
    "direct_id",
    "numeric_qid",
    "categorical_qid",
    "categorical_sensitive",
    "ordered_numeric",
    "ignore",
  ];
  schemaEditor.innerHTML = currentKanonSchema.columns
    .map(
      (col, idx) => `
    <div class="schema-col">
      <div class="schema-col-name">${escapeHtml(col.name)}</div>
      <select data-col-idx="${idx}">
        ${roles
          .map(
            (r) =>
              `<option value="${r}" ${col.role === r ? "selected" : ""}>${escapeHtml(ROLE_LABELS[currentLang][r])}</option>`,
          )
          .join("")}
      </select>
    </div>`,
    )
    .join("");

  schemaEditor.querySelectorAll<HTMLSelectElement>("select").forEach((sel) => {
    sel.addEventListener("change", () => {
      if (!currentKanonSchema) return;
      const idx = Number(sel.dataset.colIdx);
      const col = currentKanonSchema.columns[idx]!;
      const nextRole = sel.value as KanonColumnSchema["role"];
      col.role = nextRole;
      if (nextRole === "numeric_qid" || nextRole === "ordered_numeric") {
        col.decimals = col.decimals ?? 0;
        delete col.parent;
      } else if (nextRole === "categorical_qid") {
        delete col.decimals;
        if (!col.parent) {
          const normalizedCsv = normalizeTabularToCsv(inputPrivacy.value).csv;
          const reInferred = inferPrivacySchema(normalizedCsv);
          const fallbackParent: Record<string, string | null> = { "*": null };
          const rows = splitCsvSimple(normalizedCsv).slice(1);
          for (const r of rows) {
            const v = (r[idx] ?? "").trim();
            if (v && v !== "*") fallbackParent[v] = "*";
          }
          col.parent = reInferred.schema.columns[idx]?.parent ?? fallbackParent;
        }
      } else {
        delete col.decimals;
        delete col.parent;
      }
    });
  });
}

function refreshPrivacySchemaEditor() {
  const csv = inputPrivacy.value.trim();
  if (!csv) {
    currentKanonSchema = null;
    renderSchemaEditor();
    return;
  }
  try {
    const inferred = inferPrivacySchema(csv);
    currentKanonSchema = inferred.schema;
    renderSchemaEditor();
  } catch {
    currentKanonSchema = null;
    renderSchemaEditor();
  }
}

function renderPrivacyView() {
  if (!lastPrivacyState) return;
  const { rawCsv, anonCsv, rawAudit, afterReport, schema, ms } = lastPrivacyState;
  privacyTiming.textContent = `kanon Mondrian · ${ms} ms`;

  privacyKpis.innerHTML = `
    <div class="kpi ${rawAudit.compliant ? "ok" : "bad"}"><div class="kpi-label">${t("privKpiBefore")}</div><div class="kpi-val">k=${rawAudit.actual_k ?? 0}</div></div>
    <div class="kpi ok"><div class="kpi-label">${t("privKpiAfter")}</div><div class="kpi-val">k=${afterReport.actual_k ?? 0}${afterReport.actual_distinct_l ? ` · l=${afterReport.actual_distinct_l}` : ""}</div></div>
    <div class="kpi"><div class="kpi-label">${t("privKpiNcp")}</div><div class="kpi-val">${fmtNum(afterReport.ncp, 4)}</div></div>
    <div class="kpi"><div class="kpi-label">${t("privKpiDm")}</div><div class="kpi-val">${afterReport.dm}</div></div>
    ${afterReport.suppressed > 0 ? `<div class="kpi warn"><div class="kpi-label">${t("privKpiSupp")}</div><div class="kpi-val">${afterReport.suppressed}</div></div>` : ""}
  `;

  privacyViewSwitch.hidden = false;
  privacyViewSwitch.innerHTML = `
    <button type="button" class="filter-pill ${privacyViewMode === "anon" ? "active" : ""}" data-pv="anon">${t("privViewAnon")}</button>
    <button type="button" class="filter-pill ${privacyViewMode === "diff" ? "active" : ""}" data-pv="diff">${t("privViewDiff")}</button>
  `;
  privacyViewSwitch.querySelectorAll<HTMLButtonElement>(".filter-pill").forEach((b) => {
    b.addEventListener("click", () => {
      privacyViewMode = b.dataset.pv as "anon" | "diff";
      renderPrivacyView();
    });
  });

  const anonRows = splitCsvSimple(anonCsv);
  const anonHdr = anonRows[0] ?? [];
  const anonBody = anonRows.slice(1);

  if (privacyViewMode === "anon") {
    const bodyHtml = anonBody
      .slice(0, 25)
      .map(
        (r) =>
          `<tr>${r.map((cell) => `<td class="mono">${escapeHtml(cell)}</td>`).join("")}</tr>`,
      )
      .join("");
    privacyOutput.innerHTML = `
      <h3 class="section-subhead">${escapeHtml(t("privSectionAnon", { rows: anonBody.length }))}</h3>
      <table class="data-table">
        <thead><tr>${anonHdr.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
        <tbody>${bodyHtml}</tbody>
      </table>
    `;
  } else {
    const rawRows = splitCsvSimple(rawCsv);
    const rawHdr = rawRows[0] ?? [];
    const rawBody = rawRows.slice(1);
    const roleByName = new Map(schema.columns.map((c) => [c.name, c.role]));
    const anonIdxByName = new Map(anonHdr.map((h, idx) => [h, idx]));

    const bodyHtml = rawBody
      .slice(0, 20)
      .map((r, rowIdx) => {
        const aRow = anonBody[rowIdx] ?? [];
        const cells = rawHdr
          .map((colName, colIdx) => {
            const role = roleByName.get(colName);
            const orig = r[colIdx] ?? "";
            if (role === "direct_id") {
              return `<td class="mono"><span class="diff-raw">${escapeHtml(orig)}</span><span class="diff-stripped">✕</span></td>`;
            }
            const aIdx = anonIdxByName.get(colName);
            const nextVal = aIdx !== undefined ? (aRow[aIdx] ?? "") : "";
            if (nextVal !== orig) {
              return `<td class="mono"><span class="diff-raw">${escapeHtml(orig)}</span><span class="diff-cell-changed">${escapeHtml(nextVal)}</span></td>`;
            }
            return `<td class="mono">${escapeHtml(nextVal)}</td>`;
          })
          .join("");
        return `<tr>${cells}</tr>`;
      })
      .join("");

    privacyOutput.innerHTML = `
      <h3 class="section-subhead">${escapeHtml(t("privSectionDiff"))}</h3>
      <table class="data-table">
        <thead><tr>${rawHdr
          .map((h) =>
            roleByName.get(h) === "direct_id"
              ? `<th>${escapeHtml(h)} <span class="badge badge-bad">${escapeHtml(t("privStrippedBadge"))}</span></th>`
              : `<th>${escapeHtml(h)}</th>`,
          )
          .join("")}</tr></thead>
        <tbody>${bodyHtml}</tbody>
      </table>
    `;
  }
}

function runPrivacy() {
  const rawInput = inputPrivacy.value.trim();
  if (!rawInput) return;
  const csv = normalizeTabularToCsv(rawInput).csv;
  if (!currentKanonSchema) refreshPrivacySchemaEditor();
  if (!currentKanonSchema) return;

  try {
    const t0 = performance.now();
    const k = Math.max(2, Number(privacyK.value) || 3);
    const lVal = Number(privacyL.value);
    const entropyVal = privacyEntropyL.value.trim() === "" ? undefined : Number(privacyEntropyL.value);
    const tVal = privacyT.value.trim() === "" ? undefined : Number(privacyT.value);
    const maxSupp = Math.max(0, Number(privacyMaxSupp.value) || 0);
    const hasSensitive = currentKanonSchema.columns.some(
      (c) => c.role === "categorical_sensitive" || c.role === "ordered_numeric",
    );
    const target = {
      k,
      distinctL: hasSensitive && lVal >= 1 ? lVal : undefined,
      entropyL: hasSensitive && entropyVal !== undefined && !Number.isNaN(entropyVal) && entropyVal > 0 ? entropyVal : undefined,
      tCloseness: hasSensitive && tVal !== undefined && !Number.isNaN(tVal) && tVal > 0 ? tVal : undefined,
      maxSuppression: maxSupp,
    };

    const rawAudit = auditPrivacyCsv(csv, currentKanonSchema, target);
    const anon = anonymizePrivacyCsv(
      csv,
      currentKanonSchema,
      target,
      privacyRelaxed.checked ? "relaxed" : "strict",
    );
    const ms = (performance.now() - t0).toFixed(2);

    const certJson = JSON.stringify(
      {
        tool: "lablint",
        engine: "lablint/kanon (Deterministic Mondrian)",
        verified: anon.report.compliant,
        mode: anon.mode,
        target,
        before_audit: rawAudit,
        after_report: anon.report,
        schema: currentKanonSchema,
      },
      null,
      2,
    );

    lastPrivacyState = {
      rawCsv: csv,
      anonCsv: anon.csv,
      certJson,
      rawAudit,
      afterReport: anon.report,
      schema: structuredClone(currentKanonSchema),
      ms,
    };
    renderPrivacyView();
    btnPrivacyDlCsv.disabled = false;
    btnPrivacyDlCert.disabled = false;
    btnPrivacyDlHtml.disabled = false;
  } catch (err) {
    privacyKpis.innerHTML = "";
    privacyViewSwitch.hidden = true;
    privacyOutput.innerHTML = `<div class="error-box">${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
  }
}

inputPrivacy.addEventListener("change", refreshPrivacySchemaEditor);
document.getElementById("btn-privacy-run")!.addEventListener("click", runPrivacy);
document.getElementById("btn-privacy-sample")!.addEventListener("click", () => {
  inputPrivacy.value = currentLang === "zh" ? SAMPLE_MEDICAL_CSV_ZH : SAMPLE_MEDICAL_CSV;
  privacyK.value = "3";
  privacyL.value = "2";
  privacyEntropyL.value = "";
  privacyT.value = "";
  privacyMaxSupp.value = "0";
  refreshPrivacySchemaEditor();
  runPrivacy();
});
bindDropzone("drop-privacy", "file-privacy", async (file) => {
  inputPrivacy.value = await file.text();
  refreshPrivacySchemaEditor();
  runPrivacy();
});
btnPrivacyDlSchema.addEventListener("click", () => {
  if (!currentKanonSchema) return;
  downloadFile("lablint-privacy-schema.json", JSON.stringify(currentKanonSchema, null, 2), "application/json");
});
btnPrivacyDlCsv.addEventListener("click", () => {
  if (!lastPrivacyState) return;
  downloadFile("lablint-anonymized.csv", lastPrivacyState.anonCsv, "text/csv");
});
btnPrivacyDlCert.addEventListener("click", () => {
  if (!lastPrivacyState) return;
  downloadFile("lablint-privacy-certificate.json", lastPrivacyState.certJson, "application/json");
});
btnPrivacyDlHtml.addEventListener("click", () => {
  if (!lastPrivacyState) return;
  const { anonCsv, rawAudit, afterReport, ms } = lastPrivacyState;
  const rows = splitCsvSimple(anonCsv);
  const hdr = rows[0] ?? [];
  const body = rows
    .slice(1, 50)
    .map((r) => `<tr>${r.map((c) => `<td class="mono">${escapeHtml(c)}</td>`).join("")}</tr>`)
    .join("");
  const html = buildStandaloneHtmlReport({
    lang: currentLang,
    moduleName: "kanon",
    title: t("privacyOutTitle"),
    subtitle: `Before k=${rawAudit.actual_k ?? 0} → After k=${afterReport.actual_k ?? 0} · NCP=${fmtNum(afterReport.ncp, 4)} · ${ms} ms`,
    kpis: [
      { label: t("privKpiBefore"), value: `k=${rawAudit.actual_k ?? 0}`, tone: rawAudit.compliant ? "ok" : "bad" },
      { label: t("privKpiAfter"), value: `k=${afterReport.actual_k ?? 0}`, tone: "ok" },
      { label: t("privKpiNcp"), value: fmtNum(afterReport.ncp, 4) },
      { label: t("privKpiDm"), value: String(afterReport.dm) },
    ],
    bodyHtml: `<table><thead><tr>${hdr.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>`,
  });
  downloadFile("lablint-privacy-report.html", html, "text/html;charset=utf-8");
});

// ---------- TAB 4: TABROUND ----------
const inputRound = document.getElementById("input-round") as HTMLTextAreaElement;
const roundDecimals = document.getElementById("round-decimals") as HTMLInputElement;
const roundPreserveZero = document.getElementById("round-preserve-zero") as HTMLInputElement;
const roundRowTotals = document.getElementById("round-row-totals") as HTMLInputElement;
const roundColTotals = document.getElementById("round-col-totals") as HTMLInputElement;
const roundLocksBar = document.getElementById("round-locks-bar")!;
const roundKpis = document.getElementById("round-kpis")!;
const roundOutput = document.getElementById("round-output")!;
const roundTiming = document.getElementById("round-timing")!;
const btnRoundCopyLatex = document.getElementById("btn-round-copy-latex") as HTMLButtonElement;
const btnRoundCopyMd = document.getElementById("btn-round-copy-md") as HTMLButtonElement;
const btnRoundDlHtml = document.getElementById("btn-round-dl-html") as HTMLButtonElement;
const btnRoundDlCsv = document.getElementById("btn-round-dl-csv") as HTMLButtonElement;

let lastRoundResult: TabRoundResult | null = null;
let lastRoundMs = "0.00";
let activeLocks: TabRoundLock[] = [];

function parseOptionalTotals(raw: string): string[] | undefined {
  const parts = raw
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : undefined;
}

function renderLocksBar() {
  if (activeLocks.length === 0) {
    roundLocksBar.innerHTML = `<span>${escapeHtml(t("roundNoLocks"))}</span>`;
    return;
  }
  const chips = activeLocks
    .map(
      (l, i) =>
        `<span class="lock-chip">🔒 (${l.row + 1},${l.col + 1}) = ${escapeHtml(l.value)} <button type="button" data-unlock-idx="${i}" aria-label="Unlock">×</button></span>`,
    )
    .join("");
  roundLocksBar.innerHTML = `${chips} <button type="button" class="btn btn-ghost btn-mini" id="btn-clear-locks">${escapeHtml(t("roundClearLocks"))}</button>`;
  roundLocksBar.querySelectorAll<HTMLButtonElement>("[data-unlock-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeLocks.splice(Number(btn.dataset.unlockIdx), 1);
      renderLocksBar();
      runTabRound();
    });
  });
  document.getElementById("btn-clear-locks")?.addEventListener("click", () => {
    activeLocks = [];
    renderLocksBar();
    runTabRound();
  });
}

function renderTabRoundView() {
  if (!lastRoundResult) return;
  const res = lastRoundResult;
  const fmtBadge =
    res.input_format && res.input_format !== "csv"
      ? ` · ${res.input_format.toUpperCase()}→CSV`
      : "";
  const pctBadge = res.stripped_percent ? " · % stripped" : "";
  roundTiming.textContent = `tabround flow solver · ${lastRoundMs} ms${fmtBadge}${pctBadge}`;

  roundKpis.innerHTML = `
    <div class="kpi ok"><div class="kpi-label">${t("roundKpiVerified")}</div><div class="kpi-val">${res.verified ? t("roundOptimal") : "Check"}</div></div>
    <div class="kpi"><div class="kpi-label">${t("roundKpiTotal")}</div><div class="kpi-val">${escapeHtml(res.total)}</div></div>
    <div class="kpi"><div class="kpi-label">${t("roundKpiL1")}</div><div class="kpi-val">${escapeHtml(res.l1_error)}</div></div>
    <div class="kpi"><div class="kpi-label">${t("roundKpiGrid")}</div><div class="kpi-val">${res.rows}×${res.cols}</div></div>
  `;

  // Naive vs LabLint comparison banner
  let bannerHtml = "";
  if (res.naive_comparison) {
    const nc = res.naive_comparison;
    const mismatches =
      nc.row_mismatches + nc.col_mismatches + (nc.grand_total_mismatch ? 1 : 0);
    if (mismatches > 0) {
      bannerHtml = `<div class="banner-compare fixed"><div>${t("roundNaiveFixed", {
        naive: escapeHtml(nc.naive_grand_total),
        mismatches,
        s: mismatches === 1 ? "" : "es",
        exact: escapeHtml(res.total),
      })}</div></div>`;
    } else {
      bannerHtml = `<div class="banner-compare"><div>${t("roundNaiveAlreadyOk", {
        exact: escapeHtml(res.total),
      })}</div></div>`;
    }
  }

  const outLines = res.csv.trim().split("\n").map((l) => l.split(","));
  const labeled = outLines[0]?.[0] === "";
  const colHdrs = labeled
    ? outLines[0]!.slice(1)
    : outLines[0]!.map((_, j) => `Col ${j + 1}`);
  const dataRows = labeled ? outLines.slice(1) : outLines;

  const diffMap = new Map(res.diffs.map((d) => [`${d.row}:${d.col}`, d]));
  const lockSet = new Set(activeLocks.map((l) => `${l.row}:${l.col}`));

  const bodyHtml = dataRows
    .map((row, i) => {
      const label = labeled ? row[0]! : `Row ${i + 1}`;
      const vals = labeled ? row.slice(1) : row;
      const cells = vals
        .map((v, j) => {
          const d = diffMap.get(`${i}:${j}`);
          const isLocked = lockSet.has(`${i}:${j}`);
          const arrow =
            d?.direction === "up"
              ? ` <span class="diff-up" title="Raw ${d.raw}">↑</span>`
              : d?.direction === "down"
                ? ` <span class="diff-down" title="Raw ${d.raw}">↓</span>`
                : "";
          const lockIcon = isLocked ? " 🔒" : "";
          return `<td class="mono cell-lockable ${isLocked ? "cell-locked" : ""}" data-lock-row="${i}" data-lock-col="${j}" data-lock-val="${escapeHtml(v)}" title="${escapeHtml(t("roundLockHint"))}">${escapeHtml(v)}${arrow}${lockIcon}</td>`;
        })
        .join("");
      return `<tr><td><strong>${escapeHtml(label)}</strong></td>${cells}<td class="mono"><strong>${escapeHtml(res.row_totals[i] ?? "")}</strong></td></tr>`;
    })
    .join("");

  roundOutput.innerHTML = `
    ${bannerHtml}
    <div class="muted" style="font-size:12px;margin:0 0 8px">${escapeHtml(t("roundLockHint"))}</div>
    <table class="data-table">
      <thead><tr><th></th>${colHdrs.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}<th>${t("roundTotalCol")}</th></tr></thead>
      <tbody>
        ${bodyHtml}
        <tr><td><strong>${t("roundTotalCol")}</strong></td>${res.col_totals.map((c) => `<td class="mono"><strong>${escapeHtml(c)}</strong></td>`).join("")}<td class="mono"><strong>${escapeHtml(res.total)}</strong></td></tr>
      </tbody>
    </table>
    <h3 class="section-subhead">${escapeHtml(t("roundLatexHead"))}</h3>
    <pre class="code-pre">${escapeHtml(res.latex)}</pre>
  `;

  roundOutput.querySelectorAll<HTMLTableCellElement>("[data-lock-row]").forEach((td) => {
    td.addEventListener("click", () => {
      const r = Number(td.dataset.lockRow);
      const c = Number(td.dataset.lockCol);
      const val = td.dataset.lockVal!;
      const existing = activeLocks.findIndex((l) => l.row === r && l.col === c);
      if (existing >= 0) {
        activeLocks.splice(existing, 1);
      } else {
        activeLocks.push({ row: r, col: c, value: val });
      }
      renderLocksBar();
      runTabRound();
    });
  });
}

function runTabRound() {
  const csv = inputRound.value.trim();
  if (!csv) return;
  try {
    const t0 = performance.now();
    const res = roundTableCsv(csv, {
      decimals: Number(roundDecimals.value) || 0,
      preserveZero: roundPreserveZero.checked,
      rowTotals: parseOptionalTotals(roundRowTotals.value),
      colTotals: parseOptionalTotals(roundColTotals.value),
      locks: activeLocks.length > 0 ? activeLocks : undefined,
    });
    lastRoundMs = (performance.now() - t0).toFixed(2);
    lastRoundResult = res;
    renderTabRoundView();
    btnRoundCopyLatex.disabled = false;
    btnRoundCopyMd.disabled = false;
    btnRoundDlHtml.disabled = false;
    btnRoundDlCsv.disabled = false;
  } catch (err) {
    roundKpis.innerHTML = "";
    roundOutput.innerHTML = `<div class="error-box">${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
  }
}

inputRound.addEventListener("input", () => {
  if (activeLocks.length > 0) {
    activeLocks = [];
    renderLocksBar();
  }
});
document.getElementById("btn-round-run")!.addEventListener("click", runTabRound);
document.getElementById("btn-round-sample")!.addEventListener("click", () => {
  inputRound.value = currentLang === "zh" ? SAMPLE_CROSSTAB_CSV_ZH : SAMPLE_CROSSTAB_CSV;
  roundDecimals.value = "2";
  roundPreserveZero.checked = true;
  roundRowTotals.value = "";
  roundColTotals.value = "";
  activeLocks = [];
  renderLocksBar();
  runTabRound();
});
btnRoundCopyLatex.addEventListener("click", () => {
  if (lastRoundResult) void copyText(lastRoundResult.latex, btnRoundCopyLatex);
});
btnRoundCopyMd.addEventListener("click", () => {
  if (lastRoundResult) void copyText(lastRoundResult.markdown, btnRoundCopyMd);
});
btnRoundDlCsv.addEventListener("click", () => {
  if (lastRoundResult) downloadFile("lablint-balanced-table.csv", lastRoundResult.csv, "text/csv");
});
btnRoundDlHtml.addEventListener("click", () => {
  if (!lastRoundResult) return;
  const res = lastRoundResult;
  const outLines = res.csv.trim().split("\n").map((l) => l.split(","));
  const labeled = outLines[0]?.[0] === "";
  const colHdrs = labeled ? outLines[0]!.slice(1) : outLines[0]!.map((_, j) => `Col ${j + 1}`);
  const dataRows = labeled ? outLines.slice(1) : outLines;
  const body = dataRows
    .map((row, i) => {
      const label = labeled ? row[0]! : `Row ${i + 1}`;
      const vals = labeled ? row.slice(1) : row;
      return `<tr><td><strong>${escapeHtml(label)}</strong></td>${vals.map((v) => `<td class="mono">${escapeHtml(v)}</td>`).join("")}<td class="mono"><strong>${escapeHtml(res.row_totals[i] ?? "")}</strong></td></tr>`;
    })
    .join("");
  const html = buildStandaloneHtmlReport({
    lang: currentLang,
    moduleName: "tabround",
    title: t("roundOutTitle"),
    subtitle: `${res.rows}×${res.cols} · L1 error = ${res.l1_error} · ${lastRoundMs} ms`,
    kpis: [
      { label: t("roundKpiVerified"), value: t("roundOptimal"), tone: "ok" },
      { label: t("roundKpiTotal"), value: res.total },
      { label: t("roundKpiL1"), value: res.l1_error },
      { label: t("roundKpiGrid"), value: `${res.rows}×${res.cols}` },
    ],
    bodyHtml: `<table><thead><tr><th></th>${colHdrs.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}<th>${t("roundTotalCol")}</th></tr></thead><tbody>${body}<tr><td><strong>${t("roundTotalCol")}</strong></td>${res.col_totals.map((c) => `<td class="mono"><strong>${escapeHtml(c)}</strong></td>`).join("")}<td class="mono"><strong>${escapeHtml(res.total)}</strong></td></tr></tbody></table>`,
    notes: res.latex,
  });
  downloadFile("lablint-tabround-report.html", html, "text/html;charset=utf-8");
});

// ---------- Global Language Switcher (Full Static + Dynamic Re-Render) ----------
function applyLanguage(lang: Lang, swapUntouchedSamples = true) {
  const prevLang = currentLang;
  currentLang = lang;
  savePref("lablint-lang", lang);
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";

  const dict = I18N[lang];
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n!;
    if (dict[key]) el.textContent = dict[key];
  });
  btnLang.textContent = lang === "en" ? "中文" : "EN";
  spssSearchInput.placeholder = t("spssSearchPlaceholder");
  const localPill = document.getElementById("local-pill");
  if (localPill) localPill.title = t("localTitle");

  // Seamlessly switch untouched built-in samples between EN and ZH
  if (swapUntouchedSamples && prevLang !== lang) {
    const curStats = inputStats.value.trim();
    if (
      curStats === SAMPLE_PAPER_PROSE.trim() ||
      curStats === SAMPLE_PAPER_PROSE_ZH.trim()
    ) {
      inputStats.value = lang === "zh" ? SAMPLE_PAPER_PROSE_ZH : SAMPLE_PAPER_PROSE;
      runStatCheck();
    }
    const curPriv = inputPrivacy.value.trim();
    if (
      curPriv === SAMPLE_MEDICAL_CSV.trim() ||
      curPriv === SAMPLE_MEDICAL_CSV_ZH.trim()
    ) {
      inputPrivacy.value = lang === "zh" ? SAMPLE_MEDICAL_CSV_ZH : SAMPLE_MEDICAL_CSV;
      refreshPrivacySchemaEditor();
      if (lastPrivacyState) runPrivacy();
    }
    const curRound = inputRound.value.trim();
    if (
      curRound === SAMPLE_CROSSTAB_CSV.trim() ||
      curRound === SAMPLE_CROSSTAB_CSV_ZH.trim()
    ) {
      inputRound.value = lang === "zh" ? SAMPLE_CROSSTAB_CSV_ZH : SAMPLE_CROSSTAB_CSV;
      activeLocks = [];
      if (lastRoundResult) runTabRound();
    }
  }

  // Re-render all active dynamic surfaces in the newly selected language
  renderStatCheckReport();
  renderSpssView();
  renderSchemaEditor();
  renderPrivacyView();
  renderLocksBar();
  renderTabRoundView();
}

btnLang.addEventListener("click", () => applyLanguage(currentLang === "en" ? "zh" : "en", true));

// ---------- Initial Paint ----------
applyLanguage(currentLang, false);
renderLocksBar();
inputStats.value = currentLang === "zh" ? SAMPLE_PAPER_PROSE_ZH : SAMPLE_PAPER_PROSE;
runStatCheck();
