import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const ALLOWED_PROJECT_TYPES = new Set([
  "miniGame",
  "miniProgram",
  "miniGamePlugin",
  "miniProgramPlugin"
]);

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

function sanitizeErrorText(text, secrets = []) {
  let out = String(text || "");
  for (const s of secrets) {
    if (s && s.length >= 6) {
      out = out.split(s).join("[REDACTED]");
    }
  }
  return out
    .replace(/\bwx[a-f0-9]{16}\b/gi, "[REDACTED_APPID]")
    .replace(/-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]")
    .replace(/(privateKey(?:Path)?|appid|access_token|token|secret)\s*[:=]\s*["']?([^"'\s\r\n,}\]]+)/gi, "$1=[REDACTED]");
}

function checkNode25BrokenWebStorage() {
  const major = Number(process.versions.node.split(".")[0]);
  const hasLocalStorage = typeof globalThis.localStorage !== "undefined";
  const brokenGetItem = hasLocalStorage && typeof globalThis.localStorage?.getItem !== "function";
  return {
    major,
    broken: major >= 25 && brokenGetItem
  };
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
const projectType = String(args["project-type"] || process.env.WECHAT_PROJECT_TYPE || "miniGame");
const appid = process.env.WECHAT_APPID || "";
const keyPathEnv = process.env.WECHAT_PRIVATE_KEY_PATH || "";
const keyB64Env = process.env.WECHAT_PRIVATE_KEY_B64 || "";
const robot = Number(args.robot || process.env.WECHAT_UPLOAD_ROBOT || 1);
const version = String(args.version || process.env.WECHAT_UPLOAD_VERSION || `0.1.${Date.now().toString().slice(-6)}`);
const desc = String(args.desc || process.env.WECHAT_UPLOAD_DESC || "Automated Win11 Runner preview upload");

console.log("\n=== [WeChat Mini Game] miniprogram-ci 体验版上传闸口 ===");

if (!ALLOWED_PROJECT_TYPES.has(projectType)) {
  console.error(`[FAIL] 非法的 WECHAT_PROJECT_TYPE="${projectType}"，允许值: ${[...ALLOWED_PROJECT_TYPES].join(", ")}`);
  process.exit(1);
}

// 0. 检测 Node >= 25 不完整 globalThis.localStorage（规避 miniprogram-ci/dist/utils/debug.js 崩溃）
const wsCheck = checkNode25BrokenWebStorage();
if (wsCheck.broken) {
  const hint =
    `[WARN] 检测到 Node ${process.version} 暴露了不完整的 globalThis.localStorage（缺少可用的 getItem 函数），` +
    `直接运行 miniprogram-ci 会触发 "TypeError: r.getItem is not a function"。\n` +
    `       修复建议：\n` +
    `       1) 切换至 Node 22 LTS（CI Stage 2 已通过 actions/setup-node@v4 锁定 Node 22 LTS）；或\n` +
    `       2) 本地手动运行时改用: node --no-experimental-webstorage tools/upload-wechat-preview.mjs`;
  console.warn(hint);
  if (!dryRun) {
    console.error("[FAIL] 为防止 miniprogram-ci 运行期崩溃，已中止上传。请切换 Node 22 LTS 或添加 --no-experimental-webstorage 后重试。");
    process.exit(1);
  }
}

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
  node25WebStorageWarning: wsCheck.broken,
  dryRun,
  projectType,
  projectPath: path.relative(ROOT, projectPath),
  scannedJsFiles: jsFiles.length,
  probeStripPassed: true,
  miniprogramCiResolvedFrom: ciCheck.resolvedFrom,
  appidConfigured: hasValidAppId,
  privateKeyConfigured: hasKeySource,
  robot,
  version,
  uploaded: false,
  errorSummary: null
};

if (dryRun) {
  console.log(`[DRY-RUN] Node: ${process.version} | projectType: ${projectType} | miniprogram-ci: ${ciCheck.resolvedFrom || "未安装（请在 tools/wechat-ci 执行 npm install）"}`);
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
    type: projectType,
    projectPath,
    privateKeyPath: effectiveKeyPath,
    ignores: ["node_modules/**/*"]
  });

  console.log(`[UPLOAD] 开始上传微信体验版 (type=${projectType}, version=${version}, robot=${robot})...`);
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
  console.log("[PASS] 微信体验版上传成功！报告见 reports/wechat-upload-report.json");
} catch (err) {
  const errCode = err?.code ?? err?.errCode ?? null;
  const rawMsg = err?.message || String(err);
  const safeMsg = sanitizeErrorText(rawMsg, [appid, keyB64Env, effectiveKeyPath]);
  report.errorSummary = {
    code: errCode,
    message: safeMsg.slice(0, 800)
  };
  fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "reports", "wechat-upload-report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  console.error(`[FAIL] 微信体验版上传失败${errCode !== null ? ` (code=${errCode})` : ""}: ${report.errorSummary.message}`);
  console.error("[HINT] 若提示账号类型不匹配或 access_token/project type 相关错误，请核对 GitHub Variables 中的 WECHAT_PROJECT_TYPE（小游戏为 miniGame，小程序测试号为 miniProgram）及微信后台 IP 白名单与私钥匹配。");
  process.exit(1);
} finally {
  if (tmpKeyFile && fs.existsSync(tmpKeyFile)) {
    fs.rmSync(tmpKeyFile, { force: true });
  }
}
