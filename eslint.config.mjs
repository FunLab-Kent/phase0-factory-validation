import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "library/**",
      "temp/**",
      "build/**",
      "local/**",
      "node_modules/**",
      "assets/scripts/vendor/**"
    ]
  },
  {
    files: ["packages/domain-core/**/*.ts"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module"
      }
    },
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "cc", message: "domain-core 严禁依赖 Cocos 引擎，请通过 DomainEvent 通知表现层。" },
            { name: "zod", message: "Zod 仅用于构建期/CI 校验，严禁进入游戏运行时核心。" }
          ],
          patterns: ["**/presentation/**", "node:*"]
        }
      ],
      "no-restricted-globals": [
        "error",
        { name: "window", message: "禁止直接访问 window，请通过 IPlatformAdapter 调用。" },
        { name: "document", message: "禁止直接访问 DOM，小游戏沙盒不可用。" },
        { name: "localStorage", message: "禁止直接访问 localStorage，请走 IPlatformAdapter.storage。" },
        { name: "performance", message: "禁止直接调用 performance 时钟，请注入 IClock。" },
        { name: "globalThis", message: "禁止通过 globalThis 绕过确定性与沙盒检查。" }
      ],
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "禁止 Math.random()，请使用注入的 IRandom / SeededPRNG。" },
        { object: "Math", property: "sin", message: "跨引擎浮点存在精度差异，请使用确定性查表或自实现函数。" },
        { object: "Math", property: "cos", message: "跨引擎浮点存在精度差异，请使用确定性查表或自实现函数。" },
        { object: "Math", property: "tan", message: "跨引擎浮点存在精度差异，请使用确定性查表或自实现函数。" },
        { object: "Math", property: "pow", message: "请使用显式整数幂或确定性舍入辅助函数。" },
        { object: "Date", property: "now", message: "禁止 Date.now()，请使用注入的 IClock。" }
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "NewExpression[callee.name='Date']",
          message: "禁止 new Date()，请通过注入的 IClock 获取确定性时间。"
        },
        {
          selector: "VariableDeclarator[init.name='Math']",
          message: "禁止解构或重命名 Math 绕过确定性检查。"
        }
      ]
    }
  },
  {
    files: ["assets/presentation/scripts/**/*.ts"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module"
      }
    },
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "document", message: "微信小游戏沙盒禁止直接操作 document DOM。" },
        { name: "localStorage", message: "请通过 IPlatformAdapter 统一访问本地存储。" }
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "zod", message: "客户端表现脚本严禁引入 Zod 运行时，请消费纯类型与预校验 JSON。" }
          ]
        }
      ]
    }
  }
);
