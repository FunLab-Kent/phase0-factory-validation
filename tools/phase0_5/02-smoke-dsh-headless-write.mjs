import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const liveMode = process.argv.includes("--live");

console.log("\n=== [Phase 0.5 - 冒烟 2/3] DSH CLI 无头 workspace-write 沙盒写入实测 ===");

const workerArgs = [
  path.join(ROOT, "tools", "run-dsh-worker.mjs"),
  "--role", "coder_primary",
  "--ticket", "PHASE05-HEADLESS-WRITE",
  "--task",
  "在 packages/domain-core/src/ 下新建极简文件 phase05-smoke.ts，仅导出一个纯函数 `export function addFixed(a: number, b: number): number { return Math.round((a + b) * 1000) / 1000; }`。禁止修改任何其他文件或 .meta。"
];

if (!liveMode) {
  workerArgs.push("--dry-run");
  console.log("[INFO] 当前为 Dry-Run 模式（不消耗 API 额度）。加 `-- --live` 执行真实 DeepSeek Flash 无头写入验证。");
}

const res = spawnSync(process.execPath, workerArgs, {
  cwd: ROOT,
  stdio: "inherit",
  windowsHide: true
});

if (res.status !== 0) {
  console.error("[FAIL] 冒烟 2 未通过！若因默认 read-only/审批拒绝失败，请先按 reports/dsh-default-config.yaml 定制受限 workspace-write headless profile。");
  process.exit(res.status || 1);
}

console.log("[PASS] 冒烟 2 通过！");
