/**
 * Generates self-contained, zero-network, print-ready HTML audit reports
 * suitable for lab meetings, advisor review, or paper supplementary materials.
 */

export interface StandaloneReportOptions {
  lang: "en" | "zh";
  moduleName: string;
  title: string;
  subtitle: string;
  kpis: Array<{ label: string; value: string; tone?: "ok" | "info" | "warn" | "bad" }>;
  bodyHtml: string;
  notes?: string;
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildStandaloneHtmlReport(opts: StandaloneReportOptions): string {
  const isZh = opts.lang === "zh";
  const now = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
  const badgeText = isZh
    ? "100% 本地确定性验算 · 零数据上传"
    : "100% Local Deterministic Audit · 0 Bytes Uploaded";
  const footerText = isZh
    ? `由 LabLint 本地确定性引擎生成（${now}）· 开源协议 Apache-2.0 · https://github.com/byhenryz/lablint`
    : `Generated locally by LabLint deterministic engines (${now}) · Apache-2.0 · https://github.com/byhenryz/lablint`;

  const kpiHtml = opts.kpis
    .map(
      (k) =>
        `<div class="kpi ${k.tone ?? ""}"><div class="kpi-label">${esc(k.label)}</div><div class="kpi-val">${esc(k.value)}</div></div>`,
    )
    .join("");

  return `<!doctype html>
<html lang="${isZh ? "zh-CN" : "en"}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(opts.title)} — LabLint</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 20px 48px;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif;
      color: #0f172a;
      background: #f8fafc;
      line-height: 1.55;
    }
    .sheet {
      max-width: 980px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 28px 32px;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      flex-wrap: wrap;
      padding-bottom: 18px;
      border-bottom: 1px solid #e2e8f0;
      margin-bottom: 20px;
    }
    .brand {
      font-weight: 800;
      font-size: 13px;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #0284c7;
      margin-bottom: 6px;
    }
    h1 {
      margin: 0;
      font-size: 22px;
      letter-spacing: -0.02em;
    }
    .sub {
      margin: 4px 0 0;
      font-size: 13px;
      color: #475569;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .pill {
      display: inline-block;
      padding: 5px 11px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      background: #ecfdf5;
      color: #047857;
      border: 1px solid #a7f3d0;
    }
    .kpis {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-bottom: 20px;
    }
    .kpi {
      flex: 1 1 110px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 10px 12px;
    }
    .kpi-label { font-size: 11.5px; color: #64748b; }
    .kpi-val { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 18px; font-weight: 700; margin-top: 2px; }
    .kpi.ok .kpi-val { color: #059669; }
    .kpi.info .kpi-val { color: #2563eb; }
    .kpi.warn .kpi-val { color: #d97706; }
    .kpi.bad .kpi-val { color: #e11d48; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
      margin-top: 10px;
    }
    th, td {
      padding: 8px 10px;
      border-bottom: 1px solid #e2e8f0;
      text-align: left;
      vertical-align: top;
    }
    th { background: #f1f5f9; color: #475569; font-size: 11.5px; white-space: nowrap; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      white-space: nowrap;
    }
    .badge-ok { background: #dcfce7; color: #15803d; }
    .badge-info { background: #dbeafe; color: #1d4ed8; }
    .badge-warn { background: #fef3c7; color: #b45309; }
    .badge-bad { background: #ffe4e6; color: #be123c; }
    .badge-muted { background: #f1f5f9; color: #64748b; }
    .note { margin-top: 4px; font-size: 11.5px; color: #475569; }
    pre {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      overflow-x: auto;
      white-space: pre;
    }
    .section-title {
      margin: 22px 0 8px;
      font-size: 13px;
      font-weight: 700;
      color: #334155;
    }
    .footer {
      margin-top: 26px;
      padding-top: 14px;
      border-top: 1px solid #e2e8f0;
      font-size: 12px;
      color: #64748b;
      text-align: center;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .sheet { border: none; box-shadow: none; padding: 0; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="brand">LabLint · ${esc(opts.moduleName)}</div>
        <h1>${esc(opts.title)}</h1>
        <div class="sub">${esc(opts.subtitle)}</div>
      </div>
      <div class="pill">${esc(badgeText)}</div>
    </div>
    <div class="kpis">${kpiHtml}</div>
    ${opts.bodyHtml}
    ${opts.notes ? `<div class="section-title">${isZh ? "附注" : "Notes"}</div><pre>${esc(opts.notes)}</pre>` : ""}
    <div class="footer">${esc(footerText)}</div>
  </div>
</body>
</html>`;
}
