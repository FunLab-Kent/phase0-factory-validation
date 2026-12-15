import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        out[key] = true;
      } else {
        out[key] = next;
        i++;
      }
    }
  }
  return out;
}

function runGit(cwd, gitArgs, allowFail = false) {
  const res = spawnSync("git", gitArgs, {
    cwd,
    encoding: "utf8",
    windowsHide: true
  });
  if (res.status !== 0 && !allowFail) {
    throw new Error(`git ${gitArgs.join(" ")} failed: ${(res.stderr || res.stdout || "").trim()}`);
  }
  return res;
}

function sanitizeSegment(raw) {
  return String(raw || "task").replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 48);
}

function redactSecrets(text) {
  return String(text || "")
    .replace(/(sk-[a-zA-Z0-9_-]{8,})/g, "[REDACTED_KEY]")
    .replace(/(Bearer\s+)[a-zA-Z0-9._-]{8,}/gi, "$1[REDACTED_TOKEN]")
    .replace(/((?:api[_-]?key|apiKey|secret|token|authorization|password)\s*[:=]\s*["']?)([^"'\s\r\n,}\]]+)/gi, (m, p1, p2) => {
      if (/^\$\{?[A-Z0-9_]+\}?$/.test(p2) || /^(null|true|false|DEEPSEEK_API_KEY|KIMI_CODING_API_KEY|XIAOMI_TOKEN_PLAN_CN_API_KEY)$/i.test(p2) || p2.startsWith("[REDACTED")) {
        return m;
      }
      return `${p1}[REDACTED]`;
    });
}

/**
 * Windows 下解析 DSH JS 入口文件并通过 process.execPath 直接调用，
 * 彻底去掉 shell: true 与 Node v25 DEP0190 警告。
 */
function resolveDshInvocation(cfgDsh) {
  if (process.env.DSH_CLI_JS && fs.existsSync(process.env.DSH_CLI_JS)) {
    return { cmd: process.execPath, prefixArgs: [process.env.DSH_CLI_JS], resolvedVia: "DSH_CLI_JS" };
  }

  const relJs = cfgDsh.jsEntryRelative || "node_modules/@deepseek-ai/dsh/lib/bin.js";
  const candidates = [];
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, "npm", relJs));
  }
  if (process.platform === "win32") {
    const whereRes = spawnSync("where.exe", [cfgDsh.binary || "dsh.cmd"], { encoding: "utf8", windowsHide: true });
    if (whereRes.status === 0 && whereRes.stdout) {
      for (const line of whereRes.stdout.trim().split(/\r?\n/)) {
        const dir = path.dirname(line.trim());
        candidates.push(path.join(dir, relJs));
      }
    }
  }
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return { cmd: process.execPath, prefixArgs: [c], resolvedVia: c };
    }
  }

  // POSIX / fallback: direct executable without shell: true
  return { cmd: process.env.DSH_CLI_EXE || cfgDsh.binary || "dsh", prefixArgs: [], resolvedVia: "PATH" };
}

function isQuota429Error(outputText) {
  return /\b429\b|exceeded_current_quota_error|RATE_LIMIT|weekly\s*\(7-day\)\s*usage\s*limit/i.test(outputText || "");
}

function mountNodeModulesJunction(worktreeDir) {
  const rootNm = path.join(ROOT, "node_modules");
  const wtNm = path.join(worktreeDir, "node_modules");
  if (!fs.existsSync(rootNm)) return false;
  if (fs.existsSync(wtNm)) return true;

  fs.symlinkSync(rootNm, wtNm, process.platform === "win32" ? "junction" : "dir");
  return true;
}

function unmountNodeModulesJunction(worktreeDir) {
  const wtNm = path.join(worktreeDir, "node_modules");
  try {
    const stat = fs.lstatSync(wtNm);
    if (!stat.isSymbolicLink()) return;
  } catch {
    return;
  }
  if (process.platform === "win32") {
    // 仅拆除目录联接本身，绝不递归删除主仓 node_modules
    fs.rmdirSync(wtNm);
  } else {
    fs.unlinkSync(wtNm);
  }
}

function runNodeTool(cwd, scriptPath, toolArgs = []) {
  const res = spawnSync(process.execPath, [scriptPath, ...toolArgs], {
    cwd,
    encoding: "utf8",
    windowsHide: true
  });
  return {
    passed: res.status === 0,
    exitCode: res.status,
    output: redactSecrets(((res.stdout || "") + "\n" + (res.stderr || "")).trim()).slice(-1500)
  };
}

