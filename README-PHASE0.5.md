# Phase 0.5 — DSH CLI 多模型冒烟验证与 Worktree 隔离调度包（Windows 11）

> 本增量包面向已完成 Phase 0（`phase0-verified-v3.3`）的本地工厂仓库，直接解压覆盖/合并至工程根目录即可使用。
> 目标：在不破坏已验证的 v3.3 底座前提下，实测打通 **DeepSeek Harness (DSH) CLI** 接入三家模型（**DeepSeek Flash / Kimi K3 / Xiaomi MiMo Flash & Pro**），验证 headless 沙盒写入、YAML 配置防丢与多路 `git worktree` 并发隔离。

## 包含文件
- `.dsh/factory-models.json`：三家模型四档位路由矩阵（DeepSeek Flash / Kimi K3 / MiMo Flash / MiMo Pro）、超时阈值、升级策略与每日 API 预算上限。
- `.dsh/factory-headless.patch.yaml`：DSH CLI 受限 `workspace-write` 无头配置参考模板（**严禁盲用 `--patch` 整块覆盖，须先跑 `01-probe-dsh-cli-config.mjs` 导出本机默认配置比对**）。
- `.dsh/system-prompt-factory.md`：注入 DSH CLI 的共享规则提示词（强制遵循 `AGENTS.md`、禁碰 `.meta`/`.scene`/`.prefab`、收尾跑 `npm run check`）。
- `tools/run-dsh-worker.mjs`：生产级 DSH CLI 隔离调度包装器（自动创建独立 `git worktree` 与 `dsh/<role>/<ticket>` 分支、按角色校验路径边界、支持 `mimo-pro` 硬超时与配额台账记录）。
- `tools/audit-cocos-project.mjs`：升级版 L3 确定性工程体检脚本（新增对 `assets/` 下全部媒体资产反向强制校验旁挂 `.prov.json`）。
- `tools/phase0_5/01-probe-dsh-cli-config.mjs`：探测本机 `dsh` 命令路径、版本、真实可用参数、`--dump-config` 配置结构与模型别名。
- `tools/phase0_5/02-smoke-dsh-headless-write.mjs`：在独立临时 worktree 内实测 DSH CLI 无头写入（验证不会因默认 `read-only`/审批 deny 卡死或污染主工作区）。
- `tools/phase0_5/03-smoke-3models-parallel-worktree.mjs`：通过 `run-dsh-worker.mjs` 并发启动三路独立 worktree（DeepSeek Flash 逻辑 + Kimi K3 UI 脚本 + MiMo Flash/Pro 测试）验证零文件冲突与写边界拦截。
- `scripts/run-phase0_5.ps1`：Windows 11 PowerShell 一键执行脚本（默认先跑预检/dry-run，加 `-Live` 触发真实模型 API 冒烟）。

## 快速运行（Windows 11 PowerShell）
```powershell
# 1. 先跑只读探测与 Dry-Run（零 API 消耗）
powershell -ExecutionPolicy Bypass -File .\scripts\run-phase0_5.ps1

# 2. 核对 reports/phase0_5-01-probe.json 中本机真实的 dsh 参数与模型别名，更新 .dsh/factory-models.json

# 3. 执行真实三模型低消耗冒烟（消耗极少量 token，验证无头写入与并发隔离）
powershell -ExecutionPolicy Bypass -File .\scripts\run-phase0_5.ps1 -Live
```
