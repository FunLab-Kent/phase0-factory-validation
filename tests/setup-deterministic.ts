import { beforeAll } from "vitest";

beforeAll(() => {
  Math.random = () => {
    throw new Error(
      "[DETERMINISM_VIOLATION] L2 仿真测试禁止调用 Math.random()，请使用注入的 SeededPRNG。"
    );
  };
  Date.now = () => {
    throw new Error(
      "[DETERMINISM_VIOLATION] L2 仿真测试禁止调用 Date.now()，请使用注入的 IClock。"
    );
  };
  if (typeof performance !== "undefined") {
    performance.now = () => {
      throw new Error(
        "[DETERMINISM_VIOLATION] L2 仿真测试禁止调用 performance.now()，请使用注入的 IClock。"
      );
    };
  }
});
