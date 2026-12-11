# AGENTS.md — 通用 AI 游戏自动化生产工厂全局地图（v3.3）

> 本文件为 Antigravity 与 Codex 唯一共同遵守的精简入口。所有硬性门禁以 `npm run check` 及云端 CI 脚本为准。

## 1. 唯一事实来源
- 架构配置与预算：`factory.config.json`
- 数据与平台契约：`packages/contracts/`
- 隐私与 SDK 清单：`compliance/sdk-data-inventory.json`

## 2. 六条不可违背的工程铁律
1. **领域核心物理隔离**：`packages/domain-core/` 严禁引用 `cc`、DOM/BOM、`zod` 运行时以及非确定性时间/随机/原生超越函数；变更后必须运行 `npm run build:core` 同步 `assets/scripts/vendor/domain-core.mjs`。
2. **结构化写边界与权威 .meta**：Codex 可写 `packages/`、`configs/`、`tests/`、`tools/` 与 `assets/presentation/scripts/`，但**严禁在非 `assemble/*` 分支新增或修改任何 `.meta`、`.scene`、`.prefab`**；场景与权威 `.meta` 仅在 `assemble/*` 分支由常驻 Windows 11 GUI 装配站（Antigravity + Cocos MCP）生成提交。
3. **待导入资产隔离与旁挂溯源**：所有原始美术/音频先落入 `staging/inbox/`，经 `node tools/ingest-staging-asset.mjs` 校验并生成旁挂 `<asset>.prov.json` 后方可进入 `assets/`；禁止生图模型在图片中绘制文字。
4. **差异化工单粒度与人工关卡**：纯代码单净变更 ≤ 200 行；装配单按单 Prefab/单界面切分；契约、平台适配、存档迁移与发布脚本四类改动必须人工审批。重试失败满 3 次立即停止并打 `blocked-human-needed` 标签。
5. **安全与合规红线**：密钥仅存 CI Secret，严禁出现在 Agent 工作区；`__GAME_TEST_HOOK__` 须包在 `DEV` 构建宏内；所有第三方 SDK 初始化必须置于用户隐私同意之后。
6. **工具与版本禁区**：禁用已移除的 `codex mcp-server` 与 `--full-auto`；`codex exec --worktree` 收尾必须切出明确分支（避免 detached HEAD）；禁止手拼 `.prefab` JSON；忽略 `library/`、`temp/`、`build/`、`local/`。

## 3. 统一验证命令（pre-commit 与 CI 共用）
- `npm run check`         — L1 全量静态门禁（ESLint + TS + 分支写边界）
- `npm run build:core`    — esbuild 单文件打包 domain-core -> assets/scripts/vendor/
- `npm run test:sim`      — L2 Vitest 无头确定性仿真（含运行时随机/时钟抛错拦截）
- `npm run audit:project` — L3 确定性场景/UUID/包体/探针剔除/旁挂溯源扫描
