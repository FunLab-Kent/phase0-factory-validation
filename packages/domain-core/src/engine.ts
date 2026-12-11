import type {
  DomainEvent,
  DomainState,
  InputCommand,
  PlatformDef,
  Rect2D
} from "../../contracts/src/types-only.js";
import { SeededPRNG } from "./prng.js";
import { rectsOverlap, round3, stepBodyWithPlatforms } from "./aabb-physics.js";

export interface SimulationConfig {
  fixedDtMs: number;
  gravity: number;
  moveSpeed: number;
  jumpSpeed: number;
  coyoteTimeMs: number;
  platforms: PlatformDef[];
}

export const DEFAULT_PHASE0_CONFIG: SimulationConfig = {
  fixedDtMs: 16,
  gravity: -1600,
  moveSpeed: 260,
  jumpSpeed: 620,
  coyoteTimeMs: 120,
  platforms: [
    { id: "ground", rect: { x: -400, y: 0, w: 1600, h: 40 } },
    { id: "mid_ledge", rect: { x: 220, y: 150, w: 220, h: 20 }, oneWay: true },
    { id: "right_wall", rect: { x: 760, y: 40, w: 40, h: 400 } }
  ]
};

export interface StepResult {
  state: DomainState;
  events: DomainEvent[];
}

export function createInitialState(seed: number): DomainState {
  return {
    schemaVersion: 1,
    seed,
    tick: 0,
    actor: {
      x: 80,
      y: 40,
      vx: 0,
      vy: 0,
      w: 36,
      h: 56,
      facing: 1,
      grounded: true,
      coyoteTimerMs: 120,
      attackTimerMs: 0,
      hp: 100,
      score: 0
    },
    dummies: [
      { id: "dummy_1", x: 280, y: 170, w: 36, h: 52, hp: 30, alive: true }
    ],
    drops: [],
    nextDropId: 1
  };
}

/** 跨版本存档迁移入口（审核第 13 项要求） */
export function migrateState(raw: unknown): DomainState {
  const obj = raw as Partial<DomainState> | null;
  if (!obj || typeof obj !== "object") {
    throw new Error("Invalid serialized DomainState");
  }
  if (obj.schemaVersion === 1) {
    return obj as DomainState;
  }
  throw new Error(`Unsupported DomainState schemaVersion: ${String(obj.schemaVersion)}`);
}

export class Phase0SimulationEngine {
  private readonly prng: SeededPRNG;
  private readonly config: SimulationConfig;
  private readonly inputRingBuffer: InputCommand[] = [];
  private readonly maxRingSize = 512;
  private state: DomainState;

  constructor(seed: number, config: SimulationConfig = DEFAULT_PHASE0_CONFIG) {
    this.prng = new SeededPRNG(seed);
    this.config = config;
    this.state = createInitialState(seed);
  }

  getState(): DomainState {
    return this.state;
  }

  getRecentInputLog(): readonly InputCommand[] {
    return this.inputRingBuffer;
  }

  step(cmd: InputCommand): StepResult {
    const events: DomainEvent[] = [];
    const dtMs = this.config.fixedDtMs;
    const dtSec = dtMs / 1000;
    const actor = { ...this.state.actor };
    const dummies = this.state.dummies.map((d) => ({ ...d }));
    const drops = this.state.drops.map((d) => ({ ...d }));
    let nextDropId = this.state.nextDropId;
    const nextTick = this.state.tick + 1;

    if (this.inputRingBuffer.length >= this.maxRingSize) {
      this.inputRingBuffer.shift();
    }
    this.inputRingBuffer.push({ ...cmd, tick: nextTick });

    // 水平移动与朝向
    actor.vx = cmd.moveX * this.config.moveSpeed;
    if (cmd.moveX !== 0) {
      actor.facing = cmd.moveX;
    }

    // 土狼时间与跳跃
    actor.coyoteTimerMs = actor.grounded
      ? this.config.coyoteTimeMs
      : Math.max(0, actor.coyoteTimerMs - dtMs);

    if (cmd.jumpPressed && actor.coyoteTimerMs > 0) {
      actor.vy = this.config.jumpSpeed;
      actor.grounded = false;
      actor.coyoteTimerMs = 0;
      events.push({ tick: nextTick, type: "JUMP" });
    }

    // 物理步进
    const moved = stepBodyWithPlatforms(
      actor,
      dtSec,
      this.config.gravity,
      this.config.platforms
    );
    actor.x = moved.x;
    actor.y = moved.y;
    actor.vx = moved.vx;
    actor.vy = moved.vy;
    actor.grounded = moved.grounded;

    // 攻击 Hitbox 判定
    if (actor.attackTimerMs > 0) {
      actor.attackTimerMs = Math.max(0, actor.attackTimerMs - dtMs);
    }
    if (cmd.attackPressed && actor.attackTimerMs === 0) {
      actor.attackTimerMs = 160;
      const hitbox: Rect2D = {
        x: actor.facing === 1 ? actor.x + actor.w : actor.x - 44,
        y: actor.y + 8,
        w: 44,
        h: 36
      };
      for (const dummy of dummies) {
        if (!dummy.alive) continue;
        if (rectsOverlap(hitbox, dummy)) {
          dummy.hp -= 15;
          events.push({ tick: nextTick, type: "ATTACK_HIT", payload: { target: dummy.id, hp: dummy.hp } });
          if (dummy.hp <= 0) {
            dummy.alive = false;
            events.push({ tick: nextTick, type: "TARGET_DEFEATED", payload: { target: dummy.id } });
            // 击败后向空中抛射 2 个确定性随机掉落（含正向奖励与负向陷阱）
            for (let i = 0; i < 2; i++) {
              const isHazard = this.prng.nextInt(0, 2) === 0;
              drops.push({
                id: nextDropId++,
                kind: isHazard ? "hazard" : "reward",
                x: dummy.x,
                y: dummy.y + 20,
                vx: this.prng.nextInt(-90, 90),
                vy: this.prng.nextInt(260, 420),
                w: 18,
                h: 18,
                active: true
              });
            }
          }
        }
      }
    }

    // 掉落物抛物线与拾取碰撞
    const actorRect: Rect2D = { x: actor.x, y: actor.y, w: actor.w, h: actor.h };
    for (const drop of drops) {
      if (!drop.active) continue;
      const dMoved = stepBodyWithPlatforms(
        drop,
        dtSec,
        this.config.gravity * 0.6,
        this.config.platforms
      );
      drop.x = dMoved.x;
      drop.y = dMoved.y;
      drop.vx = dMoved.grounded ? 0 : dMoved.vx;
      drop.vy = dMoved.vy;
      if (rectsOverlap(actorRect, drop)) {
        drop.active = false;
        if (drop.kind === "reward") {
          actor.score += 50;
          events.push({ tick: nextTick, type: "DROP_COLLECTED", payload: { dropId: drop.id, score: actor.score } });
        } else {
          actor.hp = Math.max(0, actor.hp - 10);
          events.push({ tick: nextTick, type: "HAZARD_HIT", payload: { dropId: drop.id, hp: actor.hp } });
        }
      }
    }

    this.state = {
      schemaVersion: 1,
      seed: this.state.seed,
      tick: nextTick,
      actor: {
        ...actor,
        x: round3(actor.x),
        y: round3(actor.y)
      },
      dummies,
      drops: drops.filter((d) => d.active),
      nextDropId
    };

    return { state: this.state, events };
  }
}

/** 确定性 FNV-1a 状态哈希（用于双轮重放一致性断言） */
export function hashDomainState(state: DomainState): string {
  const text = JSON.stringify(state);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
