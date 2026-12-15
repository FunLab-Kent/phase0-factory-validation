# Cocos Creator 3.8.8 MCP 装配站协议与工具裁剪规范（@factory/kernel v1.0.0）

- **锁定插件版本**：`DaxianLee/cocos-mcp-server@1.5.4`（锁定 commit `a5db895b3299dccd78979ca0268193e4b6ebf037`）
- **运行拓扑**：仅在 Windows 11 常驻 GUI 装配工作站运行（默认端点 `http://127.0.0.1:3000/mcp`），仅在 `assemble/*` 分支写入 `.scene` / `.prefab` / `.meta`。

## 一、核心装配工具裁剪清单（从 50 工具聚焦至核心组）
装配子 Agent 默认仅调用以下 6 个核心组，避免上下文被无关工具稀释：
1. **场景管理**：`scene_scene_management`、`scene_scene_hierarchy`
2. **节点生命周期**：`node_node_lifecycle`、`node_node_query`、`node_node_transform`
3. **组件与引用绑定**：`component_component_manage`、`component_component_query`、`component_set_component_property`
4. **Prefab 管理**：`prefab_prefab_lifecycle`、`prefab_prefab_instance`
5. **AssetDB 刷新**：`assetAdvanced_asset_system`（`action: "refresh"`）
6. **编辑器诊断**：`debug_debug_console`、`debug_debug_logs`

## 二、自定义 TS 脚本挂载与引用绑定铁律（Phase 0 实测固化）
1. 调用 `component_component_manage` (`action: "add"`) 将自定义脚本挂到节点后，Cocos Creator 3.8.8 内部组件标识符为**压缩脚本 UUID**（例如 `f8d97lf3IhKjrZ7+AYyOmEm`），**而非 TS 类名**。
2. 绑定节点/资源属性前，**必须先通过 `component_component_query` 读取该节点上的真实压缩脚本 UUID**，再将该压缩 UUID 作为 `componentType` 传入 `component_set_component_property`（并校验返回 `changeVerified: true`）。
3. 严禁让 AI 直接手写或拼接 `.scene` / `.prefab` 底层 JSON；凡复杂批量装配超出 MCP 稳定范围，一律降级为确定性编辑器扩展 `Editor.Message` API 或母版 Prefab + 运行时配置实例化。
