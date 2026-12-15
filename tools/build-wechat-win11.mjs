import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function getDirSizeBytes(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += getDirSizeBytes(full);
    else total += fs.statSync(full).size;
  }
  return total;
}

const dryRun = process.argv.includes("--dry-run");
const factoryCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "factory.config.json"), "utf8"));
const maxMainMb = factoryCfg?.budgets?.wechatMainPackageMaxMb ?? 4.0;
const profilePath = path.join(ROOT, "build-profiles", "wechatgame.json");
const cocosExe =
  process.env.COCOS_CREATOR_EXE ||
  "C:\\Users\\Kent\\AppData\\Local\\Programs\\Cocos\\Creator\\3.8.8-010512\\CocosCreator.exe";

if (!fs.existsSync(profilePath)) {
  console.error(`[FAIL] 缺少微信小游戏构建配置: ${profilePath}`);
  process.exit(1);
}

const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));
const separateEngine = Boolean(profile?.packages?.wechatgame?.separateEngine);
if (!separateEngine) {
  console.warn("[WARN] build-profiles/wechatgame.json 未开启 separateEngine: true，可能导致主包超过 4.00 MB 红线！");
}

const report = {
  timestamp: new Date().toISOString(),
  cocosExe,
  cocosExeFound: fs.existsSync(cocosExe),
  profilePath: path.relative(ROOT, profilePath),
  separateEngine,
  maxMainPackageMb: maxMainMb,
  dryRun,
  exitCode: null,
  elapsedSec: 0,
  wechatMainPkgMb: null,
  passed: false
};

if (dryRun) {
  console.log(`[DRY-RUN] CocosCreator.exe 存在: ${report.cocosExeFound} (${cocosExe})`);
  console.log(`[DRY-RUN] separateEngine=${separateEngine}, 主包红线 <= ${maxMainMb} MB`);
  report.passed = report.cocosExeFound && separateEngine;
} else {
  if (!report.cocosExeFound) {
    console.error(`[FAIL] 找不到 CocosCreator.exe: ${cocosExe}，请配置环境变量 COCOS_CREATOR_EXE`);
    process.exit(1);
  }
  console.log("[BUILD] 开始调用 Windows 11 Cocos Creator 3.8.8 CLI 构建微信小游戏...");
  const t0 = Date.now();
  const res = spawnSync(cocosExe, ["--project", ROOT, "--build", `configPath=${profilePath}`], {
    cwd: ROOT,
    stdio: "inherit",
    shell: false,
    windowsHide: true
  });
  report.elapsedSec = Number(((Date.now() - t0) / 1000).toFixed(1));
  report.exitCode = res.status;

  // Cocos Creator 3.8.x CLI 官方构建成功退出码为 36（兼容 0）
  if (res.status !== 0 && res.status !== 36) {
    console.error(`[FAIL] Cocos 3.8.8 CLI 构建失败，退出码: ${res.status}`);
    process.exit(res.status || 1);
  }

  const outDir = path.join(ROOT, "build", "wechatgame");
  const totalBytes = getDirSizeBytes(outDir);
  const remoteBytes = getDirSizeBytes(path.join(outDir, "remote"));
  const subpkgBytes = getDirSizeBytes(path.join(outDir, "subpackages"));
  const mainPkgMb = Number(((totalBytes - remoteBytes - subpkgBytes) / (1024 * 1024)).toFixed(2));
  report.wechatMainPkgMb = mainPkgMb;
  report.passed = mainPkgMb <= maxMainMb;

  console.log(`[OK] 微信小游戏 CLI 构建完成（exit=${res.status}, 耗时 ${report.elapsedSec}s），主包体积: ${mainPkgMb} MB (红线 <= ${maxMainMb} MB)`);
  if (!report.passed) {
    console.error(`[FAIL] 微信小游戏主包 (${mainPkgMb} MB) 超过 ${maxMainMb} MB 红线！`);
    process.exit(1);
  }
}

fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "reports", "wechat-build-report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
console.log("[PASS] 微信构建报告已写入 reports/wechat-build-report.json");
