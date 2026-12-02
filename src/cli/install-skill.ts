import { cpSync, existsSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type SkillTarget = "claude" | "codex" | "agents" | "cursor" | "all";

export interface InstallSkillResult {
  installed: Array<{ target: string; destination: string }>;
  mcpConfigSnippet: string;
}

function findBundledSkillDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "..", "..", "skills", "lablint"),
    path.resolve(here, "..", "skills", "lablint"),
  ];
  for (const c of candidates) {
    if (existsSync(path.join(c, "SKILL.md"))) {
      return c;
    }
  }
  throw new Error(
    `Could not locate bundled skills/lablint/SKILL.md. Searched: ${candidates.join(", ")}`,
  );
}

export function installLabLintSkill(
  target: SkillTarget = "agents",
  homeDir = os.homedir(),
  cwd = process.cwd(),
): InstallSkillResult {
  const srcDir = findBundledSkillDir();
  const targets: Array<{ name: string; dest: string }> = [];

  if (target === "claude" || target === "all") {
    targets.push({
      name: "claude",
      dest: path.join(homeDir, ".claude", "skills", "lablint"),
    });
  }
  if (target === "codex" || target === "all") {
    targets.push({
      name: "codex",
      dest: path.join(homeDir, ".codex", "skills", "lablint"),
    });
  }
  if (target === "agents" || target === "all") {
    targets.push({
      name: "agents",
      dest: path.join(homeDir, ".agents", "skills", "lablint"),
    });
  }
  if (target === "cursor" || target === "all") {
    targets.push({
      name: "cursor",
      dest: path.join(cwd, ".cursor", "skills", "lablint"),
    });
  }

  const installed: Array<{ target: string; destination: string }> = [];
  for (const t of targets) {
    mkdirSync(path.dirname(t.dest), { recursive: true });
    cpSync(srcDir, t.dest, { recursive: true, force: true });
    installed.push({ target: t.name, destination: t.dest });
  }

  const mcpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        lablint: {
          command: "npx",
          args: ["-y", "lablint", "mcp"],
        },
      },
    },
    null,
    2,
  );

  return { installed, mcpConfigSnippet };
}
