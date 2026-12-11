import { execFileSync } from "node:child_process";

/**
 * 结构化写边界检查（取代不可靠的运行时文件锁）
 * 规则：仅 assemble/* 分支允许新增/修改 .meta / .scene / .prefab
 * 支持通过参数模拟测试：--simulate-branch <branch> --simulate-files "a.meta,b.ts"
 */
const args = process.argv.slice(2);
const warnOnly = args.includes("--warn-only");

function getArgValue(flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : null;
}

const simBranch = getArgValue("--simulate-branch");
const simFiles = getArgValue("--simulate-files");

function runGit(gitArgs) {
  return execFileSync("git", gitArgs, { encoding: "utf8" }).trim();
}

let branch = simBranch;
let changedFiles = [];

if (simBranch !== null && simFiles !== null) {
  changedFiles = simFiles.split(",").map((s) => s.trim()).filter(Boolean);
} else {
  try {
    branch = runGit(["rev-parse", "--abbrev-ref", "HEAD"]);
    const statusOut = runGit(["status", "--porcelain"]);
    changedFiles = statusOut
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => line.slice(3).trim().replace(/^"|"$/g, ""));
  } catch (err) {
    console.log("[SKIP] 当前目录尚未初始化 Git 仓库，跳过分支写边界校验。");
    process.exit(0);
  }
}

const isAssemblyBranch = branch.startsWith("assemble/") || branch === "main";
const protectedRegex = /\.(meta|scene|prefab)$/i;
const forbiddenStagingBypass = /^assets\/raw_import\//i;

const violations = [];
for (const f of changedFiles) {
  const norm = f.replace(/\\/g, "/");
  if (forbiddenStagingBypass.test(norm)) {
    violations.push(`禁止写入 assets/raw_import/（请改用仓库外层 staging/inbox/）: ${norm}`);
  }
  if (!isAssemblyBranch && protectedRegex.test(norm)) {
    violations.push(`当前分支 '${branch}' 非 assemble/* 装配分支，禁止修改引擎元数据/场景文件: ${norm}`);
  }
}

if (violations.length > 0) {
  const tag = warnOnly ? "[WARN]" : "[BLOCKED]";
  console.error(`${tag} 检测到结构化写边界违规（共 ${violations.length} 项）:`);
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(warnOnly ? 0 : 1);
}

console.log(`[OK] 分支写边界校验通过（分支: ${branch}，检查文件数: ${changedFiles.length}）`);
