import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

console.log("\n=== [Phase 0 - 验证 1/6] domain-core 单文件 ESM 打包与零 Zod/Node 依赖验证 ===");

// 1. 执行 esbuild 单文件打包
execFileSync(process.execPath, [path.join(ROOT, "tools", "build-domain-core.mjs")], {
  cwd: ROOT,
  stdio: "inherit"
});

// 2. 验证产物可直接被纯 ESM 导入运行（模拟 Cocos 引擎消费）
const vendorPath = path.join(ROOT, "assets", "scripts", "vendor", "domain-core.mjs");
const mod = await import(pathToFileURL(vendorPath).href);

if (typeof mod.Phase0SimulationEngine !== "function") {
  throw new Error("导出异常：缺少 Phase0SimulationEngine");
}

const engine = new mod.Phase0SimulationEngine(1001);
const res = engine.step({ tick: 0, moveX: 1, jumpPressed: true, attackPressed: false });
if (res.state.tick !== 1 || !res.events.some((e) => e.type === "JUMP")) {
  throw new Error("核心仿真行为不符合预期");
}

const hash = mod.hashDomainState(res.state);
const sizeKb = (fs.statSync(vendorPath).size / 1024).toFixed(2);
console.log(`[PASS] 验证 1 通过！vendor/domain-core.mjs (${sizeKb} KB) 已独立导入并跑通 Command->State->Event，哈希=${hash}`);
console.log("下一步人工复核：在 Cocos Creator 3.8.8 中导入本目录，挂载 Phase0DemoView.ts 并确认 Web 预览与微信开发者工具无 ESM 报错。");
