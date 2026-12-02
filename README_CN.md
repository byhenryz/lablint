# LabLint（科研论文与敏感数据纯本地自检工具 + AI Skill）

**面向实证科研论文与敏感数据集的 100% 本地自检工作台。**  
采用 **100% 纯 TypeScript 零依赖确定性引擎**（`statcheck` · `spss` · `kanon` · `tabround`），一套源码同时驱动 **Executable AI Agent Skill**、**7 工具本地 MCP Server**、**零配置 CLI** 与 **零上传浏览器工作台**。

[**在线纯本地网页版（零上传）**](https://byhenryz.github.io/lablint/) · [**English README**](README.md) · [**Agent Skill 定义**](skills/lablint/SKILL.md)

---

## 为什么做 LabLint？

现在科研人用 Claude Code / Codex / Cursor 写论文、审稿、处理数据时，有两个最致命的痛点：

1. **大模型算统计会产生幻觉**：让 AI 直接核对论文里的 $t / F / \chi^2 / r$ 和 $p$ 值，或者配平四舍五入后总计变成 `99.99%` 的表格，模型经常一本正经算错。
2. **敏感数据绝不能上传云端**：医院、心理学、问卷导出的 SPSS `.sav` 或含受试者信息的 `.csv` 数据，既不想花几千块装 SPSS，也绝对不敢直接喂给云端大模型或传到在线转换网站。

**LabLint 用 100% 纯 TypeScript 本地确定性引擎同时解决这两个死穴**（无需安装 R、Python 虚拟环境、IBM SPSS 或 Java 桌面软件）：

| 核心模块 | 解决什么科研痛点 | 底层引擎与权威对拍 |
| --- | --- | --- |
| **01. 论文 p 值审稿** (`statcheck`) | 拖入 `.pdf` / `.docx` / `.tex` / `.md` 或粘贴中/英文论文段落，精确揪出计算矛盾与跨越 $\alpha=0.05$ 的结论反转（`DecisionError`） | 高精度特殊函数 + 精确十进制舍入区间 `[p_lo, p_hi]` + LaTeX 与中文全角标点原生解析 + 一键复制审稿核查意见；对标 R `statcheck 1.6.1` 与 `scipy.stats` |
| **02. 免装 SPSS 本地读取** (`spss`) | 无需安装 SPSS，零上传读取 `.sav` / `.zsav` 变量字典、值编码标签、描述性统计（Mean ± SD）与缺失分布 | 纯 TS `$FL2`/`$FL3` 二进制解析（大小端、UTF-8 与按需懒加载 GBK/GB18030/Big5/Windows 编码、超长字符串）；对标 ReadStat & PSPP |
| **03. 数据隐私审计与脱敏** (`kanon`) | 给临床/问卷数据先脱敏再喂给 AI，或满足 Nature / OSF 开源数据要求 | 确定性 Mondrian $k$-匿名 / 多样性及熵 $l$-多样性 / $t$-相近性 + 独立逐行核验 + **自动推断隐私 Schema** + 脱敏前后逐格对比 |
| **04. 二维表格精确配平** (`tabround`) | 直接从 Excel / Word / SPSS / Markdown 粘贴表格，解决四舍五入后行和、列和、总计变成 `99.99%` 的尴尬 | `BigInt` 精确网络流 $L_1$ 最小误差受控舍入 + 交互点击锁定单元格 + 普通四舍五入对比 + **一键导出 LaTeX `booktabs` 三线表**；对拍 Google OR-Tools CP-SAT |

---

## 60 秒快速上手

### 1. 一键安装为 AI Agent Skill（Claude Code · Codex · Cursor）

```bash
npx lablint install-skill --target all
```

装好之后，你可以直接对 Claude Code / Codex / Cursor 说：
- *“帮我用 LabLint 检查 `manuscript.pdf` 里的所有统计 p 值有没有算错”*
- *“先不要读原始行，用 LabLint 隐私安全地查看 `clinical.sav` 的变量字典，再按 k=5 脱敏后给我分析”*
- *“把 `table2.csv` 保留 2 位小数精确配平到 100.00%，输出 LaTeX 三线表”*

### 2. 接入本地 MCP Server（7 个隐私优先工具）

将下面配置写入 Claude Desktop / Claude Code / Cursor / Codex 的 MCP 配置文件：

```json
{
  "mcpServers": {
    "lablint": {
      "command": "npx",
      "args": ["-y", "lablint", "mcp"]
    }
  }
}
```

### 3. 命令行直接使用（CLI）

```bash
# 检查论文统计一致性（支持 .pdf / .docx / .tex / .md / .txt / .csv）
npx lablint check-stats manuscript.pdf --alpha 0.05

# 隐私安全查看 SPSS 字典与缺失值统计（零原始个体行输出）
npx lablint inspect-sav clinical.sav

# 本地导出 SPSS 为 CSV + 变量字典
npx lablint export-sav clinical.sav --out ./exported

# 自动推断隐私 Schema、执行审计与脱敏，并生成可附论文补充材料的合规证书
npx lablint audit-privacy cohort.csv --k 3 --distinct-l 2
npx lablint anonymize cohort.csv --out cohort_anon.csv --k 3 --distinct-l 2

# 精确配平二维表并导出 LaTeX 三线表
npx lablint round-table crosstab.csv --decimals 2 --preserve-zero --format latex

# 投稿前一键全目录体检
npx lablint preflight ./study-folder --alpha 0.05 --k 3
```

### 4. 打开浏览器直接用（零安装 · 零上传）

访问 **[https://byhenryz.github.io/lablint/](https://byhenryz.github.io/lablint/)**，支持右上角一键切换 **中文 / EN** 与深浅主题，每个模块都内置**一键载入示例**，断网也能正常跑。

---

## 开发与贡献

全仓为清晰可读的 **100% 严格 TypeScript**，无需任何特殊编译链：

```bash
npm install
npm run typecheck
npm test          # 运行引擎单测 + CLI 端到端测试 + 真实 stdio MCP 集成测试
npm run dev:web   # 本地启动网页工作台 http://localhost:4173
npm run build     # 构建 CLI/MCP (dist/) 与静态网页版 (dist-web/)
```

## 开源协议

Apache-2.0 © [Henry Z (@byhenryz)](https://github.com/byhenryz)
