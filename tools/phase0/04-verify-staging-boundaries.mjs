import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

console.log("\n=== [Phase 0 - 验证 4/6] staging 隔离区、旁挂 .prov.json 溯源与分支写边界验证 ===");

// 1. 生成一个最小合法 1x1 透明 RGBA PNG 放入 staging/inbox/
const minimalRgbaPngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPgPAAEDAQAIicLsAAAABJRU5ErkJggg==";
const sampleInbox = path.join(ROOT, "staging", "inbox", "phase0_sample_sprite.png");
fs.mkdirSync(path.dirname(sampleInbox), { recursive: true });
fs.writeFileSync(sampleInbox, Buffer.from(minimalRgbaPngBase64, "base64"));

// 2. 运行跨平台 Node 入库闸口脚本
execFileSync(
  process.execPath,
  [
    path.join(ROOT, "tools", "ingest-staging-asset.mjs"),
    "--input", "staging/inbox/phase0_sample_sprite.png",
    "--target-subdir", "phase0/art",
    "--tier", "tier1_core_art",
    "--tool", "codex_builtin_image_gen",
    "--origin", "ai_pregenerated",
    "--prompt-summary", "Phase 0 synthetic 1x1 transparent PNG verification"
  ],
  { cwd: ROOT, stdio: "inherit" }
);

// 3. 验证 L3 确定性体检能验证该旁挂文件哈希
execFileSync(process.execPath, [path.join(ROOT, "tools", "audit-cocos-project.mjs")], {
  cwd: ROOT,
  stdio: "inherit"
});

// 4. 验证非 assemble/* 分支改 .meta / .scene 必被拦截（应返回退出码 1）
const blockedRun = spawnSync(
  process.execPath,
  [
    path.join(ROOT, "tools", "check-branch-boundaries.mjs"),
    "--simulate-branch", "feat/combat-logic",
    "--simulate-files", "packages/domain-core/src/engine.ts,assets/presentation/scripts/Phase0DemoView.ts.meta"
  ],
  { cwd: ROOT, encoding: "utf8" }
);
if (blockedRun.status === 0) {
  throw new Error("失败：非装配分支修改 .meta 未被拦截！");
}
console.log("[OK] 模拟非装配分支修改 .meta 已被准确拦截。");

// 5. 验证 assemble/* 分支改 .meta / .scene 正常放行（应返回退出码 0）
const allowedRun = spawnSync(
  process.execPath,
  [
    path.join(ROOT, "tools", "check-branch-boundaries.mjs"),
    "--simulate-branch", "assemble/hero-prefab",
    "--simulate-files", "assets/presentation/prefabs/Hero.prefab,assets/presentation/prefabs/Hero.prefab.meta"
  ],
  { cwd: ROOT, encoding: "utf8" }
);
if (allowedRun.status !== 0) {
  throw new Error(`失败：装配分支被误拦截: ${allowedRun.stderr}`);
}
console.log("[OK] 模拟 assemble/* 装配分支修改 .prefab/.meta 正常放行。");
console.log("[PASS] 验证 4 全部通过！");
