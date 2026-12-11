import type { Rect2D, PlatformDef } from "../../contracts/src/types-only.js";

/** 显式定点缩放（保留 3 位小数整数化舍入，消除浮点漂移） */
export function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export function rectsOverlap(a: Rect2D, b: Rect2D): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

export interface BodyMotionInput {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
}

export interface BodyMotionOutput {
  x: number;
  y: number;
  vx: number;
  vy: number;
  grounded: boolean;
}

/**
 * 纯 TS 2D 轴分离 AABB 平台碰撞解算（不依赖 Box2D，适合横版动作无头仿真）
 */
export function stepBodyWithPlatforms(
  body: BodyMotionInput,
  dtSec: number,
  gravity: number,
  platforms: readonly PlatformDef[]
): BodyMotionOutput {
  let vx = body.vx;
  let vy = round3(body.vy + gravity * dtSec);
  let x = round3(body.x + vx * dtSec);
  let y = body.y;
  let grounded = false;

  // 1. 水平轴碰撞（忽略单向穿透平台）
  const horizRect: Rect2D = { x, y, w: body.w, h: body.h };
  for (const plat of platforms) {
    if (plat.oneWay) continue;
    if (rectsOverlap(horizRect, plat.rect)) {
      if (vx > 0) {
        x = round3(plat.rect.x - body.w);
      } else if (vx < 0) {
        x = round3(plat.rect.x + plat.rect.w);
      }
      vx = 0;
      horizRect.x = x;
    }
  }

  // 2. 垂直轴碰撞
  const prevBottom = body.y;
  y = round3(y + vy * dtSec);
  const vertRect: Rect2D = { x, y, w: body.w, h: body.h };

  for (const plat of platforms) {
    if (!rectsOverlap(vertRect, plat.rect)) continue;
    const platTop = round3(plat.rect.y + plat.rect.h);
    if (plat.oneWay) {
      // 单向平台仅在下落且上一帧脚底高于平台顶面时承托
      if (vy <= 0 && prevBottom >= platTop - 0.001) {
        y = platTop;
        vy = 0;
        grounded = true;
        vertRect.y = y;
      }
    } else {
      if (vy <= 0) {
        y = platTop;
        vy = 0;
        grounded = true;
      } else {
        y = round3(plat.rect.y - body.h);
        vy = 0;
      }
      vertRect.y = y;
    }
  }

  return { x, y, vx, vy, grounded };
}
