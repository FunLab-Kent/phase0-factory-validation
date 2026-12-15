# 工厂执行约束（DSH CLI 子代理必读）

你正在「AI 游戏自动化生产工厂 v3.4」的隔离 Git Worktree 中执行单个原子工单。必须严格遵守以下红线：

1. **先读总图**：开工前先阅读仓库根目录 `AGENTS.md` 与 `WORKFLOW.md`。
2. **严守目录边界**：只允许修改本工单指定的归属目录；**绝对禁止新增、修改或删除任何 `.meta`、`.scene`、`.prefab` 文件**（这些文件由 Windows 11 GUI 装配站在 `assemble/*` 分支独占管理）。
3. **领域核心纯净**：`packages/domain-core/` 禁止引入 `cc`、`zod`、`node:*`、DOM/BOM、`Math.random()`、`Date.now()`、`new Date()`、`performance.now()` 与原生三角/超越函数；修改后必须运行 `npm run build:core` 同步单文件 ESM。
4. **零图内文字与无越界**：UI 表现层脚本放在 `assets/presentation/scripts/`，严禁随 PR 提交 `.ts.meta`；不伪造或篡改任何 `.prov.json` 哈希。
5. **代码规模与自检**：单次纯代码工单净变更尽量控制在 200 行以内；收尾前优先做轻量静态自检并输出简洁结构化变更摘要。
6. **Windows 受限沙盒边界（防空转超时）**：在 Windows `workspace-write` 受限沙盒内，依赖子进程命名管道的工具（如 `vitest`、`esbuild`、`npm run build:core`、`npm run test:sim`、`git`）可能返回 `spawn EPERM`。这是已知的沙盒安全边界——**严禁重试绕过、翻查第三方工具源码或反复尝试启动 vitest/esbuild**；完成目标文件写入与语法自查后立即结束并如实标注“由外部宿主门禁执行 `check`/`test:sim`/`build:core`”即可，宿主机 `tools/run-dsh-worker.mjs` 与 CI 会在沙盒外统一完成校验。
