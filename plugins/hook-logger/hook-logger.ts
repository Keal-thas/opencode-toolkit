import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import type { Plugin } from "@opencode/plugin";

// Header values that carry credentials are never written to disk.
const SECRET_HEADER = /authorization|api-?key|token|cookie|secret/i;

function safeStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(value, (key, val) => {
    if (typeof val === "string" && SECRET_HEADER.test(key)) return "[redacted]";
    if (typeof val === "object" && val !== null) {
      if (seen.has(val)) return "[Circular]";
      seen.add(val);
    }
    if (typeof val === "bigint") return val.toString();
    return val;
  });
}

async function log(name: string, payload: unknown) {
  const dir = join(homedir(), "opencode-hook-output");
  try {
    const line = safeStringify({ ts: new Date().toISOString(), payload }) + "\n";
    await mkdir(dir, { recursive: true });
    await appendFile(join(dir, `${name}.jsonl`), line);
  } catch {
    // never block opencode over logging
  }
}

const SESSION_HOOKS = ["prompt", "context", "compaction", "generate", "title", "model.request", "retry", "fork"] as const;

const plugin: Plugin.Plugin = {
  id: "kealthas-dev.hook-logger",
  async setup(ctx) {
    for (const name of SESSION_HOOKS) {
      await ctx.session.hook(name, (event) => log(`session.${name}`, event));
    }
    // The wire request: what the model server really receives, after every transform.
    await ctx.session.hook("http.request", async (event) => {
      const { request, ...rest } = event;
      const body = await request.clone().text().catch(() => undefined);
      await log("session.http.request", { ...rest, method: request.method, url: request.url, headers: Object.fromEntries(request.headers), body });
    });
    // Status only: reading the body here would hold up the stream.
    await ctx.session.hook("http.response", (event) =>
      log("session.http.response", { sessionID: event.sessionID, kind: event.kind, status: event.response.status }),
    );
    await ctx.tool.hook("execute.before", (event) => log("tool.execute.before", event));
    await ctx.tool.hook("execute.after", (event) => log("tool.execute.after", event));
    await ctx.shell.hook("create.before", ({ env, ...event }) => log("shell.create.before", { ...event, envNames: Object.keys(env) }));
    await ctx.permission.hook("evaluate", (event) => log("permission.evaluate", event));

    const controller = new AbortController();
    void (async () => {
      for await (const event of ctx.event.subscribe({ signal: controller.signal })) await log("event", event);
    })().catch(() => {});
    return () => controller.abort();
  },
};

export default plugin;
