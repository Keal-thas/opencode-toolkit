// Runs a real `opencode run` (OPENCODE_BIN, default `opencode`) against a fake local
// OpenAI-compatible model that answers from a script and records every request, with a
// throwaway HOME and project so the caller's own config is never touched.
import { mkdir, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
export const OPENCODE = process.env.OPENCODE_BIN ?? "opencode";

const text = (m) => (Array.isArray(m.content) ? m.content.map((x) => x.text ?? "").join("\n") : String(m.content ?? ""));

// `reply(request)` gets { system, firstUser, toolNames, tools, toolResults, body } and returns
// { tool, args } for a tool call, or a string for a plain answer that ends the turn.
export function startFakeProvider(reply) {
  const requests = [];
  let calls = 0;
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw);
      const messages = body.messages ?? [];
      const request = {
        body,
        tools: body.tools ?? [],
        toolNames: (body.tools ?? []).map((t) => t.function.name),
        system: messages.filter((m) => m.role === "system" || m.role === "developer").map(text).join("\n"),
        firstUser: text(messages.find((m) => m.role === "user") ?? {}),
        toolResults: messages.filter((m) => m.role === "tool").map(text),
        messages,
      };
      requests.push(request);
      const answer = reply(request);

      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (delta, finish) =>
        res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: body.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
      if (typeof answer === "string") {
        send({ role: "assistant", content: answer }, null);
        send({}, "stop");
      } else {
        send({ role: "assistant", tool_calls: [{ index: 0, id: `call_${++calls}`, type: "function", function: { name: answer.tool, arguments: JSON.stringify(answer.args) } }] }, null);
        send({}, "tool_calls");
      }
      res.end("data: [DONE]\n\n");
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port, requests })));
}

export const fakeModelConfig = (port) => ({
  model: "faketest/fake-model",
  providers: {
    faketest: {
      package: "@opencode/ai/providers/openai-compatible",
      settings: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: "fake" },
      models: { "fake-model": { capabilities: { tools: true, input: ["text"], output: ["text"] }, limit: { context: 128000, output: 8000 } } },
    },
  },
});

export function sandboxEnv(home, project) {
  return {
    ...process.env,
    HOME: home,
    USERPROFILE: home, // os.homedir() reads USERPROFILE on Windows
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local", "share"),
    XDG_CACHE_HOME: join(home, ".cache"),
    XDG_STATE_HOME: join(home, ".local", "state"),
    OPENCODE_DISABLE_MODELS_FETCH: "1",
    PWD: project,
  };
}

export async function writeFiles(root, files) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
}

export async function opencode(args, { project, env }) {
  // `opencode run` reads piped stdin as part of the prompt and waits for it to end; close it so it starts at once.
  const running = execFileAsync(OPENCODE, args, { cwd: project, env, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  running.child.stdin.end();
  const run = await running.catch((e) => e);
  return { code: run.code ?? 0, stdout: `${run.stdout ?? ""}${run.stderr ?? ""}` };
}

// `config` is merged over the fake model; `prepare(project)` can add files and git history.
export async function runOpencode(dir, { reply, config = {}, files = {}, prepare, runArgs = ["go"] }) {
  const home = join(dir, "home");
  const project = join(dir, "project");
  const { server, port, requests } = await startFakeProvider(reply);
  try {
    await mkdir(project, { recursive: true });
    await writeFiles(home, { ".config/opencode/opencode.jsonc": JSON.stringify({ ...fakeModelConfig(port), ...config }) });
    await writeFiles(project, files);
    await prepare?.(project);
    const env = sandboxEnv(home, project);
    const { code, stdout } = await opencode(["run", "--standalone", ...runArgs], { project, env });
    return { home, project, env, requests, code, stdout };
  } finally {
    server.close();
  }
}
