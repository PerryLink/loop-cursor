#!/usr/bin/env node
/**
 * loop-cursor 引擎子进程入口
 *
 * CLI 通过 node 启动本文件，在这里创建 CursorPlatformAdapter 并注入 engineLoop。
 * 独立成文件（而不是 node -e 单行脚本）便于构建后直接被 Node 加载。
 *
 * @module cli/run-engine
 */
import { engineLoop } from "@loop-cursor/core";
import { CursorPlatformAdapter } from "@loop-cursor/adapter-cursor-sdk";

/** 创建并返回注入给引擎的 Cursor PlatformAdapter。 */
export function createEngineAdapter(): CursorPlatformAdapter {
  const projectRoot = process.env.LOOP_CURSOR_PROJECT_ROOT ?? process.cwd();
  return new CursorPlatformAdapter(projectRoot);
}

/** 运行引擎进程主逻辑。 */
export async function runEngine(): Promise<void> {
  const adapter = createEngineAdapter();
  const state = await engineLoop(adapter);
  process.exit(state.termination.status === "complete" ? 0 : 1);
}

const isDirectRun =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("run-engine.js") ||
    process.argv[1].endsWith("run-engine.ts"));

if (isDirectRun) {
  runEngine().catch((err: unknown) => {
    console.error(`[loop-cursor] 引擎错误: ${(err as Error).message ?? String(err)}`);
    process.exit(1);
  });
}
