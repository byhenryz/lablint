export const SAMPLE_PAPER_PROSE = `Study 1: Sleep Intervention and Affective Reactivity (Draft Excerpt)

Primary outcome: Participants in the CBT-I group showed lower evening distress than controls, t(48) = 2.41, d = 0.68, p = .020.
Rounding-boundary check: The secondary cortisol contrast was t(28) = 2.05, p = .049 (consistent once rounding bounds are respected).
Critical error (copied from wrong table): Baseline age did not differ between arms, t(28) = 2.20, p = .40.
LaTeX-formatted chi-square test: $\\chi^2(2, N = 120) = 9.45, \\textit{p} < .01$.
Inconsistent ANOVA: Group × Time interaction was reported as F(2, 57) = 4.12, p = .001.
Correlation: Sleep efficiency correlated with next-day mood, r(62) = .34, p = .006.
`;

export const SAMPLE_PAPER_PROSE_ZH = `研究一：认知行为睡眠干预（CBT-I）对情绪反应性的影响（初稿节选）

主要结局：CBT-I 干预组晚间情绪困扰显著低于对照组，t(48) = 2.41, d = 0.68, p = .020。
舍入边界验算（防误报）：次要指标皮质醇差异为 t(28) = 2.05, p = .049（按精确舍入区间实为相容）。
关键笔误（疑从错表复制）：两组基线年龄差异无统计学意义，t(28) = 2.20, p = .40。
LaTeX 公式卡方检验：$\\chi^2(2, N = 120) = 9.45, \\textit{p} < .01$。
方差分析 p 值偏差：组别 × 时间交互效应报告为 F(2, 57) = 4.12, p = .001。
相关性检验：睡眠效率与次日情绪显著正相关，r(62) = .34, p = .006。
`;

export const SAMPLE_MEDICAL_CSV = `patient_id,age,zip,ward,diagnosis
P001,24,10001,North,Insomnia
P002,25,10002,North,Anxiety
P003,26,10003,North,Depression
P004,28,10004,North,Insomnia
P005,31,10011,South,Anxiety
P006,33,10012,South,Depression
P007,34,10013,South,Insomnia
P008,36,10014,South,Anxiety
P009,42,20001,East,Depression
P010,45,20002,East,Insomnia
P011,47,20003,East,Anxiety
P012,49,20004,East,Depression
`;

export const SAMPLE_MEDICAL_CSV_ZH = `病历号,年龄,邮编,病区,诊断
P001,24,10001,北区,失眠障碍
P002,25,10002,北区,焦虑障碍
P003,26,10003,北区,抑郁发作
P004,28,10004,北区,失眠障碍
P005,31,10011,南区,焦虑障碍
P006,33,10012,南区,抑郁发作
P007,34,10013,南区,失眠障碍
P008,36,10014,南区,焦虑障碍
P009,42,20001,东区,抑郁发作
P010,45,20002,东区,失眠障碍
P011,47,20003,东区,焦虑障碍
P012,49,20004,东区,抑郁发作
`;

export const SAMPLE_CROSSTAB_CSV = `,Control,CBT-I,Waitlist
Mild,14.244,18.344,10.744
Moderate,11.644,15.544,9.644
Severe,7.144,6.844,5.848
`;

export const SAMPLE_CROSSTAB_CSV_ZH = `,对照组,CBT-I干预组,候补组
轻度症状,14.244,18.344,10.744
中度症状,11.644,15.544,9.644
重度症状,7.144,6.844,5.848
`;

export const SAMPLE_SAV_BASE64 =
  "JEZMMkAoIykgU1BTUyBEQVRBIEZJTEUgLSBodHRwczovL2dpdGh1Yi5jb20vV2l6YXJkTWFjL1JlYWRTdGF0IAIAAAAEAAAAAQAAAAAAAAAFAAAAAAAAAAAAWUAyMyBPY3QgMjYyMzoyMTo1NzAxIEpBTiAyNjAwOjAwOjAwICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAAAAACAAAAAAAAAAEAAAABAAAAAggFAAIIBQBTQ09SRSAgIAYAAADlvpfliIYAAAAAAAAAwFhAAgAAAAcAAAABAAAAAAAAAAAHAQAABwEAU1VCSkVDVF8MAAAA56CU56m257yW5Y+3AgAAAAoAAAAAAAAAAAAAAAAKAQAACgEATk9URSAgICACAAAA/////wAAAAAAAAAAAR0BAAEdAQAgICAgICAgIAMAAAADAAAAAAAAAAAA8D8BQSAgICAgIAAAAAAAAABAAUIgICAgICAAAAAAAMBYQAnmnKrlm57nrZQgICAgICAEAAAAAQAAAAEAAAAHAAAAAwAAAAQAAAAIAAAAFAAAAAAAAAAAAAAA/////wEAAAABAAAAAgAAAOn9AAAHAAAABAAAAAgAAAADAAAA////////7//////////vf/7//////+//BwAAAAsAAAAEAAAACQAAAAAAAAAIAAAAAQAAAAAAAAAIAAAAAAAAAAAAAAAIAAAAAAAAAAcAAAANAAAAAQAAACsAAABTQ09SRT1zY29yZQlTVUJKRUNUXz1zdWJqZWN0X2NvZGUJTk9URT1ub3RlBwAAABAAAAAIAAAAAgAAAAEAAAAAAAAABQAAAAAAAADnAwAAAAAAAGX9/f4AAAAAMDAxMiAgICB4LHkgICAgIGb9/f4AAAAATkEgICAgICBhImIgICAgIMf9/f0AAAAAXE4gICAgICBsaW5lCmJyZWFrICAgICAg//79/gAAAABvayAgICAgIP39/f78AAAAAAAAAAAAHUDlsL7nqbogIOS4reaWhyAg";

export function getSampleSavBytes(): Uint8Array {
  const bin = atob(SAMPLE_SAV_BASE64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}
