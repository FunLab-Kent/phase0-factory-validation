import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const MEDIA_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".webp", ".mp3", ".ogg", ".wav", ".aac", ".ttf", ".otf", ".woff2", ".mp4"
]);

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

const report = {
  timestamp: new Date().toISOString(),
  checks: {
    sidecarProvenance: { passed: true, checkedSidecars: 0, checkedMediaAssets: 0, errors: [] },
    sceneMetaIntegrity: { passed: true, checkedScenes: 0, errors: [] },
    releaseProbeStrip: { passed: true, scannedJsFiles: 0, errors: [] }
  }
};

// 1A. 正向校验：所有旁挂 .prov.json 必须有对应资产且 SHA-256 匹配
for (const base of [path.join(ROOT, "staging", "processed"), path.join(ROOT, "assets")]) {
  for (const f of walkFiles(base)) {
    if (!f.endsWith(".prov.json")) continue;
    report.checks.sidecarProvenance.checkedSidecars++;
    const assetPath = f.slice(0, -".prov.json".length);
    if (!fs.existsSync(assetPath)) {
      report.checks.sidecarProvenance.passed = false;
      report.checks.sidecarProvenance.errors.push(`孤立旁挂溯源文件（缺少对应资产）: ${path.relative(ROOT, f)}`);
      continue;
    }
    const prov = JSON.parse(fs.readFileSync(f, "utf8"));
    const actualHash = sha256File(assetPath);
    if (prov.sha256 !== actualHash) {
      report.checks.sidecarProvenance.passed = false;
      report.checks.sidecarProvenance.errors.push(`资产 SHA-256 哈希不匹配: ${path.relative(ROOT, assetPath)}`);
    }
  }
}

// 1B. 反向校验（Phase 0 复盘加固）：assets/ 下所有非 style_bible 媒体资产必须存在同名 .prov.json
const assetsDir = path.join(ROOT, "assets");
for (const f of walkFiles(assetsDir)) {
  const rel = path.relative(ROOT, f).replace(/\\/g, "/");
  if (rel.startsWith("assets/style_bible/")) continue;
  const ext = path.extname(f).toLowerCase();
  if (!MEDIA_EXTENSIONS.has(ext)) continue;
  report.checks.sidecarProvenance.checkedMediaAssets++;
  const provPath = `${f}.prov.json`;
  if (!fs.existsSync(provPath)) {
    report.checks.sidecarProvenance.passed = false;
    report.checks.sidecarProvenance.errors.push(`媒体资产缺少旁挂溯源文件 (.prov.json): ${rel}`);
  }
}

// 2. 确定性解析 .scene / .prefab / .meta JSON 结构
for (const f of walkFiles(assetsDir)) {
  if (f.endsWith(".meta")) {
    try {
      JSON.parse(fs.readFileSync(f, "utf8"));
    } catch {
      report.checks.sceneMetaIntegrity.passed = false;
      report.checks.sceneMetaIntegrity.errors.push(`非法 .meta JSON: ${path.relative(ROOT, f)}`);
    }
  }
  if (f.endsWith(".scene") || f.endsWith(".prefab")) {
    report.checks.sceneMetaIntegrity.checkedScenes++;
    try {
      const arr = JSON.parse(fs.readFileSync(f, "utf8"));
      if (!Array.isArray(arr)) throw new Error("根节点应为数组");
    } catch (e) {
      report.checks.sceneMetaIntegrity.passed = false;
      report.checks.sceneMetaIntegrity.errors.push(`损坏的场景/Prefab JSON: ${path.relative(ROOT, f)} (${e.message})`);
    }
  }
}

// 3. 扫描 build/wechatgame 正式产物，强制断言无 __GAME_TEST_HOOK__ 残留
const wxBuildDir = path.join(ROOT, "build", "wechatgame");
if (fs.existsSync(wxBuildDir)) {
  for (const f of walkFiles(wxBuildDir)) {
    if (!f.endsWith(".js")) continue;
    report.checks.releaseProbeStrip.scannedJsFiles++;
    const content = fs.readFileSync(f, "utf8");
    if (content.includes("__GAME_TEST_HOOK__")) {
      report.checks.releaseProbeStrip.passed = false;
      report.checks.releaseProbeStrip.errors.push(`正式构建产物残留测试探针 __GAME_TEST_HOOK__: ${path.relative(ROOT, f)}`);
    }
  }
}

fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "reports", "l3-audit-report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");

const allPassed = Object.values(report.checks).every((c) => c.passed);
console.log(JSON.stringify(report, null, 2));
if (!allPassed) {
  console.error("[FAIL] L3 确定性工程体检未通过，详见 reports/l3-audit-report.json");
  process.exit(1);
}
console.log("[OK] L3 确定性工程体检全部通过");
