#!/usr/bin/env node
/**
 * loop-cursor CLI M3 — 完整闭环引擎
 * 解析参数、验证环境、初始化目录、写state、spawn引擎子进程。
 * @module cli @version 0.3.0
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import type { RunMode } from "@loop-cursor/core";
import {
  RunModeEnum, DEFAULT_MODEL,
  EXPECTED_SDK_VERSION, buildInitialState,
} from "@loop-cursor/core";

export interface CliArgs {
  mode: RunMode; userRequest: string; skipCompatCheck: boolean;
  modelOverride: string; showHelp: boolean;
}

/** 解析 CLI 参数 */
export function parseArgs(argv: string[] = process.argv.slice(2)): CliArgs {
  const a = argv;
  const r: CliArgs = {
    mode: RunModeEnum.AUTO, userRequest: "", skipCompatCheck: false,
    modelOverride: "", showHelp: false,
  };
  for (let i=0;i<a.length;i++) {
    switch (a[i]) {
      case "--safe": r.mode = RunModeEnum.SAFE; break;
      case "--unsafe": r.mode = RunModeEnum.UNSAFE; break;
      case "--interactive": r.mode = RunModeEnum.INTERACTIVE; break;
      case "--no-check": r.skipCompatCheck = true; break;
      case "--model": if (i+1<a.length) r.modelOverride = a[++i]; break;
      case "--goal": if (i+1<a.length) r.userRequest = appendRequest(r.userRequest, a[++i]); break;
      case "--mode": {
        if (i+1<a.length) {
          const m = a[++i];
          if (m === "safe" || m === "auto" || m === "unsafe" || m === "interactive") {
            r.mode = m as RunMode;
          } else {
            console.error(`错误: 未知模式 "${m}"（可选 safe|auto|unsafe|interactive）`);
            process.exit(2);
          }
        }
        break;
      }
      case "--help": r.showHelp = true; break;
      default:
        if (a[i] && !a[i].startsWith("--"))
          r.userRequest = appendRequest(r.userRequest, a[i]);
    }
  }
  return r;
}

/** 追加目标描述片段 */
function appendRequest(current: string, part: string): string {
  return current ? `${current} ${part}` : part;
}

/** 输出帮助信息 */
function printHelp(): void {
  console.log(`loop-cursor — Cursor 自动设计->实施->测试->验证全闭环

用法: loop-cursor [选项] "<目标>"

选项:
  --goal <目标>   开发目标（等同于位置参数）
  --mode <mode>   模式: safe|auto|unsafe|interactive
  --safe          安全模式(L1): 闸门全开，关键步骤等待确认
  --unsafe        无限制模式(L3): 仅拦截灾难性操作
  --interactive   协作模式: 决策点暂停等回复
  --model <id>    指定模型
  --no-check      跳过兼容性检查
  --help          帮助

环境变量: CURSOR_API_KEY(必需) https://cursor.com/settings/api
版本: 0.3.0 (M3)`);
}

/** CLI 主入口 */
async function main(): Promise<void> {
  const a = parseArgs();
  if (a.showHelp) { printHelp(); process.exit(0); }
  if (!a.userRequest) {
    console.error('错误: 未指定目标。loop-cursor "<目标>"\n--help 查看帮助');
    process.exit(1);
  }
  // Node.js >=22
  if (parseInt(process.versions.node,10) < 22) {
    console.error(`需要 Node.js>=22 当前:${process.versions.node}`);
    process.exit(1);
  }
  console.log(`[CLI] Node ${process.versions.node}`);
  // CURSOR_API_KEY
  const k = process.env.CURSOR_API_KEY;
  if (!k) {
    console.error('严重: CURSOR_API_KEY 未设\nexport CURSOR_API_KEY=cur-...');
    process.exit(1);
  }
  if (!k.startsWith("cur-")) console.warn('key 不以 cur- 开头');
  // 目录 + state.json
  const sd = resolve(".cursor", "loop-cursor");
  const ad = resolve(sd, "artifacts");
  mkdirSync(ad, { recursive: true });
  const m = a.modelOverride || DEFAULT_MODEL;
  const statePath = resolve(sd, "state.json");
  if (!existsSync(statePath)) {
    writeFileSync(statePath,
      JSON.stringify(buildInitialState(a.userRequest,a.mode,m),null,2),"utf-8");
  } else {
    // 保留已有 state.json，以便中断/重启后从上次 phase 继续
    console.log("[CLI] 检测到已有 state.json，继续上次运行（如需重新开始请先删除该文件）");
  }
  // 摘要
  console.log(`\n=== loop-cursor M3 ===\n  目标: ${a.userRequest}\n  模式: ${a.mode}\n  模型: ${m}\n  版本: ${EXPECTED_SDK_VERSION}`);
  // 定位引擎入口（构建后为 dist/run-engine.js；源码运行为 src/run-engine.ts）
  const here = dirname(fileURLToPath(import.meta.url));
  const engineEntry = [join(here, "run-engine.js"), join(here, "run-engine.ts")]
    .find((p) => existsSync(p));
  if (!engineEntry) {
    console.error("错误: 找不到引擎入口 run-engine.js / run-engine.ts，请先运行 npm run build");
    process.exit(1);
  }

  // Spawn 引擎（在子进程中创建并注入 PlatformAdapter）
  const ce = {
    ...process.env,CURSOR_API_KEY:k,
    LOOP_CURSOR_STATE_DIR:sd,LOOP_CURSOR_ARTIFACTS_DIR:ad,
    LOOP_CURSOR_MODE:a.mode,LOOP_CURSOR_MODEL:m,
  };
  const c = spawn("node", [engineEntry], { stdio: "inherit", env: ce, shell: false });
  // 转发信号
  process.on("SIGINT", () => { if (!c.killed) c.kill("SIGINT"); process.exit(0); });
  process.on("SIGTERM", () => { if (!c.killed) c.kill("SIGTERM"); });
  c.on("exit", (cd, sg) => {
    console.log(`\n[CLI] 引擎退出 (${sg || cd || 0})`);
    process.exit(cd ?? 0);
  });
}
// 仅在被直接执行时启动（被测试 import 时不执行）
const isDirectRun =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("/index.js") ||
    process.argv[1].endsWith("/index.ts") ||
    process.argv[1].endsWith("\\index.js") ||
    process.argv[1].endsWith("\\index.ts"));

if (isDirectRun) {
  main();
}
