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
    .replace(/((?:api[_-]?key|apiKey|secret|token|authorization|password)\s*[:=]\s*["']?)([^"'\s\r\n,}\]]+)/gi, "$1[REDACTED]");
}

const args = parseArgs(process.argv.slice(2));
const roleName = args.role;
const ticketId = sanitizeSegment(args.ticket || `T-${Date.now()}`);
const taskPrompt = args.task || (args["task-file"] ? fs.readFileSync(path.resolve(ROOT, args["task-file"]), "utf8") : "");
const dryRun = Boolean(args["dry-run"]);
const keepWorktree = Boolean(args["keep-worktree"]);
const baseRef = args.base || "HEAD";

const configPath = path.join(ROOT, ".dsh", "factory-models.json");
if (!fs.existsSync(configPath)) {
  console.error(`[FAIL] 缺少模型路由配置: ${configPath}`);
  process.exit(1);
}
const cfg = JSON.parse(fs.readFileSync(configPath, "utf8"));

if (!roleName || !cfg.roles[roleName]) {
  console.error(`用法: node tools/run-dsh-worker.mjs --role <${Object.keys(cfg.roles).join("|")}> --ticket <id> --task "<prompt>" [--dry-run] [--keep-worktree] [--base HEAD]`);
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

const sysPromptPath = path.join(ROOT, ".dsh", "system-prompt-factory.md");
const sysPrompt = fs.existsSync(sysPromptPath) ? fs.readFileSync(sysPromptPath, "utf8") : "";

const fullPrompt = [
  sysPrompt,
  "",
  `[工单编号] ${ticketId}`,
  `[角色] ${roleName} (${role.provider} / ${role.modelAlias})`,
  `[允许写入目录白名单] ${role.allowedWritePrefixes.join(", ")}`,
  `[任务要求]`,
  taskPrompt || "(dry-run verification only)"
].join("\n");

// 生成临时单角色 model overlay patch（精确覆盖 agent-default-model，不污染全局配置）
const tmpModelPatchPath = path.join(reportDir, `.tmp-${sanitizeSegment(roleName)}-${ticketId}.patch.yaml`);
const modelPatchYaml = [
  "- id: agent-default-model",
  "  name: '@deepseek-ai/dsh-agent-default-model'",
  "  config:",
  `    provider: ${role.provider}`,
  `    model: ${role.modelAlias}`,
  ""
].join("\n");

// 组装 DSH CLI 参数（按 dsh 0.3.0-rc.1 实测协议：--profile headless --patch <base> --patch <model> ... -）
const dshBinary = process.env.DSH_CLI_EXE || cfg.dshCli.binary || "dsh";
const dshArgs = [];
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
  dshArgs.push(cfg.dshCli.promptArg, fullPrompt);
} else {
  dshArgs.push(fullPrompt);
}

const resultRecord = {
  timestamp: new Date().toISOString(),
  ticketId,
  role: roleName,
  provider: role.provider,
  modelAlias: role.modelAlias,
  branchName,
  worktreeDir,
  timeoutSec: role.timeoutSec,
  dryRun,
  status: "initialized",
  durationSec: 0,
  changedFiles: [],
  roleBoundaryViolations: [],
  checkPassed: null,
  escalateTo: null,
  stdoutTail: "",
  stderrTail: ""
};

const t0 = Date.now();

try {
  // 1. 清理残留同名 worktree（若有）
  if (fs.existsSync(worktreeDir)) {
    runGit(ROOT, ["worktree", "remove", "--force", worktreeDir], true);
    fs.rmSync(worktreeDir, { recursive: true, force: true });
  }

  // 2. 创建独立隔离 Git Worktree + 明确规范分支（杜绝 detached HEAD 与多进程互相踩文件）
  const branchExists = runGit(ROOT, ["show-ref", "--verify", "--quiet", `refs/heads/${branchName}`], true).status === 0;
  if (branchExists) {
    runGit(ROOT, ["worktree", "add", worktreeDir, branchName]);
  } else {
    runGit(ROOT, ["worktree", "add", "-b", branchName, worktreeDir, baseRef]);
  }
  console.log(`[OK] 已创建隔离 Worktree: ${worktreeDir} (分支: ${branchName})`);

  if (dryRun) {
    resultRecord.status = "dry_run_ok";
    console.log(`[DRY-RUN] 计划执行命令: ${dshBinary} ${dshArgs.join(" ")} (stdin: ${fullPrompt.length} chars)`);
  } else {
    fs.writeFileSync(tmpModelPatchPath, modelPatchYaml, "utf8");

    // 3. 在隔离 Worktree 内非交互调用 DSH CLI（通过 stdin '-' 传 Prompt，并施加角色硬超时）
    console.log(`[RUN] 启动 DSH Worker (${roleName} -> ${role.provider}/${role.modelAlias}, timeout=${role.timeoutSec}s)...`);
    const execRes = spawnSync(dshBinary, dshArgs, {
      cwd: worktreeDir,
      input: cfg.dshCli.promptViaStdin ? fullPrompt : "",
      encoding: "utf8",
      shell: process.platform === "win32",
      timeout: role.timeoutSec * 1000,
      windowsHide: true
    });

    resultRecord.stdoutTail = redactSecrets((execRes.stdout || "").slice(-1500));
    resultRecord.stderrTail = redactSecrets((execRes.stderr || "").slice(-1500));

    if (execRes.error && execRes.error.code === "ETIMEDOUT") {
      resultRecord.status = "timeout";
      resultRecord.escalateTo = role.escalateTo;
      throw new Error(`DSH Worker 超时（>${role.timeoutSec}s），建议升级至 ${role.escalateTo}`);
    }
    if (execRes.status !== 0) {
      resultRecord.status = "dsh_failed";
      resultRecord.escalateTo = role.escalateTo;
      throw new Error(`DSH CLI 退出码异常 (${execRes.status}): ${resultRecord.stderrTail || resultRecord.stdoutTail}`);
    }

    // 4. 校验实际文件变更 + 角色目录白名单 + 禁止改动 .meta/.scene/.prefab
    const statusOut = runGit(worktreeDir, ["status", "--porcelain"]).stdout;
    const changed = statusOut
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => line.slice(3).trim().replace(/^"|"$/g, "").replace(/\\/g, "/"));
    resultRecord.changedFiles = changed;

    if (changed.length === 0) {
      resultRecord.status = "no_files_changed";
      resultRecord.escalateTo = role.escalateTo;
      throw new Error("DSH Worker 退出码为 0，但未在 Worktree 中产生任何文件写入变更（请核查沙盒或审批日志）");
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

    // 5. 在 Worktree 内执行分支写边界门禁
    const boundaryCheck = spawnSync(
      process.execPath,
      [path.join(worktreeDir, "tools", "check-branch-boundaries.mjs")],
      { cwd: worktreeDir, encoding: "utf8", windowsHide: true }
    );
    resultRecord.checkPassed = boundaryCheck.status === 0;
    if (!resultRecord.checkPassed) {
      resultRecord.status = "gate_failed";
      throw new Error(`分支写边界门禁未通过: ${boundaryCheck.stderr || boundaryCheck.stdout}`);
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

  // 写入单次执行报告
  const reportFile = path.join(reportDir, `${sanitizeSegment(roleName)}-${ticketId}.json`);
  fs.writeFileSync(reportFile, JSON.stringify(resultRecord, null, 2) + "\n", "utf8");

  // 同步追加记录到配额台账（若存在）
  const ledgerPath = path.join(ROOT, "tools", "quota-ledger.json");
  if (fs.existsSync(ledgerPath) && !dryRun) {
    try {
      const ledger = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
      if (!Array.isArray(ledger.dshRuns)) ledger.dshRuns = [];
      ledger.dshRuns.push({
        timestamp: resultRecord.timestamp,
        ticketId,
        role: roleName,
        provider: role.provider,
        modelAlias: role.modelAlias,
        durationSec: resultRecord.durationSec,
        status: resultRecord.status,
        changedFilesCount: resultRecord.changedFiles.length
      });
      fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + "\n", "utf8");
    } catch {
      // 不因台账解析阻塞主流程
    }
  }

  // 非保留模式清理临时 Worktree（dry-run 默认自动清理）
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
console.log(`[OK] DSH Worker 完成 (${resultRecord.status})，耗时 ${resultRecord.durationSec}s，报告见 reports/dsh-workers/`);
