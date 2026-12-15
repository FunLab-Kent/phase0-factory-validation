import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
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

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

const args = parseArgs(process.argv.slice(2));
const dryRun = Boolean(args["dry-run"]);
const kernelDir = path.resolve(
  ROOT,
  args["kernel-dir"] || process.env.FACTORY_KERNEL_DIR || path.join("..", "factory-kernel")
);

const manifestPath = path.join(kernelDir, "kernel.manifest.json");
if (!fs.existsSync(manifestPath)) {
  console.error(`[FAIL] 未找到内核清单: ${manifestPath}`);
  console.error("请通过 --kernel-dir <path> 或环境变量 FACTORY_KERNEL_DIR 指定 @factory/kernel 仓库路径。");
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const cartridgeCfgPath = path.join(ROOT, "factory.config.json");
const cartridgeCfg = fs.existsSync(cartridgeCfgPath)
  ? JSON.parse(fs.readFileSync(cartridgeCfgPath, "utf8"))
  : { kernelName: manifest.name, kernelVersion: "0.0.0" };

console.log(`\n=== [@factory/kernel 回流升级器] ${cartridgeCfg.kernelVersion} -> ${manifest.version} (${dryRun ? "DRY-RUN" : "APPLY"}) ===`);
console.log(`内核源路径: ${kernelDir}`);

const summary = {
  fromVersion: cartridgeCfg.kernelVersion,
  toVersion: manifest.version,
  dryRun,
  updated: [],
  unchanged: [],
  created: [],
  skippedMissingInKernel: []
};

for (const relPath of manifest.managedFiles || []) {
  const src = path.join(kernelDir, relPath);
  const dst = path.join(ROOT, relPath);

  if (!fs.existsSync(src)) {
    summary.skippedMissingInKernel.push(relPath);
    continue;
  }

  if (!fs.existsSync(dst)) {
    summary.created.push(relPath);
    if (!dryRun) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
    continue;
  }

  if (sha256File(src) === sha256File(dst)) {
    summary.unchanged.push(relPath);
  } else {
    summary.updated.push(relPath);
    if (!dryRun) {
      fs.copyFileSync(src, dst);
    }
  }
}

if (!dryRun && fs.existsSync(cartridgeCfgPath)) {
  cartridgeCfg.kernelName = manifest.name;
  cartridgeCfg.kernelVersion = manifest.version;
  fs.writeFileSync(cartridgeCfgPath, JSON.stringify(cartridgeCfg, null, 2) + "\n", "utf8");
}

console.log(JSON.stringify(summary, null, 2));
console.log(
  `[PASS] 内核升级${dryRun ? "预检" : "回流"}完成：新增 ${summary.created.length}、更新 ${summary.updated.length}、已同步 ${summary.unchanged.length}（卡带业务代码与配置零触碰）。`
);
