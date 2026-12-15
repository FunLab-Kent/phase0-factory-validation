import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const REPORT_DIR = path.join(ROOT, "reports");
fs.mkdirSync(REPORT_DIR, { recursive: true });

console.log("\n=== [Phase 0.5 - 探测 1/3] DSH CLI 二进制、参数、Config Dump 与三模型配置核查 ===");

const dshBin = process.env.DSH_CLI_EXE || "dsh";
const basePatchPath = path.join(ROOT, ".dsh", "factory-headless.patch.yaml");

function runCmd(cmd, args) {
  return spawnSync(cmd, args, {
    cwd: ROOT,
    input: "",
    encoding: "utf8",
    shell: process.platform === "win32",
    timeout: 25000,
    windowsHide: true
  });
}

function redactSecrets(text) {
  return String(text || "")
    .replace(/(sk-[a-zA-Z0-9_-]{8,})/g, "[REDACTED_KEY]")
    .replace(/(Bearer\s+)[a-zA-Z0-9._-]{8,}/gi, "$1[REDACTED_TOKEN]")
    .replace(/((?:api[_-]?key|apiKey|secret|token|authorization|password|access[_-]?key)\s*[:=]\s*["']?)([^"'\s\r\n,}\]]+)/gi, (m, p1, p2) => {
      if (/^\$\{?[A-Z0-9_]+\}?$/.test(p2) || /^(null|true|false|DEEPSEEK_API_KEY|KIMI_CODING_API_KEY|XIAOMI_TOKEN_PLAN_CN_API_KEY)$/i.test(p2) || p2.startsWith("[REDACTED")) {
        return m;
      }
      return `${p1}[REDACTED]`;
    });
}

const probe = {
  timestamp: new Date().toISOString(),
  dshBinary: dshBin,
  whereOutput: null,
  version: null,
  helpSnippet: null,
  headlessHelpSnippet: null,
  dumpConfigSupported: false,
  dumpDefaultConfigSupported: false,
  basePatchVerified: false,
  detectedProviders: {
    deepseek: false,
    kimi: false,
    mimo: false
  },
  yamlPatchWarnings: [],
  actionItems: []
};

// 1. 定位 dsh 可执行路径
const whereCmd = process.platform === "win32" ? "where" : "which";
const whereRes = runCmd(whereCmd, [dshBin]);
if (whereRes.status === 0) {
  probe.whereOutput = whereRes.stdout.trim().split(/\r?\n/);
  console.log(`[OK] 定位到 DSH CLI: ${probe.whereOutput.join(" | ")}`);
} else {
  console.error(`[WARN] PATH 中未找到 '${dshBin}'。请设置环境变量 DSH_CLI_EXE 指向实际可执行文件。`);
  probe.actionItems.push("在 .env 或环境变量设置 DSH_CLI_EXE 指向本机 dsh 可执行文件");
}

// 2. 获取版本与帮助信息（顶层 + headless profile）
const verRes = runCmd(dshBin, ["--version"]);
if (verRes.status === 0) {
  probe.version = (verRes.stdout || verRes.stderr || "").trim();
  console.log(`[OK] DSH 版本: ${probe.version}`);
}
const helpRes = runCmd(dshBin, ["--help"]);
if (helpRes.status === 0) {
  probe.helpSnippet = (helpRes.stdout || "").slice(0, 3000);
  fs.writeFileSync(path.join(REPORT_DIR, "dsh-help.txt"), helpRes.stdout || "", "utf8");
  console.log(`[OK] 已保存完整帮助文档至 reports/dsh-help.txt`);
}
const headlessHelpRes = runCmd(dshBin, ["--profile", "headless", "--help"]);
if (headlessHelpRes.status === 0) {
  probe.headlessHelpSnippet = (headlessHelpRes.stdout || "").slice(0, 3000);
  fs.writeFileSync(path.join(REPORT_DIR, "dsh-headless-help.txt"), headlessHelpRes.stdout || "", "utf8");
  console.log(`[OK] 已保存 headless 帮助文档至 reports/dsh-headless-help.txt`);
}

// 3. 导出默认配置基线与叠加 factory-headless.patch.yaml 后的生效配置（核查 YAML patch 整块覆盖风险，自动脱敏密钥）
const dumpDefRes = runCmd(dshBin, ["--profile", "headless", "--dump-default-config"]);
if (dumpDefRes.status === 0 && (dumpDefRes.stdout || "").trim().length > 0) {
  probe.dumpDefaultConfigSupported = true;
  fs.writeFileSync(path.join(REPORT_DIR, "dsh-default-config.yaml"), redactSecrets(dumpDefRes.stdout), "utf8");
  console.log(`[OK] 已导出默认配置基线 reports/dsh-default-config.yaml`);
}

const dumpArgs = ["--profile", "headless"];
if (fs.existsSync(basePatchPath)) {
  dumpArgs.push("--patch", basePatchPath);
}
dumpArgs.push("--dump-config");

const dumpRes = runCmd(dshBin, dumpArgs);
if (dumpRes.status === 0 && (dumpRes.stdout || "").trim().length > 0) {
  probe.dumpConfigSupported = true;
  const safeCfg = redactSecrets(dumpRes.stdout);
  fs.writeFileSync(path.join(REPORT_DIR, "dsh-effective-config.yaml"), safeCfg, "utf8");
  const lower = safeCfg.toLowerCase();
  probe.detectedProviders.deepseek = /deepseek/.test(lower);
  probe.detectedProviders.kimi = /kimi-coding|kimi_coding_api_key/.test(lower);
  probe.detectedProviders.mimo = /xiaomi-token-plan-cn|mimo-v2\.6/.test(lower);
  if (dumpRes.stderr && dumpRes.stderr.trim()) {
    probe.yamlPatchWarnings.push(redactSecrets(dumpRes.stderr.trim()));
  }
  probe.basePatchVerified =
    probe.yamlPatchWarnings.length === 0 &&
    probe.detectedProviders.deepseek &&
    probe.detectedProviders.kimi &&
    probe.detectedProviders.mimo &&
    /id: credentials[\s\S]{0,120}disabled: false/.test(safeCfg);
  console.log(`[OK] 已导出脱敏生效配置 reports/dsh-effective-config.yaml`);
  console.log(`[INFO] 探测到的三家提供方配置: ${JSON.stringify(probe.detectedProviders)} | basePatchVerified=${probe.basePatchVerified}`);
  if (probe.yamlPatchWarnings.length > 0) {
    console.warn(`[WARN] YAML Patch 告警:\n${probe.yamlPatchWarnings.join("\n")}`);
  }
} else {
  probe.actionItems.push("本机 dsh --profile headless --dump-config 未返回配置，请核查 patch 文件语法");
}

fs.writeFileSync(path.join(REPORT_DIR, "phase0_5-01-probe.json"), JSON.stringify(probe, null, 2) + "\n", "utf8");
console.log("[PASS] 探测 1 完成，报告已输出至 reports/phase0_5-01-probe.json");
