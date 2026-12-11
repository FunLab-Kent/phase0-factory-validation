import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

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
    sidecarProvenance: { passed: true, checked: 0, errors: [] },
    sceneMetaIntegrity: { passed: true, checkedScenes: 0, errors: [] },
    releaseProbeStrip: { passed: true, scannedJsFiles: 0, errors: [] }
  }
};

// 1. 校验所有旁挂 .prov.json 哈希一致性（覆盖 staging/processed 与 assets/bundles）
for (const base of [path.join(ROOT, "staging", "processed"), path.join(ROOT, "assets", "bundles")]) {
  for (const f of walkFiles(base)) {
    if (!f.endsWith(".prov.json")) continue;
    report.checks.sidecarProvenance.checked++;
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

// 2. 确定性解析 .scene / .prefab JSON 结构（不依赖 LLM 猜测）
const assetsDir = path.join(ROOT, "assets");
const knownUuids = new Set();
for (const f of walkFiles(assetsDir)) {
  if (f.endsWith(".meta")) {
    try {
      const m = JSON.parse(fs.readFileSync(f, "utf8"));
      if (m.uuid) knownUuids.add(m.uuid);
    } catch {
      report.checks.sceneMetaIntegrity.passed = false;
      report.checks.sceneMetaIntegrity.errors.push(`非法 .meta JSON: ${path.relative(ROOT, f)}`);
    }
  }
}
for (const f of walkFiles(assetsDir)) {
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

// 3. 扫描 build/wechatgame 正式产物，强制断言无 __GAME_TEST_HOOK__ 残留（审核第 21 项）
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
