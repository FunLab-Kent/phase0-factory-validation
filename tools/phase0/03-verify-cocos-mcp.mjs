import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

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

loadDotEnv();
const mcpUrl = process.env.COCOS_MCP_URL || "http://127.0.0.1:3000/mcp";

console.log("\n=== [Phase 0 - 验证 3/6] Cocos MCP 有头 GUI 插件能力实测 ===");
console.log(`目标 MCP 端点: ${mcpUrl}`);

const checklist = {
  mcpUrl,
  reachable: false,
  discoveredTools: [],
  capabilityMatrix: {
    createPrefab: "pending_manual_or_live_test",
    attachComponentAndBindRef: "pending_manual_or_live_test",
    refreshAssetDbGenerateMeta: "pending_manual_or_live_test",
    readEditorConsoleErrors: "pending_manual_or_live_test"
  },
  fallbackPolicy: "凡标记 unsupported 的能力，一律改用 Cocos 编辑器扩展 Editor.Message API 或母版 Prefab + 运行时动态装配，严禁 AI 手拼 .prefab JSON。"
};

async function rpcCall(method, params = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(mcpUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }),
      signal: controller.signal
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const text = await resp.text();
    try {
      return JSON.parse(text);
    } catch {
      return { raw: text.slice(0, 500) };
    }
  } finally {
    clearTimeout(timer);
  }
}

try {
  const initRes = await rpcCall("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "phase0-validator", version: "3.3.0" }
  });
  checklist.reachable = true;
  console.log("[OK] 成功连通本地 Cocos MCP 服务端！");

  const toolsRes = await rpcCall("tools/list", {});
  const tools = toolsRes?.result?.tools || [];
  checklist.discoveredTools = tools.map((t) => t.name);
  const joined = checklist.discoveredTools.join(" ").toLowerCase();

  checklist.capabilityMatrix.createPrefab = /prefab/.test(joined) ? "tool_detected_verify_exec" : "missing_use_fallback";
  checklist.capabilityMatrix.attachComponentAndBindRef = /component|property|node/.test(joined) ? "tool_detected_verify_exec" : "missing_use_fallback";
  checklist.capabilityMatrix.refreshAssetDbGenerateMeta = /asset|refresh|db/.test(joined) ? "tool_detected_verify_exec" : "missing_use_fallback";
  checklist.capabilityMatrix.readEditorConsoleErrors = /console|log|error/.test(joined) ? "tool_detected_verify_exec" : "missing_use_fallback";

  console.log(`[OK] 发现 MCP 工具共 ${checklist.discoveredTools.length} 个。能力初筛矩阵:`);
  console.log(JSON.stringify(checklist.capabilityMatrix, null, 2));
} catch (err) {
  console.log(`[WARN] 暂未连上 ${mcpUrl}（${err.message}）。`);
  console.log("操作提示：Cocos MCP 依赖打开的 Cocos Creator 3.8.8 GUI 编辑器。请启动编辑器、开启 MCP 扩展服务后再重跑 `npm run phase0:3`。");
}

fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "reports", "phase0-03-cocos-mcp.json"), JSON.stringify(checklist, null, 2) + "\n", "utf8");
console.log("[INFO] 报告已输出至 reports/phase0-03-cocos-mcp.json");
