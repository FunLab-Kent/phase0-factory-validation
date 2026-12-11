import { z } from "zod";
export * from "./types-only.js";

/**
 * 构建期与 CI 配置表校验 Schema（严禁打入客户端运行时包）
 */
export const Rect2DSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().positive(),
  h: z.number().positive()
});

export const LevelConfigSchema = z.object({
  schemaVersion: z.literal(1),
  levelId: z.string().min(1),
  gravityPerSec2: z.number().negative(),
  fixedDtMs: z.number().int().min(8).max(34),
  platforms: z.array(
    z.object({
      id: z.string().min(1),
      rect: Rect2DSchema,
      oneWay: z.boolean().optional()
    })
  ).min(1)
});

export type LevelConfig = z.infer<typeof LevelConfigSchema>;
