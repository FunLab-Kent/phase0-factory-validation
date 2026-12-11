import { describe, expect, it } from "vitest";
import {
  Phase0SimulationEngine,
  hashDomainState,
  migrateState
} from "../../packages/domain-core/src/index.js";

describe("Phase 0 L2: 纯 TS AABB 碰撞与确定性运行时兜底", () => {
  it("运行时劫持应阻断直接调用 Math.random 与 Date.now", () => {
    expect(() => Math.random()).toThrow("DETERMINISM_VIOLATION");
    expect(() => Date.now()).toThrow("DETERMINISM_VIOLATION");
  });

  it("同种子 + 同指令流 1000 帧双轮重放哈希应 100% 一致", () => {
    const run = () => {
      const engine = new Phase0SimulationEngine(42);
      for (let i = 0; i < 1000; i++) {
        engine.step({
          tick: i,
          moveX: i < 120 ? 1 : i % 90 < 45 ? 1 : -1,
          jumpPressed: i === 25 || i === 180,
          attackPressed: i % 30 === 0
        });
      }
      return {
        hash: hashDomainState(engine.getState()),
        state: engine.getState()
      };
    };

    const r1 = run();
    const r2 = run();
    expect(r1.hash).toBe(r2.hash);
    expect(r1.state.tick).toBe(1000);
    expect(r1.state.actor.x).toBeLessThanOrEqual(760 - r1.state.actor.w);
  });

  it("存档迁移应正确校验 schemaVersion", () => {
    const engine = new Phase0SimulationEngine(7);
    const snapshot = JSON.parse(JSON.stringify(engine.getState()));
    expect(migrateState(snapshot).schemaVersion).toBe(1);
    expect(() => migrateState({ schemaVersion: 999 })).toThrow("Unsupported DomainState");
  });
});
