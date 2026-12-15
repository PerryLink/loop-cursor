/**
 * @cursor/sdk v1.0.12 的最小客户端封装
 *
 * 真实 SDK 的 API 是 `Agent.create(options)` → `agent.send(prompt, options)` → `run.wait()`，
 * 并不存在旧代码里假设的模块级 `agent.send({prompt})`。本模块把这一真实调用路径
 * 集中封装为可复用的 session，供 loop-core 内部 CursorAdapter 与 adapter-cursor-sdk 共享。
 *
 * @module cursor-sdk-client
 */

/** SDK session 配置 */
export interface CursorSdkSessionOptions {
  /** 模型 ID（例如 claude-sonnet-4-20250514） */
  model: string;
  /** 本地 agent 的工作目录 */
  cwd?: string;
  /** API Key；未提供时读取 CURSOR_API_KEY */
  apiKey?: string;
  /**
   * 可注入的 agent 工厂（用于单测/自定义平台）。
   * 未提供时动态 import @cursor/sdk 并调用 Agent.create()。
   */
  createAgent?: (options: {
    model: string;
    apiKey: string;
    cwd: string;
  }) => Promise<CursorSdkAgentLike>;
}

/** 单次 send 的结果 */
export interface CursorPromptResponse {
  /** agent 最终文本 */
  text: string;
  /** SDK 的原始 RunResult */
  raw: unknown;
}

/** 真实 SDK 中 SDKAgent 的最小结构 */
export interface CursorSdkAgentLike {
  send(
    message: string,
    options?: { model?: { id: string } },
  ): Promise<{ wait(): Promise<unknown> }>;
  close?: () => void;
}

interface SdkAgentClass {
  create(options: Record<string, unknown>): Promise<CursorSdkAgentLike>;
}

/** 给 Promise 加超时（超时后 reject，定时器会被清理）。 */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message = "AGENT_TIMEOUT",
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * 一个可跨多次 send 保持上下文的 SDK agent 会话。
 *
 * - 首次 send 时通过 `Agent.create()` 创建本地 agent；
 * - 每次 send 传入 `{ model: { id } }` 以匹配 SDK 的 ModelSelection 结构；
 * - 需要跨轮上下文时复用同一个 session；需要干净上下文时每次新建 session。
 */
export class CursorSdkSession {
  private agent: CursorSdkAgentLike | null = null;

  constructor(private readonly options: CursorSdkSessionOptions) {}

  /** 懒创建底层 agent，并把 SDK 缺失/认证问题转成明确错误。 */
  private async ensureAgent(): Promise<CursorSdkAgentLike> {
    if (this.agent) return this.agent;

    const apiKey = this.options.apiKey ?? process.env.CURSOR_API_KEY;
    if (!apiKey) {
      throw new Error("AUTH_ERROR: CURSOR_API_KEY is not set");
    }

    const cwd = this.options.cwd ?? process.cwd();
    if (this.options.createAgent) {
      this.agent = await this.options.createAgent({
        model: this.options.model,
        apiKey,
        cwd,
      });
      return this.agent;
    }

    const mod = (await import("@cursor/sdk")) as unknown as {
      Agent?: SdkAgentClass;
    };
    if (!mod.Agent || typeof mod.Agent.create !== "function") {
      throw new Error(
        "SDK_API_UNSUPPORTED: @cursor/sdk 未导出 Agent.create（需要 v1.0.12）",
      );
    }

    this.agent = await mod.Agent.create({
      model: { id: this.options.model },
      apiKey,
      local: { cwd },
    });
    return this.agent;
  }

  /** 发送一条 prompt 并等待 run 结束。 */
  async send(prompt: string): Promise<CursorPromptResponse> {
    const agent = await this.ensureAgent();
    const run = await agent.send(prompt, {
      model: { id: this.options.model },
    });
    const raw = await run.wait();

    if (raw && typeof raw === "object") {
      const r = raw as { status?: string; result?: unknown };
      if (r.status === "error") {
        throw new Error(
          `AGENT_RUN_ERROR: ${typeof r.result === "string" ? r.result : "run failed"}`,
        );
      }
    }

    const text =
      raw && typeof raw === "object" && typeof (raw as { result?: unknown }).result === "string"
        ? ((raw as { result: string }).result)
        : "";
    return { text, raw };
  }

  /** 关闭底层 agent（幂等）。 */
  close(): void {
    try {
      this.agent?.close?.();
    } catch {
      /* 关闭失败不影响主流程 */
    }
    this.agent = null;
  }
}
