import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

console.log("\n=== [Phase 0 - 验证 5/6] Codex 订阅态、Worktree detached HEAD 与配额容量基线验证 ===");

const report = {
  openaiApiKeyPolluted: Boolean(process.env.OPENAI_API_KEY),
  codexInstalled: false,
  codexVersion: null,
  codexLoginStatus: null,
  generatedImagesDirExists: false,
  recommendedTier1ArtMode: "semi_auto_staging_gate",
  detachedHeadMitigation: "在 codex exec --worktree 结束后执行 `git switch -c codex/<ticket-id>` 再推送 PR"
};

if (report.openaiApiKeyPolluted) {
  console.error("[WARN] 检测到当前环境设置了 OPENAI_API_KEY！为遵守零额外 API 账单红线，请取消该变量并仅使用 ChatGPT 订阅登录。");
} else {
  console.log("[OK] 环境变量未设置 OPENAI_API_KEY，避免误触发按量 API 计费。");
}

const ver = spawnSync("codex", ["--version"], { encoding: "utf8", shell: true });
if (ver.status === 0) {
  report.codexInstalled = true;
  report.codexVersion = (ver.stdout || "").trim();
  console.log(`[OK] Codex CLI 版本: ${report.codexVersion}`);

  const login = spawnSync("codex", ["login", "status"], { encoding: "utf8", shell: true });
  report.codexLoginStatus = ((login.stdout || "") + " " + (login.stderr || "")).trim();
  console.log(`[INFO] codex login status: ${report.codexLoginStatus}`);
} else {
  console.log("[WARN] 本机 PATH 未检测到 codex CLI，请确认已安装 Codex CLI 后重跑验证 5。");
}

const genImgDir = path.join(os.homedir(), ".codex", "generated_images");
report.generatedImagesDirExists = fs.existsSync(genImgDir);
console.log(`[INFO] ~/.codex/generated_images 存在性: ${report.generatedImagesDirExists}（v3.3 默认锁定半自动入库闸口，不依赖无头自动抓图）`);

// 初始化配额容量台账（审核第 15 项）
const ledgerPath = path.join(ROOT, "tools", "quota-ledger.json");
if (!fs.existsSync(ledgerPath)) {
  const initialLedger = {
    schema_version: "1.0.0",
    note: "Phase 0 试点一周内记录真实消耗，用于反推最大安全并发 Worktree 数量 N_max",
    assumptions: {
      safeDailyBudgetRatio: 0.7,
      hardMaxConcurrentWorktrees: 3
    },
    samples: [
      {
        ticketId: "PHASE0-EXAMPLE-01",
        type: "code_pr",
        netLines: 140,
        durationMinutes: 6,
        estimatedQuotaPct: 2.5,
        retries: 0
      }
    ]
  };
  fs.writeFileSync(ledgerPath, JSON.stringify(initialLedger, null, 2) + "\n", "utf8");
  console.log(`[OK] 已初始化配额容量测算台账: tools/quota-ledger.json`);
}

fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "reports", "phase0-05-codex-quota.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
console.log("[PASS] 验证 5 报告已输出至 reports/phase0-05-codex-quota.json");
