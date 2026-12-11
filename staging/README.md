# staging/ 资产待导入隔离区

- 本目录位于 Cocos `assets/` 之外，Cocos Creator 编辑器不会扫描或提前生成 `.meta`。
- `staging/inbox/`：放入由 Codex 交互精修导出、Gemini Nano Banana 生成或免费 CC0 音效库挑选的原始资产。
- 执行 `node tools/ingest-staging-asset.mjs --input staging/inbox/<file> ...` 完成格式/Alpha 检测、可选 RTX 3050 `rembg` 去底、计算 SHA-256 并生成旁挂 `<file>.prov.json`，成品自动移至 `staging/processed/`。
- 仅在 `assemble/*` 分支由 Windows 11 GUI 装配站统一将 `staging/processed/` 搬入 `assets/` 并触发编辑器导入。
