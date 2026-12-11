/**
 * 纯类型契约（零运行时依赖，可安全被 domain-core 与 Cocos 客户端引用）
 */

export interface IClock {
  /** 返回固定逻辑步进累计毫秒数（确定性，不可用于防沉迷） */
  nowTickMs(): number;
}

export interface IRandom {
  /** 返回 [0, 1) 区间确定性浮点数 */
  nextFloat(): number;
  /** 返回 [min, max] 区间确定性整数 */
  nextInt(min: number, max: number): number;
}

export interface Rect2D {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlatformDef {
  id: string;
  rect: Rect2D;
  oneWay?: boolean;
}

export interface ActorState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  facing: 1 | -1;
  grounded: boolean;
  coyoteTimerMs: number;
  attackTimerMs: number;
  hp: number;
  score: number;
}

export interface DropItemState {
  id: number;
  kind: "reward" | "hazard";
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  active: boolean;
}

export interface TargetDummyState {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  alive: boolean;
}

export interface InputCommand {
  tick: number;
  moveX: -1 | 0 | 1;
  jumpPressed?: boolean;
  attackPressed?: boolean;
}

export interface DomainEvent {
  tick: number;
  type: "JUMP" | "ATTACK_HIT" | "TARGET_DEFEATED" | "DROP_COLLECTED" | "HAZARD_HIT";
  payload?: Record<string, number | string>;
}

export interface DomainState {
  schemaVersion: 1;
  seed: number;
  tick: number;
  actor: ActorState;
  dummies: TargetDummyState[];
  drops: DropItemState[];
  nextDropId: number;
}

export interface ComplianceStatus {
  realNameVerified: boolean;
  ageBracket: "unknown" | "under_8" | "8_to_16" | "16_to_18" | "adult";
  playAllowedNow: boolean;
  remainingPlayMinutesToday: number | null;
  monthlyPaymentLimitCents: number | null;
}

export interface IPlatformAdapter {
  readonly platformName: "web" | "wechatgame" | "android" | "ios" | "steam";
  // 存储
  getStorage(key: string): Promise<string | null>;
  setStorage(key: string, value: string): Promise<void>;
  // 隐私合规（所有第三方 SDK 初始化前必须检查）
  hasUserConsent(): Promise<boolean>;
  requestUserConsent(): Promise<boolean>;
  exportUserData(): Promise<string>;
  deleteUserData(): Promise<void>;
  // 中国大陆实名与防沉迷（使用可信平台/服务端时间，严禁使用本地 IClock）
  getComplianceStatus(): Promise<ComplianceStatus>;
  getTrustedServerTimeMs(): Promise<number>;
}
