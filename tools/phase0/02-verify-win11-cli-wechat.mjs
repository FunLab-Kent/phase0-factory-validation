import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const runBuild = process.argv.includes("--run-build");

function loadDotEnv() {
  const envPath = path.join(ROOT, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

function getDirSizeBytes(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? getDirSizeBytes(p) : fs.statSync(p).size;
  }
  return total;
}

loadDotEnv();

console.log("\n=== [Phase 0 - 验证 2/6] Windows 11 + RTX 3050 环境、Cocos 3.8.8 CLI 与微信构建验证 ===");
console.log(`OS: ${os.platform()} ${os.release()} (${os.arch()}) | Node: ${process.version}`);

const report = {
  os: `${os.platform()} ${os.release()}`,
  node: process.version,
  cocosExeFound: false,
  wechatDevtoolsCliFound: false,
  gpuDetected: null,
  nvencSupported: false,
  buildExecuted: false,
  wechatMainPkgMb: null
};

// 1. 检查 CocosCreator.exe
const cocosExe = process.env.COCOS_CREATOR_EXE || "C:\\ProgramData\\cocos\\editors\\Creator\\3.8.8\\CocosCreator.exe";
report.cocosExeFound = fs.existsSync(cocosExe);
console.log(`[${report.cocosExeFound ? "OK" : "WARN"}] CocosCreator.exe: ${cocosExe}`);

// 2. 检查微信开发者工具 CLI
const wxCli = process.env.WECHAT_DEVTOOLS_CLI || "C:\\Program Files (x86)\\Tencent\\微信web开发者工具\\cli.bat";
report.wechatDevtoolsCliFound = fs.existsSync(wxCli);
console.log(`[${report.wechatDevtoolsCliFound ? "OK" : "WARN"}] 微信开发者工具 CLI: ${wxCli}`);

// 3. 探测 RTX 3050 GPU 与 FFmpeg NVENC
try {
  report.gpuDetected = execFileSync("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader"], { encoding: "utf8" }).trim();
  console.log(`[OK] 检测到独立显卡: ${report.gpuDetected}`);
} catch {
  console.log("[WARN] 未检测到 nvidia-smi（若在非本机或无显卡环境可忽略）");
}

try {
  const encoders = execFileSync("ffmpeg", ["-hide_banner", "-encoders"], { encoding: "utf8" });
  report.nvencSupported = encoders.includes("h264_nvenc");
  console.log(`[OK] FFmpeg NVENC 硬编可用: ${report.nvencSupported}`);
} catch {
  console.log("[WARN] FFmpeg 未安装或未加入 PATH");
}

// 4. 若指定 --run-build，实跑 Cocos 3.8.8 CLI 构建微信小游戏并审计 4MB 主包红线
if (runBuild) {
  if (!report.cocosExeFound) {
    console.error("[FAIL] 找不到 CocosCreator.exe，请先在 .env 中设置正确的 COCOS_CREATOR_EXE 路径。");
    process.exit(1);
  }
  const profilePath = path.join(ROOT, "build-profiles", "wechatgame.json");
  console.log(`[INFO] 开始调用 Cocos Creator 3.8.8 CLI 构建微信小游戏...`);
  const t0 = Date.now();
  const buildRes = spawnSync(cocosExe, ["--project", ROOT, "--build", `configPath=${profilePath}`], { stdio: "inherit" });
  if (buildRes.status !== 0 && buildRes.status !== 36) {
    console.error(`[FAIL] Cocos 3.8.8 CLI 构建失败，退出码: ${buildRes.status}`);
    process.exit(buildRes.status || 1);
  }
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  report.buildExecuted = true;

  const outDir = path.join(ROOT, "build", "wechatgame");
  const totalBytes = getDirSizeBytes(outDir);
  const remoteBytes = getDirSizeBytes(path.join(outDir, "remote"));
  const subpkgBytes = getDirSizeBytes(path.join(outDir, "subpackages"));
  const mainPkgMb = Number(((totalBytes - remoteBytes - subpkgBytes) / (1024 * 1024)).toFixed(2));
  report.wechatMainPkgMb = mainPkgMb;

  console.log(`[OK] 构建完成（耗时 ${elapsedSec}s），估算微信主包体积: ${mainPkgMb} MB (红线 <= 4.00 MB)`);
  if (mainPkgMb > 4.0) {
    console.error("[FAIL] 微信小游戏主包超过 4MB 红线！");
    process.exit(1);
  }
} else {
  console.log("[INFO] 当前为环境预检模式。填好 .env 并用 Cocos 3.8.8 初始化工程后，运行 `npm run phase0:2 -- --run-build` 实跑 CLI 构建与 4MB 审计。");
}

fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "reports", "phase0-02-win11-cli.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
console.log("[PASS] 验证 2 报告已输出至 reports/phase0-02-win11-cli.json");
