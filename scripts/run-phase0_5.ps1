param(
    [switch]$Live,
    [switch]$WithMimoPro
)

$ErrorActionPreference = "Stop"
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " AI 游戏自动化生产工厂 v3.4 - Phase 0.5 DSH CLI 多模型冒烟 (Win11)" -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

node tools/phase0_5/01-probe-dsh-cli-config.mjs

if ($Live) {
    node tools/phase0_5/02-smoke-dsh-headless-write.mjs --live
    if ($WithMimoPro) {
        node tools/phase0_5/03-smoke-3models-parallel-worktree.mjs --live --with-mimo-pro
    } else {
        node tools/phase0_5/03-smoke-3models-parallel-worktree.mjs --live
    }
} else {
    node tools/phase0_5/02-smoke-dsh-headless-write.mjs
    node tools/phase0_5/03-smoke-3models-parallel-worktree.mjs
}

node tools/audit-cocos-project.mjs
Write-Host "`n[DONE] Phase 0.5 执行完毕，报告见 reports/phase0_5-*.json" -ForegroundColor Green
