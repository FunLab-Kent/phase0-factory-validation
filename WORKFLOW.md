# WORKFLOW.md — 工单分类、分支写边界与人工关卡（v3.3）

## 1. 分支写入权限矩阵
- `feat/*`、`fix/*`、`codex/*`（并行开发分支）：允许修改 `packages/`、`configs/`、`tests/`、`tools/`、`docs/`、`ui/`、`staging/`、`assets/presentation/scripts/`；**严禁触碰任何 `.meta`、`.scene`、`.prefab`**。
- `assemble/*`（唯一串行装配分支，仅在 Windows 11 GUI 装配站运行）：允许将 `staging/processed/` 搬入 `assets/`，刷新 Cocos 资源库生成权威 `.meta`，并经 Cocos MCP 修改 `.scene` / `.prefab`。
- `main`：受保护主干，仅接受云端 Linux CI 全绿 + 满足审批条件的 PR 合并。

## 2. 必须人工审批的四类改动
1. `packages/contracts/` 数据契约或 `DomainState` 版本破坏性变更（先独立建单合并，下游再 rebase）。
2. `IPlatformAdapter` 平台适配层、防沉迷与隐私合规代码。
3. 存档格式与 `migrateState` 迁移代码。
4. `.github/workflows/`、`build-profiles/` 与商店发布脚本。

## 3. 失败熔断
任何自动修复循环最多重试 **3 次**；第 3 次仍失败立即停止，打上 `blocked-human-needed` 标签并附带 `reports/` 日志交由人工处理。