const args = parseArgs(process.argv.slice(2));
const roleName = args.role;
const ticketId = sanitizeSegment(args.ticket || `T-${Date.now()}`);
const taskPrompt = args.task || (args["task-file"] ? fs.readFileSync(path.resolve(ROOT, args["task-file"]), "utf8") : "");
const dryRun = Boolean(args["dry-run"]);
const keepWorktree = Boolean(args["keep-worktree"]);
const noFallback = Boolean(args["no-fallback"]);
const skipHostGates = Boolean(args["skip-host-gates"]);
const baseRef = args.base || "HEAD";

const configPath = path.join(ROOT, ".dsh", "factory-models.json");
if (!fs.existsSync(configPath)) {
  console.error(`[FAIL] 缺少模型路由配置: ${configPath}`);
  process.exit(1);
}
const cfg = JSON.parse(fs.readFileSync(configPath, "utf8"));

if (!roleName || !cfg.roles[roleName]) {
  console.error(`用法: node tools/run-dsh-worker.mjs --role <${Object.keys(cfg.roles).join("|")}> --ticket <id> --task "<prompt>" [--dry-run] [--keep-worktree] [--no-fallback] [--base HEAD]`);
  process.exit(1);
}
if (!taskPrompt && !dryRun) {
  console.error("[FAIL] 必须提供 --task 或 --task-file");
  process.exit(1);
}

const role = cfg.roles[roleName];
const branchProv = sanitizeSegment(role.branchProvider || role.provider);
const branchName = `dsh/${branchProv}/${sanitizeSegment(roleName)}-${ticketId}`;
const worktreeRoot = path.join(ROOT, ".worktrees");
const worktreeDir = path.join(worktreeRoot, `${sanitizeSegment(roleName)}-${ticketId}`);
const reportDir = path.join(ROOT, "reports", "dsh-workers");
fs.mkdirSync(worktreeRoot, { recursive: true });
fs.mkdirSync(reportDir, { recursive: true });

const dshInv = resolveDshInvocation(cfg.dshCli);
const sysPromptPath = path.join(ROOT, ".dsh", "system-prompt-factory.md");
const sysPrompt = fs.existsSync(sysPromptPath) ? fs.readFileSync(sysPromptPath, "utf8") : "";

const candidateModels = [
  { provider: role.provider, modelAlias: role.modelAlias, timeoutSec: role.timeoutSec, reason: "primary" }
];
if (!noFallback && cfg.dshCli.autoFallbackOnQuota429 && Array.isArray(role.quotaFallbackChain)) {
  for (const fb of role.quotaFallbackChain) {
    candidateModels.push({
      provider: fb.provider,
      modelAlias: fb.modelAlias,
      timeoutSec: fb.timeoutSec || role.timeoutSec,
      reason: fb.reason || "quota_429_fallback"
    });
  }
}

const tmpModelPatchPath = path.join(reportDir, `.tmp-${sanitizeSegment(roleName)}-${ticketId}.patch.yaml`);

function buildDshArgs() {
  const dshArgs = [...dshInv.prefixArgs];
  if (cfg.dshCli.profileArg && cfg.dshCli.headlessProfileName) {
    dshArgs.push(cfg.dshCli.profileArg, cfg.dshCli.headlessProfileName);
  }
  const patchArg = cfg.dshCli.patchArg || "--patch";
  if (cfg.dshCli.basePatchFile) {
    const basePatchAbs = path.resolve(ROOT, cfg.dshCli.basePatchFile);
    if (fs.existsSync(basePatchAbs)) {
      dshArgs.push(patchArg, basePatchAbs);
    }
  }
  dshArgs.push(patchArg, tmpModelPatchPath);
  if (Array.isArray(cfg.dshCli.extraArgs) && cfg.dshCli.extraArgs.length > 0) {
    dshArgs.push(...cfg.dshCli.extraArgs);
  }
  if (cfg.dshCli.promptViaStdin) {
    dshArgs.push("-");
  } else if (cfg.dshCli.promptArg) {
    dshArgs.push(cfg.dshCli.promptArg, taskPrompt);
  } else {
    dshArgs.push(taskPrompt);
  }
  return dshArgs;
}

