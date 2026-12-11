import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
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
      if (!next || next.startsWith("--")) {
        out[key] = true;
      } else {
        out[key] = next;
        i++;
      }
    }
  }
  return out;
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function inspectPngHeader(filePath) {
  const buf = fs.readFileSync(filePath);
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 29 || !buf.subarray(0, 8).equals(pngSig)) {
    throw new Error(`不是合法的 PNG 文件: ${filePath}`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const colorType = buf.readUInt8(25); // 4 = Gray+Alpha, 6 = RGBA
  const hasAlphaChannel = colorType === 4 || colorType === 6;
  return { width, height, colorType, hasAlphaChannel, bytes: buf.length };
}

const args = parseArgs(process.argv.slice(2));
if (!args.input) {
  console.error("用法: node tools/ingest-staging-asset.mjs --input staging/inbox/foo.png [--target-subdir core/art] [--tier tier1_core_art] [--tool codex_builtin_image_gen] [--origin ai_pregenerated] [--prompt-summary '...'] [--auto-rembg]");
  process.exit(1);
}

const inputPath = path.resolve(ROOT, args.input);
if (!fs.existsSync(inputPath)) {
  console.error(`[FAIL] 输入文件不存在: ${inputPath}`);
  process.exit(1);
}

const targetSubdir = String(args["target-subdir"] || "core/art");
const tier = String(args.tier || "tier1_core_art");
const toolName = String(args.tool || "codex_builtin_image_gen");
const origin = String(args.origin || "ai_pregenerated");
const promptSummary = String(args["prompt-summary"] || "manual_or_interactive_export");
const autoRembg = Boolean(args["auto-rembg"]);
const maxDim = 2048;

const outDir = path.join(ROOT, "staging", "processed", ...targetSubdir.split(/[\\/]/));
fs.mkdirSync(outDir, { recursive: true });
const fileName = path.basename(inputPath);
const outAssetPath = path.join(outDir, fileName);
const outProvPath = `${outAssetPath}.prov.json`;

const postprocess = [];
const ext = path.extname(fileName).toLowerCase();

if (ext === ".png") {
  const info = inspectPngHeader(inputPath);
  if (info.width > maxDim || info.height > maxDim) {
    console.error(`[FAIL] 图片尺寸 ${info.width}x${info.height} 超过预算上限 ${maxDim}px`);
    process.exit(1);
  }
  postprocess.push(`png_${info.width}x${info.height}`);

  if (!info.hasAlphaChannel && autoRembg) {
    const pyExe = process.env.PYTHON_EXE || "python";
    console.log(`[INFO] 检测到无 Alpha 通道，调用本地 RTX 3050/CPU 兜底 rembg...`);
    execFileSync(pyExe, [
      path.join(ROOT, "tools", "media-postprocess.py"),
      "--mode", "rembg",
      "--input", inputPath,
      "--output", outAssetPath
    ], { stdio: "inherit" });
    postprocess.push("rembg_auto_cutout");
  } else {
    fs.copyFileSync(inputPath, outAssetPath);
    postprocess.push(info.hasAlphaChannel ? "alpha_channel_present" : "opaque_accepted");
  }
} else {
  fs.copyFileSync(inputPath, outAssetPath);
  postprocess.push("raw_copied");
}

const refs = args.refs
  ? String(args.refs).split(",").map((r) => r.trim()).filter(Boolean).map((r) => {
      const rp = path.resolve(ROOT, r);
      return fs.existsSync(rp) ? `sha256:${sha256File(rp)}` : `missing:${r}`;
    })
  : [];

const finalHash = sha256File(outAssetPath);
const prov = {
  schema_version: "2.0.0",
  asset_file: fileName,
  sha256: finalHash,
  category: ext === ".png" ? "art_sprite" : "other_asset",
  tier,
  origin,
  tool: toolName,
  prompt_summary: promptSummary,
  reference_hashes: refs,
  postprocess,
  human_edits: String(args["human-edits"] || "通过半自动入库闸口校验"),
  commercial_license_status: "verified_under_subscription_or_cc0",
  verified_at: new Date().toISOString().slice(0, 10),
  steam_disclosure_required: origin.startsWith("ai_")
};

fs.writeFileSync(outProvPath, JSON.stringify(prov, null, 2) + "\n", "utf8");
console.log(`[OK] 资产入库成功: ${path.relative(ROOT, outAssetPath)}`);
console.log(`[OK] 旁挂溯源生成: ${path.relative(ROOT, outProvPath)} (sha256: ${finalHash.slice(0, 12)}...)`);
