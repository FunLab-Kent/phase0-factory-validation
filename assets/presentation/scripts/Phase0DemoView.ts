/**
 * Cocos Creator 3.8.8 薄表现层演示脚本（位于 Codex 可写目录，禁止随 PR 提交 .meta）
 * 权威 .ts.meta 由 Windows 11 GUI 装配站在 assemble/* 分支拉取后刷新资源库自动生成。
 */
import { _decorator, Component, Node, Vec3 } from "cc";
import { DEV, PREVIEW } from "cc/env";
// 从 esbuild 预编译单文件 ESM 消费纯 TS 核心，彻底避免 symlink 与 Zod 泄漏
import { Phase0SimulationEngine, hashDomainState } from "../../scripts/vendor/domain-core.mjs";

const { ccclass, property } = _decorator;

const _tmpPos = new Vec3();

@ccclass("Phase0DemoView")
export class Phase0DemoView extends Component {
  @property(Node)
  actorNode: Node | null = null;

  private engine: Phase0SimulationEngine | null = null;
  private accMs = 0;

  start(): void {
    this.engine = new Phase0SimulationEngine(20261211);

    // 探针严格包在 DEV/PREVIEW 构建宏内，Release 构建由 esbuild/Cocos 树摇剔除并由 L3 扫描断言
    if (DEV || PREVIEW) {
      const g = globalThis as Record<string, unknown>;
      g.__GAME_TEST_HOOK__ = {
        getState: () => this.engine?.getState(),
        getStateHash: () => (this.engine ? hashDomainState(this.engine.getState()) : ""),
        stepCommand: (moveX: -1 | 0 | 1, jump = false, attack = false) =>
          this.engine?.step({ tick: 0, moveX, jumpPressed: jump, attackPressed: attack })
      };
    }
  }

  update(dt: number): void {
    if (!this.engine) return;
    this.accMs += dt * 1000;
    while (this.accMs >= 16) {
      this.accMs -= 16;
      const { state } = this.engine.step({ tick: 0, moveX: 0 });
      if (this.actorNode) {
        // 复用静态 Vec3，杜绝 update(dt) 内高频分配对象引发 GC
        _tmpPos.set(state.actor.x, state.actor.y, 0);
        this.actorNode.setPosition(_tmpPos);
      }
    }
  }
}
