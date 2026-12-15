/**
 * cursor-sdk-client 单元测试
 *
 * 用可注入的 mock agent 验证 @cursor/sdk v1.0.12 的真实调用契约：
 *   Agent.create() → agent.send(message, { model: { id } }) → run.wait()
 */

import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { CursorSdkSession } from "../packages/loop-core/src/cursor-sdk-client.js";
import type { CursorSdkAgentLike } from "../packages/loop-core/src/cursor-sdk-client.js";

describe("cursor-sdk-client", () => {
  it("uses Agent.create + send + run.wait contract", async () => {
    const received: Array<Record<string, unknown>> = [];
    const sent: Array<Record<string, unknown>> = [];
    let closed = false;
    const fakeAgent: CursorSdkAgentLike = {
      async send(message, options) {
        sent.push({ message, options });
        return {
          wait: async () => ({ status: "finished", result: "hello from mock" }),
        };
      },
      close() {
        closed = true;
      },
    };

    const session = new CursorSdkSession({
      model: "claude-sonnet-4-20250514",
      apiKey: "cur-test",
      cwd: "/tmp/project",
      createAgent: async (options) => {
        received.push(options as unknown as Record<string, unknown>);
        return fakeAgent;
      },
    });

    const response = await session.send("do the task");
    assert.equal(response.text, "hello from mock");
    assert.deepEqual(received, [
      {
        model: "claude-sonnet-4-20250514",
        apiKey: "cur-test",
        cwd: "/tmp/project",
      },
    ]);
    assert.deepEqual(sent, [
      { message: "do the task", options: { model: { id: "claude-sonnet-4-20250514" } } },
    ]);

    session.close();
    assert.equal(closed, true);
  });

  it("throws AUTH_ERROR when CURSOR_API_KEY is missing", async () => {
    const previous = process.env.CURSOR_API_KEY;
    delete process.env.CURSOR_API_KEY;
    try {
      const session = new CursorSdkSession({ model: "cursor-small" });
      await assert.rejects(() => session.send("hello"), /AUTH_ERROR/);
    } finally {
      if (previous !== undefined) process.env.CURSOR_API_KEY = previous;
    }
  });

  it("surfaces failed runs as errors", async () => {
    const session = new CursorSdkSession({
      model: "cursor-small",
      apiKey: "cur-test",
      createAgent: async () => ({
        send: async () => ({
          wait: async () => ({ status: "error", result: "boom" }),
        }),
      }),
    });
    await assert.rejects(() => session.send("hello"), /AGENT_RUN_ERROR: boom/);
  });
});
