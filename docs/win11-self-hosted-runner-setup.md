# Windows 11 本机 GitHub Actions Self-Hosted Runner 注册与安全配置指南

> 本指南用于启用 Stage 2 工作流（`.github/workflows/ci-win11-build.yml`），使本机 Windows 11 + RTX 3050 4GB 作为固定出口 IP 构建节点，执行 Cocos Creator 3.8.8 CLI 构建、4 MB 主包审计、探针零残留断言与微信体验版上传。
> **安全红线**：严禁在仓库代码、脚本或文档中写入任何 GitHub Runner 注册 Token、微信私钥或 AppID 明文。

## 一、前置准备（本机 Windows 11）
1. 确认已安装 **Cocos Creator 3.8.8 LTS**（默认路径 `C:\Users\Kent\AppData\Local\Programs\Cocos\Creator\3.8.8-010512\CocosCreator.exe`）。
2. 确认已安装 **Node.js ≥ 20 LTS**：Stage 2 工作流已通过 `actions/setup-node@v4`（`node-version: "22"`）自动锁定 **Node 22 LTS**，彻底规避 Node v25 默认暴露不完整 `global.localStorage` 导致 `miniprogram-ci` 崩溃（`TypeError: r.getItem is not a function`）的问题；若在本地全局 Node 25 终端手工运行上传脚本，请改用 `node --no-experimental-webstorage tools/upload-wechat-preview.mjs` 或切换 Node 22 LTS。
3. 将本机当前固定公网出口 IP 填入微信小程序/小游戏后台 **「开发管理 → 开发设置 → 小程序代码上传 IP 白名单」**。

## 二、在 GitHub 仓库配置 Environments 与 Secrets
1. 打开 GitHub 仓库 → **Settings → Environments**：
   - 新建 **`staging-preview`**（无需人工审批，用于自动构建与体验版上传）；
   - 新建 **`production-release`**，勾选 **Required reviewers** 并添加项目负责人本人（强制人工点击 Approve 后才允许正式提审）。
2. 在 **`staging-preview`** Environment（或 Repository Secrets）添加以下机密（严禁提交到仓库）：
   - `WECHAT_APPID`：微信小游戏 AppID；
   - `WECHAT_PRIVATE_KEY_B64`：将微信后台下载的 `private.<appid>.key` 转为 Base64 单行字符串后粘贴（PowerShell 生成命令：`[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\to\private.key")) | Set-Clipboard`）。
3. （可选）在 **Settings → Secrets and variables → Actions → Variables** 添加：
   - `COCOS_CREATOR_EXE`：若本机 Cocos 安装路径与默认值不同，填入实际路径；
   - `WECHAT_UPLOAD_ROBOT`：微信 CI 机器人编号（1–30，默认 `1`）；
   - `WECHAT_PROJECT_TYPE`：默认 `miniGame`（微信小游戏）；若临时使用小程序测试账号联调，可设为 `miniProgram`。

## 三、在 Windows 11 本机注册 Self-Hosted Runner
1. 打开 GitHub 仓库 → **Settings → Actions → Runners → New self-hosted runner**，选择 **Windows / x64**，获取一次性短期注册 Token（切勿保存至仓库）。
2. 在本机新建独立目录（严禁放在项目仓库内，例如 `C:\actions-runner\`）并用 PowerShell 执行：

```powershell
mkdir C:\actions-runner
cd C:\actions-runner

# 下载 GitHub 页面给出的指定版本 actions-runner-win-x64-*.zip 并校验 SHA256 后解压
# 使用页面提供的一次性短期 Token 注册，并打上与 ci-win11-build.yml 匹配的标签：
.\config.cmd --url https://github.com/<你的组织或用户名>/<你的仓库名> `
             --token <一次性短期注册Token> `
             --name win11-rtx3050-station `
             --labels self-hosted,windows,x64 `
             --work _work

# 推荐前台按需运行（构建前启动，更贴合个人工作站安全最小暴露原则）：
.\run.cmd
```

## 四、触发与验证
1. 先在任意 PR 验证 **Stage 1（`ci-linux-gates.yml`）** 云端 Linux 门禁全绿，并在分支保护中勾选为 Required Status Check；
2. 进入 GitHub **Actions → Stage 2 - Win11 Self-Hosted Build, Preview Upload & Release Gate → Run workflow**：
   - 首次测试保持 `upload_preview = false`，验证 Win11 构建（`3.44 MB ≤ 4.00 MB`）、L3 探针零残留与 Dry-Run 上传闸口全绿；
   - 确认无误后将 `upload_preview = true` 跑通微信体验版真机扫码；
   - 观察下游 `store-release-approval` 作业自动暂停并等待你在 `production-release` 点击 **Approve and deploy**。