const resultRecord = {
  timestamp: new Date().toISOString(),
  ticketId,
  role: roleName,
  provider: role.provider,
  modelAlias: role.modelAlias,
  actualProvider: role.provider,
  actualModelAlias: role.modelAlias,
  dshResolvedVia: dshInv.resolvedVia,
  branchName,
  worktreeDir,
  timeoutSec: role.timeoutSec,
  dryRun,
  status: "initialized",
  durationSec: 0,
  fallbackHistory: [],
  changedFiles: [],
  roleBoundaryViolations: [],
  hostGateResults: {
    junctionMounted: false,
    eslint: null,
    typecheck: null,
    branchBoundaries: null,
    buildCore: null,
    testSim: null
  },
  checkPassed: null,
  escalateTo: null,
  stdoutTail: "",
  stderrTail: ""
};

const t0 = Date.now();

try {
  // 1. 清理残留同名 worktree（若有）
  if (fs.existsSync(worktreeDir)) {
    unmountNodeModulesJunction(worktreeDir);
    runGit(ROOT, ["worktree", "remove", "--force", worktreeDir], true);
    fs.rmSync(worktreeDir, { recursive: true, force: true });
  }

  // 2. 创建独立隔离 Git Worktree + 规范分支
  const branchExists = runGit(ROOT, ["show-ref", "--verify", "--quiet", `refs/heads/${branchName}`], true).status === 0;
  if (branchExists) {
    runGit(ROOT, ["worktree", "add", worktreeDir, branchName]);
  } else {
    runGit(ROOT, ["worktree", "add", "-b", branchName, worktreeDir, baseRef]);
  }
  console.log(`[OK] 已创建隔离 Worktree: ${worktreeDir} (分支: ${branchName})`);

  const dshArgs = buildDshArgs();

  if (dryRun) {
    resultRecord.status = "dry_run_ok";
    console.log(`[DRY-RUN] 计划直接调用 (无 shell:true / 零 DEP0190): ${dshInv.cmd} ${dshArgs.join(" ")}`);
    console.log(`[DRY-RUN] 429 分级降级链: ${candidateModels.map((c) => `${c.provider}/${c.modelAlias}`).join(" -> ")} -> ${role.escalateTo}`);
  } else {
    // 3. 在隔离 Worktree 内调用 DSH CLI（支持 Kimi 429 自动分级降级链）
    let succeeded = false;
    for (let idx = 0; idx < candidateModels.length; idx++) {
      const cand = candidateModels[idx];
      const attemptT0 = Date.now();
      const fullPrompt = [
        sysPrompt,
        "",
        `[工单编号] ${ticketId}`,
        `[角色] ${roleName} (${cand.provider} / ${cand.modelAlias})`,
        `[允许写入目录白名单] ${role.allowedWritePrefixes.join(", ")}`,
        `[任务要求]`,
        taskPrompt
      ].join("\n");

      const modelPatchYaml = [
        "- id: agent-default-model",
        "  name: '@deepseek-ai/dsh-agent-default-model'",
        "  config:",
        `    provider: ${cand.provider}`,
        `    model: ${cand.modelAlias}`,
        ""
      ].join("\n");
      fs.writeFileSync(tmpModelPatchPath, modelPatchYaml, "utf8");

      console.log(`[RUN] 启动 DSH Worker (${roleName} -> ${cand.provider}/${cand.modelAlias}, timeout=${cand.timeoutSec}s, attempt=${idx + 1}/${candidateModels.length})...`);
      const execRes = spawnSync(dshInv.cmd, dshArgs, {
        cwd: worktreeDir,
        input: cfg.dshCli.promptViaStdin ? fullPrompt : "",
        encoding: "utf8",
        shell: false,
        timeout: cand.timeoutSec * 1000,
        windowsHide: true
      });

      const outTail = redactSecrets((execRes.stdout || "").slice(-1500));
      const errTail = redactSecrets((execRes.stderr || "").slice(-1500));
      const attemptDur = Number(((Date.now() - attemptT0) / 1000).toFixed(2));
      resultRecord.stdoutTail = outTail;
      resultRecord.stderrTail = errTail;
      resultRecord.actualProvider = cand.provider;
      resultRecord.actualModelAlias = cand.modelAlias;

      if (execRes.error && execRes.error.code === "ETIMEDOUT") {
        resultRecord.fallbackHistory.push({
          provider: cand.provider,
          modelAlias: cand.modelAlias,
          outcome: "timeout",
          durationSec: attemptDur
        });
        resultRecord.status = "timeout";
        resultRecord.escalateTo = role.escalateTo;
        throw new Error(`DSH Worker 超时（>${cand.timeoutSec}s），建议升级至 ${role.escalateTo}`);
      }

      if (execRes.status === 0) {
        resultRecord.fallbackHistory.push({
          provider: cand.provider,
          modelAlias: cand.modelAlias,
          outcome: "ok",
          durationSec: attemptDur
        });
        succeeded = true;
        break;
      }

      const combinedErr = `${errTail}\n${outTail}`;
      const hit429 = isQuota429Error(combinedErr);
      resultRecord.fallbackHistory.push({
        provider: cand.provider,
        modelAlias: cand.modelAlias,
        outcome: hit429 ? "quota_429" : `exit_${execRes.status}`,
        durationSec: attemptDur
      });

      if (hit429 && idx + 1 < candidateModels.length) {
        const nextCand = candidateModels[idx + 1];
        console.warn(`[WARN] ${cand.provider}/${cand.modelAlias} 触发 429 配额上限，按分级降级链自动切换至 ${nextCand.provider}/${nextCand.modelAlias}...`);
        continue;
      }

      resultRecord.status = hit429 ? "quota_429_exhausted" : "dsh_failed";
      resultRecord.escalateTo = role.escalateTo;
      throw new Error(`DSH CLI 退出码异常 (${execRes.status}): ${errTail || outTail}`);
    }

    if (!succeeded) {
      resultRecord.status = "dsh_failed";
      resultRecord.escalateTo = role.escalateTo;
      throw new Error("全部候选模型均未成功返回");
    }

    // 4. 校验文件写入 + 角色目录白名单 + 禁止改动 .meta/.scene/.prefab（-uall 展开新目录防藏 .meta）
    const statusOut = runGit(worktreeDir, ["status", "--porcelain", "-uall"]).stdout;
    const changed = statusOut
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => line.slice(3).trim().replace(/^"|"$/g, "").replace(/\\/g, "/"));
    resultRecord.changedFiles = changed;

    if (changed.length === 0) {
      resultRecord.status = "no_files_changed";
      resultRecord.escalateTo = role.escalateTo;
      throw new Error("DSH Worker 退出码为 0，但未在 Worktree 中产生任何文件写入变更");
    }

    const protectedEngineRegex = /\.(meta|scene|prefab)$/i;
    for (const f of changed) {
      if (protectedEngineRegex.test(f)) {
        resultRecord.roleBoundaryViolations.push(`禁止非装配 Worker 改动引擎元数据/场景: ${f}`);
        continue;
      }
      const inAllowed = role.allowedWritePrefixes.some((p) => f.startsWith(p));
      if (!inAllowed) {
        resultRecord.roleBoundaryViolations.push(`越出角色 '${roleName}' 允许写入目录 (${role.allowedWritePrefixes.join(", ")}): ${f}`);
      }
    }

    if (resultRecord.roleBoundaryViolations.length > 0) {
      resultRecord.status = "boundary_violation";
      throw new Error(`目录写边界违规:\n  - ${resultRecord.roleBoundaryViolations.join("\n  - ")}`);
    }

    // 5. 宿主机沙盒外完整门禁（mklink /J 挂载 node_modules，依次执行 L1 + build:core + L2）
    if (!skipHostGates) {
      console.log("[GATE] 在宿主机沙盒外挂载 node_modules 目录联接并运行完整 L1/L2 门禁...");
      resultRecord.hostGateResults.junctionMounted = mountNodeModulesJunction(worktreeDir);

      // 5a. ESLint 架构隔离
      const eslintBin = path.join(worktreeDir, "node_modules", "eslint", "bin", "eslint.js");
      resultRecord.hostGateResults.eslint = runNodeTool(worktreeDir, eslintBin, [
        "packages/domain-core",
        "assets/presentation/scripts"
      ]);
      if (!resultRecord.hostGateResults.eslint.passed) {
        resultRecord.status = "gate_failed";
        throw new Error(`宿主机 ESLint 架构门禁未通过:\n${resultRecord.hostGateResults.eslint.output}`);
      }

      // 5b. TypeScript 严格类型检查
      const tscBin = path.join(worktreeDir, "node_modules", "typescript", "bin", "tsc");
      resultRecord.hostGateResults.typecheck = runNodeTool(worktreeDir, tscBin, ["--noEmit"]);
      if (!resultRecord.hostGateResults.typecheck.passed) {
        resultRecord.status = "gate_failed";
        throw new Error(`宿主机 TypeScript 类型门禁未通过:\n${resultRecord.hostGateResults.typecheck.output}`);
      }

      // 5c. 分支写边界门禁
      resultRecord.hostGateResults.branchBoundaries = runNodeTool(
        worktreeDir,
        path.join(worktreeDir, "tools", "check-branch-boundaries.mjs")
      );
      if (!resultRecord.hostGateResults.branchBoundaries.passed) {
        resultRecord.status = "gate_failed";
        throw new Error(`宿主机分支写边界门禁未通过:\n${resultRecord.hostGateResults.branchBoundaries.output}`);
      }

      // 5d. 若改动了 packages/domain-core/，在宿主机自动运行 build:core 同步单文件 ESM
      const touchedDomainCore = changed.some((f) => f.startsWith("packages/domain-core/"));
      if (touchedDomainCore) {
        console.log("[GATE] 检测到 packages/domain-core/ 变更，宿主机自动执行 build:core 同步单文件 ESM...");
        resultRecord.hostGateResults.buildCore = runNodeTool(
          worktreeDir,
          path.join(worktreeDir, "tools", "build-domain-core.mjs")
        );
        if (!resultRecord.hostGateResults.buildCore.passed) {
          resultRecord.status = "gate_failed";
          throw new Error(`宿主机 build:core 失败:\n${resultRecord.hostGateResults.buildCore.output}`);
        }
      }

      // 5e. L2 Vitest 确定性无头仿真（含运行时随机/时钟劫持抛错）
      const vitestBin = path.join(worktreeDir, "node_modules", "vitest", "vitest.mjs");
      resultRecord.hostGateResults.testSim = runNodeTool(worktreeDir, vitestBin, ["run"]);
      if (!resultRecord.hostGateResults.testSim.passed) {
        resultRecord.status = "gate_failed";
        throw new Error(`宿主机 L2 Vitest 门禁未通过:\n${resultRecord.hostGateResults.testSim.output}`);
      }

      resultRecord.checkPassed = true;
      console.log("[OK] 宿主机沙盒外完整门禁全绿（ESLint + TS + 写边界" + (touchedDomainCore ? " + build:core" : "") + " + Vitest）！");
    }

    resultRecord.status = "success";
  }
} catch (err) {
  if (resultRecord.status === "initialized") resultRecord.status = "error";
  resultRecord.errorMessage = redactSecrets(err.message);
  console.error(`[FAIL] ${resultRecord.errorMessage}`);
} finally {
  resultRecord.durationSec = Number(((Date.now() - t0) / 1000).toFixed(2));
  if (fs.existsSync(tmpModelPatchPath)) {
    fs.rmSync(tmpModelPatchPath, { force: true });
  }
  // 务必在任何 worktree 删除操作之前安全拆掉 node_modules 目录联接
  unmountNodeModulesJunction(worktreeDir);

  const reportFile = path.join(reportDir, `${sanitizeSegment(roleName)}-${ticketId}.json`);
  fs.writeFileSync(reportFile, JSON.stringify(resultRecord, null, 2) + "\n", "utf8");

  const ledgerPath = path.join(ROOT, "tools", "quota-ledger.json");
  if (fs.existsSync(ledgerPath) && !dryRun) {
    try {
      const ledger = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
      if (!Array.isArray(ledger.dshRuns)) ledger.dshRuns = [];
      ledger.dshRuns.push({
        timestamp: resultRecord.timestamp,
        ticketId,
        role: roleName,
        requestedProvider: role.provider,
        requestedModel: role.modelAlias,
        actualProvider: resultRecord.actualProvider,
        actualModelAlias: resultRecord.actualModelAlias,
        fallbackSteps: resultRecord.fallbackHistory.length,
        durationSec: resultRecord.durationSec,
        status: resultRecord.status,
        hostGatesPassed: resultRecord.checkPassed,
        changedFilesCount: resultRecord.changedFiles.length
      });
      fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + "\n", "utf8");
    } catch {
      // 不因台账解析阻塞主流程
    }
  }

  if (!keepWorktree && (dryRun || resultRecord.status !== "success")) {
    runGit(ROOT, ["worktree", "remove", "--force", worktreeDir], true);
    if (dryRun) {
      runGit(ROOT, ["branch", "-D", branchName], true);
    }
  }
}

if (resultRecord.status !== "success" && resultRecord.status !== "dry_run_ok") {
  process.exit(1);
}
console.log(`[OK] DSH Worker 完成 (${resultRecord.status}，落地模型: ${resultRecord.actualProvider}/${resultRecord.actualModelAlias})，耗时 ${resultRecord.durationSec}s，报告见 reports/dsh-workers/`);
