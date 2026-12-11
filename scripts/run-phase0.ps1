param(
    [switch]$RunCocosBuild
)

$ErrorActionPreference = "Stop"
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " AI 游戏自动化生产工厂 v3.3 - Phase 0 六项主干验证 (Windows 11)" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

npm run check
npm run test:sim
npm run phase0:1

if ($RunCocosBuild) {
    npm run phase0:2 -- --run-build
} else {
    npm run phase0:2
}

npm run phase0:3
npm run phase0:4
npm run phase0:5
npm run phase0:6

Write-Host "`n[ALL DONE] Phase 0 六项验证脚本执行完毕，详细 JSON 报告见 reports/ 目录。" -ForegroundColor Green
