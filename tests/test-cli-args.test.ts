/**
 * CLI 参数解析单元测试
 *
 * 验证 README 中使用的 --goal / --mode 参数与位置参数解析一致。
 */

import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { parseArgs } from "../packages/cli/src/index.js";
import { createEngineAdapter } from "../packages/cli/src/run-engine.js";
import { CursorPlatformAdapter } from "../packages/adapter-cursor-sdk/src/adapter.js";

describe("cli args", () => {
  it("parses --goal and --mode", () => {
    const args = parseArgs([
      "--goal",
      "Build a REST API",
      "--mode",
      "safe",
      "--model",
      "claude-opus-4-20250514",
    ]);
    assert.equal(args.userRequest, "Build a REST API");
    assert.equal(args.mode, "safe");
    assert.equal(args.modelOverride, "claude-opus-4-20250514");
  });

  it("supports positional goal and mode flags", () => {
    const args = parseArgs(["Add dark mode", "--unsafe"]);
    assert.equal(args.userRequest, "Add dark mode");
    assert.equal(args.mode, "unsafe");
  });

  it("supports --help", () => {
    assert.equal(parseArgs(["--help"]).showHelp, true);
  });

  it("engine child process creates and injects CursorPlatformAdapter", () => {
    const adapter = createEngineAdapter();
    assert.ok(adapter instanceof CursorPlatformAdapter);
  });
});
