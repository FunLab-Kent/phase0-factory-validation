# AI 游戏自动化生产工厂 v3.3 — Phase 0 最小验证工程（Windows 11 + RTX 3050 4GB）

> 本工程是《通用 AI 游戏自动化生产工厂 v3.3》的 **Phase 0（1–2 周 Go/No-Go 技术主干验证）** 最小可运行脚手架。
> 目标：在正式编写业务代码与扩充多 Agent 并发前，先用 6 项确定性脚本实测打通本机 **Windows 11 + NVIDIA GeForce RTX 3050 Laptop GPU (4 GB) + Cocos Creator 3.8.8 LTS** 的全部核心技术前提。

## 一、快速上手（Windows 11 PowerShell）

```powershell
# 1. 解压后进入目录并初始化 Git 仓库（验证 4 与验证 5 依赖 Git）
git init
git config core.autocrlf false

# 2. 复制环境变量模板并填入你本机的实际路径
Copy-Item .env.example .env

# 3. 安装 Node 依赖（需要 Node.js >= 20 LTS）
npm install

# 4. 一键运行全部 6 项 Phase 0 验证（先跑安全预检模式）
powershell -ExecutionPolicy Bypass -File .\scripts\run-phase0.ps1

# 5. 或者逐项单独执行
npm run phase0:1   # 核心包 esbuild 单文件打包与零 Zod/Node 依赖验证
npm run phase0:2   # Win11 + RTX 3050 环境、Cocos 3.8.8 CLI 与微信构建预检（加 -- --run-build 实跑导出）
npm run phase0:3   # Cocos MCP 有头 GUI 插件能力实测（需先打开 Cocos 3.8.8 编辑器并启动 MCP）
npm run phase0:4   # staging/ 隔离区、旁挂 .prov.json 台账与分支路径写边界拦截验证
npm run phase0:5   # Codex Worktree detached HEAD 切分支、生图落盘探测与配额容量初始化
npm run phase0:6   # 2D 纯 TS AABB 平台碰撞/受击框原型与确定性千帧压测
```

## 二、6 项 Go/No-Go 验收通过标准

| 验证项 | 脚本 | 通过标准（Go 条件） |
| :--- | :--- | :--- |
| **验证 1** | `tools/phase0/01-verify-core-bundle.mjs` | `esbuild` 产出单文件 `assets/scripts/vendor/domain-core.mjs`；零 `zod`/`node:`/`cc` 泄漏；脱离源码直接 ESM 导入并跑通 Command→State→Event；在 Cocos 3.8.8 预览与微信开发者工具无报错 |
| **验证 2** | `tools/phase0/02-verify-win11-cli-wechat.mjs` | 识别本机 `CocosCreator.exe`、RTX 3050 与 NVENC；实跑 CLI 导出 `build/wechatgame` 成功；主包 ≤ 4MB；本机固定公网 IP 记录完毕且 `miniprogram-ci` 体验版上传连通 |
| **验证 3** | `tools/phase0/03-verify-cocos-mcp.mjs` | 连接本地 GUI 编辑器 MCP 端点；拿到工具列表；4 项实测（建 Prefab、挂脚本绑引用、刷新 AssetDB 生成 `.meta`、读报错）逐项生成能力/降级报告 |
| **验证 4** | `tools/phase0/04-verify-staging-boundaries.mjs` | `staging/inbox/` 样本自动完成 Alpha 校验、SHA-256 哈希与 `.prov.json` 生成；模拟非 `assemble/*` 分支改 `.meta`/`.scene` 被 100% 拦截；模拟 `assemble/demo` 分支放行 |
| **验证 5** | `tools/phase0/05-verify-codex-worktree-quota.mjs` | 确认 `OPENAI_API_KEY` 未污染订阅态；实测 detached HEAD 自动切规范分支；确认 `image_gen` 是否锁定“半自动入库闸口”；初始化 `tools/quota-ledger.json` 计算最大安全并发数 `N_max` |
| **验证 6** | `tools/phase0/06-verify-aabb-physics-sim.mjs` | 1,000 帧固定步长 2D AABB 平台跳跃 + Hitbox/Hurtbox 仿真双轮同种子哈希 100% 一致；无头倍速远超实时；违规 `Math.random()` 在 Vitest 立即抛错 |

## 三、RTX 3050 Laptop GPU (4 GB VRAM) 使用提醒
- 本地 `rembg` 抠图请始终通过 `python tools/media-postprocess.py` 调用，脚本已强制锁定轻量模型 `isnet-general-use`、`batch=1` 并在 4GB 显存不足时自动回退 CPU，防止与 Cocos 编辑器争抢显存导致 OOM。
- L4/L5 录屏自动优先探测 `h264_nvenc` 硬编，未检测到则回退 `libx264`。
