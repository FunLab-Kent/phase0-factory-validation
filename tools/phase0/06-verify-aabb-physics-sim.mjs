import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

console.log("\n=== [Phase 0 - 验证 6/6] 2D 纯 TS AABB 平台碰撞/受击框原型与千帧确定性压测 ===");

const vendorPath = path.join(ROOT, "assets", "scripts", "vendor", "domain-core.mjs");
if (!fs.existsSync(vendorPath)) {
  execFileSync(process.execPath, [path.join(ROOT, "tools", "build-domain-core.mjs")], { cwd: ROOT, stdio: "inherit" });
}

const { Phase0SimulationEngine, hashDomainState } = await import(pathToFileURL(vendorPath).href);

function runThousandFrames(seed) {
  const engine = new Phase0SimulationEngine(seed);
  let totalHits = 0;
  let totalDefeats = 0;
  let totalDropsCollected = 0;
  let totalHazardsHit = 0;

  const t0 = performance.now();
  for (let i = 0; i < 1000; i++) {
    const { events } = engine.step({
      tick: i,
      moveX: i < 200 ? 1 : i % 120 < 60 ? 1 : -1,
      jumpPressed: i === 20 || i === 55 || i === 140,
      attackPressed: i % 15 === 0
    });
    for (const ev of events) {
      if (ev.type === "ATTACK_HIT") totalHits++;
      if (ev.type === "TARGET_DEFEATED") totalDefeats++;
      if (ev.type === "DROP_COLLECTED") totalDropsCollected++;
      if (ev.type === "HAZARD_HIT") totalHazardsHit++;
    }
  }
  const elapsedMs = performance.now() - t0;
  return {
    hash: hashDomainState(engine.getState()),
    elapsedMs: Number(elapsedMs.toFixed(2)),
    realtimeSpeedup: Math.round((1000 * 16) / Math.max(elapsedMs, 0.01)),
    finalState: engine.getState(),
    stats: { totalHits, totalDefeats, totalDropsCollected, totalHazardsHit }
  };
}

const runA = runThousandFrames(20261211);
const runB = runThousandFrames(20261211);

if (runA.hash !== runB.hash) {
  console.error(`[FAIL] 双轮重放哈希不一致！runA=${runA.hash}, runB=${runB.hash}`);
  process.exit(1);
}

const report = {
  framesSimulated: 1000,
  deterministicHashMatch: true,
  stateHash: runA.hash,
  elapsedMs: runA.elapsedMs,
  realtimeSpeedupX: runA.realtimeSpeedup,
  stats: runA.stats,
  actorFinalPos: { x: runA.finalState.actor.x, y: runA.finalState.actor.y, grounded: runA.finalState.actor.grounded }
};

fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "reports", "phase0-06-aabb-sim.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify(report, null, 2));
console.log(`[PASS] 验证 6 通过！1,000 帧纯 TS 2D AABB 物理/战斗仿真耗时 ${runA.elapsedMs}ms（等效 ${runA.realtimeSpeedup}x 实时速），双轮哈希 100% 一致。`);
