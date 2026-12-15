# AGENTS.md — 通用 AI 游戏自动化生产工厂全局地图（v3.4 / @factory/kernel v1.0.0）

> 本文件为 Antigravity、Codex 与 DSH CLI（DeepSeek / Kimi / MiMo）唯一共同遵守的精简入口。所有硬性门禁以 `npm run check` 及两段式 CI 脚本为准。

## 1. 唯一事实来源
- 工厂内核与硬件/包体预算：`factory.config.json`
- 产品规格与验收条款：`docs/spec/SPEC.md`、`docs/spec/requirements.md`（卡带填充）
- 数据与平台契约：`packages/contracts/`、`compliance/sdk-data-inventory.json`
- 多模型路由、降级链与日预算上限：`.dsh/factory-models.json`

## 2. 七条不可违背的工程铁律
1. **领域核心物理隔离**：`packages/domain-core/` 严禁引用 `cc`、DOM/BOM、`zod` 运行时、非确定性时间/随机与原生超越函数；变更后必须运行 `npm run build:core` 同步 `assets/scripts/vendor/domain-core.mjs`。
2. **结构化写边界与权威 `.meta`**：`dsh/*`、`feat/*`、`fix/*`、`codex/*` 分支严禁新增或修改任何 `.meta`、`.scene`、`.prefab`；场景与权威 `.meta` 仅在 `assemble/*` 分支由常驻 Win11 GUI 装配站（Antigravity + `cocos-mcp-server@1.5.4`）生成提交。
3. **DSH CLI 强制隔离与分级降级**：禁止在同一目录并发启动多个 `dsh` 进程，一律通过 `node tools/run-dsh-worker.mjs` 在独立 `.worktrees/` 内运行；宿主机沙盒外通过目录联接自动执行完整 L1 + `build:core` + L2 门禁；Kimi 触发 429 周配额时按 `.dsh/factory-models.json` 分级降级至 `deepseek-flash` / `mimo-v2.6-pro`，仅高难架构或视觉终审动用 `codex_fallback`。
4. **Cocos Win11 实测铁律**：Cocos 3.8.8 CLI 构建成功退出码兼容 `0 || 36`；微信小游戏 `build-profiles/wechatgame.json` 必须开启 `separateEngine: true` 守住 4.00 MB 主包；调用 `cocos-mcp-server@1.5.4` 绑定自定义 TS 脚本属性时必须传压缩脚本 UUID，严禁传类名；严禁 AI 手拼 `.prefab`/`.scene` JSON。
5. **待导入隔离与双向旁挂溯源**：原始资产先落 `staging/inbox/`，经 `tools/ingest-staging-asset.mjs` 校验并生成 `<asset>.prov.json` 后入库；`assets/` 下全部媒体资产（除 `style_bible/`）缺 `.prov.json` 将被升级版 L3 阻断。
6. **工单粒度、人工关卡与熔断**：纯代码单净变更 ≤ 200 行；装配单按单 Prefab/单界面切分；契约、平台适配、存档迁移、CI/发布脚本四类改动必须人工审批；自动修复满 3 次失败立即停止并打 `blocked-human-needed`。
7. **安全与工具禁区**：密钥仅存 CI Secret，严禁在 Agent 环境设置 `OPENAI_API_KEY` 或提交 `.env`/`.key`；`__GAME_TEST_HOOK__` 须包在 `DEV || PREVIEW` 宏内且 Release 产物零残留；Windows Codex CLI 须调用完整 `codex-code-mode-host.exe` 路径并关闭 stdin；禁用已移除的 `codex mcp-server` 与 `--full-auto`；忽略 `library/`、`temp/`、`build/`、`local/`、`extensions/`、`.worktrees/`。

## 3. 统一验证命令（`pre-commit`、宿主机调度器与 CI 共用）
- `npm run check`         — L1 全量静态门禁（ESLint + TS + 分支路径写边界）
- `npm run build:core`    — `esbuild` 单文件打包 `domain-core.mjs`
- `npm run test:sim`      — L2 Vitest 无头确定性仿真（含运行时随机/时钟抛错劫持）
- `npm run audit:project` — L3 双向溯源 + 场景/Meta + Release 探针零残留体检
