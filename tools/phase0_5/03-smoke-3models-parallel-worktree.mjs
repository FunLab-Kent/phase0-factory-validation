import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const liveMode = process.argv.includes("--live");
const includeMimoPro = process.argv.includes("--with-mimo-pro");

console.log("\n=== [Phase 0.5 - 冒烟 3/3] 三模型并发隔离 Worktree（DeepSeek Flash + Kimi K3 + MiMo Flash/Pro）实测 ===");
if (!liveMode) {
  console.log("[INFO] 当前为并发 Worktree 隔离 Dry-Run 模式（零 API 消耗）。加 `-- --live` 触发三路真实并发冒烟（可选加 `--with-mimo-pro` 顺测 Pro 档超时与响应）。");
}

const jobs = [
  {
    role: "coder_primary",
    ticket: "P05-DS-LOGIC",
    task: "在 packages/domain-core/src/ 下创建 smoke-ds.ts，导出纯函数 `export const DS_SMOKE_OK = true;`。不碰其他目录。"
  },
  {
    role: "ui_interaction",
    ticket: "P05-KIMI-UI",
    task: '在 ui/ 下创建 phase05-tokens-smoke.json，写入最小合法 JSON `{ "accent": "#FF6B35", "safeAreaTopPx": 44 }`。禁止创建任何 .meta。'
  },
  {
    role: "tester_standard",
    ticket: "P05-MIMO-TEST",
    task: "在 tests/sim/ 下创建 phase05-mimo.test.ts，编写 1 条最小 Vitest 断言验证 `1 + 1 === 2` 且不调用 Math.random()。"
  }
];

if (includeMimoPro) {
  jobs.push({
    role: "tester_deep",
    ticket: "P05-MIMO-PRO",
    task: "在 tests/sim/ 下创建 phase05-mimo-pro.test.ts，编写 1 条最小 Vitest 断言验证 `migrateState` 拒绝非法 schemaVersion。"
  });
}

function runWorkerAsync(job) {
  return new Promise((resolve) => {
    const args = [
      path.join(ROOT, "tools", "run-dsh-worker.mjs"),
      "--role", job.role,
      "--ticket", job.ticket,
      "--task", job.task
    ];
    if (!liveMode) args.push("--dry-run");

    const t0 = Date.now();
    const child = spawn(process.execPath, args, {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString(); });
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.on("close", (code) => {
      resolve({
        role: job.role,
        ticket: job.ticket,
        exitCode: code,
        durationSec: Number(((Date.now() - t0) / 1000).toFixed(2)),
        stdoutTail: stdout.slice(-600),
        stderrTail: stderr.slice(-600)
      });
    });
  });
}

const results = await Promise.all(jobs.map(runWorkerAsync));
const allOk = results.every((r) => r.exitCode === 0);

const summary = {
  timestamp: new Date().toISOString(),
  liveMode,
  includeMimoPro,
  parallelCount: jobs.length,
  allPassed: allOk,
  results
};

fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
fs.writeFileSync(
  path.join(ROOT, "reports", "phase0_5-dsh-summary.json"),
  JSON.stringify(summary, null, 2) + "\n",
  "utf8"
);

console.log(JSON.stringify(summary, null, 2));
if (!allOk) {
  console.error("[FAIL] 并发冒烟存在失败项，请检查 reports/phase0_5-dsh-summary.json 与 reports/dsh-workers/");
  process.exit(1);
}
console.log(`[PASS] 冒烟 3 通过！${jobs.length} 路隔离 Worktree 并发无冲突完成。`);
