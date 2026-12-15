import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) out[key] = true;
      else {
        out[key] = next;
        i++;
      }
    }
  }
  return out;
}

function walkJsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkJsFiles(full, out);
    else if (ent.name.endsWith(".js")) out.push(full);
  }
  return out;
}

function resolveMiniprogramCi() {
  const candidates = [
    path.join(ROOT, "tools", "wechat-ci", "node_modules", "miniprogram-ci"),
    path.join(ROOT, "node_modules", "miniprogram-ci")
  ];
  const req = createRequire(import.meta.url);
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return { mod: req(c), resolvedFrom: c };
    }
  }
  try {
    return { mod: req("miniprogram-ci"), resolvedFrom: "node_resolution" };
  } catch {
    return { mod: null, resolvedFrom: null };
  }
}

const args = parseArgs(process.argv.slice(2));
const dryRun = Boolean(args["dry-run"]);
const projectPath = path.resolve(ROOT, args.project || path.join("build", "wechatgame"));
const appid = process.env.WECHAT_APPID || "";
const keyPathEnv = process.env.WECHAT_PRIVATE_KEY_PATH || "";
const keyB64Env = process.env.WECHAT_PRIVATE_KEY_B64 || "";
const robot = Number(args.robot || process.env.WECHAT_UPLOAD_ROBOT || 1);
const version = String(args.version || process.env.WECHAT_UPLOAD_VERSION || `0.1.${Date.now().toString().slice(-6)}`);
const desc = String(args.desc || process.env.WECHAT_UPLOAD_DESC || "Automated Win11 Runner preview upload");

console.log("\n=== [WeChat Mini Game] miniprogram-ci 体验版上传闸口 ===");

// 1. 校验构建目录与探针零残留（无论 dry-run 还是实传都强制检查）
if (!fs.existsSync(projectPath)) {
  console.error(`[FAIL] 未找到构建产物目录: ${projectPath}，请先运行 build-wechat-win11.mjs`);
  process.exit(1);
}

const jsFiles = walkJsFiles(projectPath);
for (const jf of jsFiles) {
  const content = fs.readFileSync(jf, "utf8");
  if (content.includes("__GAME_TEST_HOOK__")) {
    console.error(`[FAIL] 安全红线阻断：产物 ${path.relative(ROOT, jf)} 残留 __GAME_TEST_HOOK__！`);
    process.exit(1);
  }
}
console.log(`[OK] Release 探针剔除断言通过（扫描 ${jsFiles.length} 个 JS 文件，0 处残留）。`);

const ciCheck = resolveMiniprogramCi();
const hasValidAppId = Boolean(appid && !appid.startsWith("wx_replace"));
const hasKeySource = Boolean((keyPathEnv && fs.existsSync(keyPathEnv)) || keyB64Env);

const report = {
  timestamp: new Date().toISOString(),
  nodeVersion: process.version,
  dryRun,
  projectPath: path.relative(ROOT, projectPath),
  scannedJsFiles: jsFiles.length,
  probeStripPassed: true,
  miniprogramCiResolvedFrom: ciCheck.resolvedFrom,
  appidConfigured: hasValidAppId,
  privateKeyConfigured: hasKeySource,
  robot,
  version,
  uploaded: false
};

if (dryRun) {
  console.log(`[DRY-RUN] Node: ${process.version} | miniprogram-ci: ${ciCheck.resolvedFrom || "未安装（请在 tools/wechat-ci 执行 npm ci）"}`);
  console.log(`[DRY-RUN] AppID 已配置: ${hasValidAppId} | 私钥已提供: ${hasKeySource} | robot=${robot}`);
  fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "reports", "wechat-upload-report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log("[PASS] 微信上传脚本 Dry-Run 预检完成，报告见 reports/wechat-upload-report.json");
  process.exit(0);
}

// 2. 真实上传前硬校验（严禁明文硬编码，仅从受控环境变量/Secret 读取）
if (!ciCheck.mod) {
  console.error("[FAIL] 未找到 miniprogram-ci，请先在 tools/wechat-ci/ 目录执行 `npm install --no-audit --no-fund`（锁定 2.1.31）。");
  process.exit(1);
}
if (!hasValidAppId) {
  console.error("[FAIL] 缺少有效环境变量 WECHAT_APPID（严禁硬编码在代码中）。");
  process.exit(1);
}
if (!hasKeySource) {
  console.error("[FAIL] 缺少微信上传私钥：请通过 CI Secret 注入 WECHAT_PRIVATE_KEY_B64 或本机受限路径 WECHAT_PRIVATE_KEY_PATH。");
  process.exit(1);
}

let tmpKeyFile = null;
let effectiveKeyPath = keyPathEnv;
try {
  if (!effectiveKeyPath && keyB64Env) {
    tmpKeyFile = path.join(os.tmpdir(), `wx-upload-${process.pid}-${Date.now()}.key`);
    fs.writeFileSync(tmpKeyFile, Buffer.from(keyB64Env, "base64"), { mode: 0o600 });
    effectiveKeyPath = tmpKeyFile;
  }

  const ci = ciCheck.mod;
  const project = new ci.Project({
    appid,
    type: "miniGame",
    projectPath,
    privateKeyPath: effectiveKeyPath,
    ignores: ["node_modules/**/*"]
  });

  console.log(`[UPLOAD] 开始上传微信小游戏体验版 (version=${version}, robot=${robot})...`);
  const uploadResult = await ci.upload({
    project,
    version,
    desc,
    robot,
    setting: {
      es6: false,
      minify: false
    },
    onProgressUpdate: () => {}
  });

  report.uploaded = true;
  report.subPackageInfo = uploadResult?.subPackageInfo || null;
  fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "reports", "wechat-upload-report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log("[PASS] 微信小游戏体验版上传成功！报告见 reports/wechat-upload-report.json");
} finally {
  if (tmpKeyFile && fs.existsSync(tmpKeyFile)) {
    fs.rmSync(tmpKeyFile, { force: true });
  }
}
