// hook-logger.ts only touches what setup() receives, so it runs here with a fake context.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const fakeHome = await mkdtemp(join(tmpdir(), "hook-logger-test-"));
process.env.HOME = fakeHome;
// os.homedir() reads USERPROFILE on Windows (not HOME) - without this the plugin writes into the real home there.
process.env.USERPROFILE = fakeHome;

const { default: plugin } = await import("../../plugins/hook-logger/hook-logger.ts");

after(() => rm(fakeHome, { recursive: true, force: true }));

const hooks = {};
const register = (domain) => ({ hook: async (name, fn) => { hooks[`${domain}.${name}`] = fn; } });
const cleanup = await plugin.setup({
  session: register("session"),
  tool: register("tool"),
  shell: register("shell"),
  permission: register("permission"),
  event: { subscribe: async function* () {} },
});

const lines = async (name) =>
  (await readFile(join(fakeHome, "opencode-hook-output", `${name}.jsonl`), "utf-8")).trim().split("\n").map((l) => JSON.parse(l));

test("appends each hook to its own file", async () => {
  await hooks["tool.execute.before"]({ tool: "shell", n: 1 });
  await hooks["tool.execute.before"]({ tool: "shell", n: 2 });
  await hooks["session.prompt"]({ sessionID: "s1" });
  assert.deepEqual((await lines("tool.execute.before")).map((l) => l.payload.n), [1, 2]);
  assert.equal((await lines("session.prompt"))[0].payload.sessionID, "s1");
});

test("logs the request body without credentials and leaves the request usable", async () => {
  const request = new Request("http://model.test/v1/chat/completions", { method: "POST", headers: { authorization: "Bearer abc" }, body: '{"model":"m"}' });
  await hooks["session.http.request"]({ sessionID: "s1", request });
  const [{ payload }] = await lines("session.http.request");
  assert.equal(payload.body, '{"model":"m"}');
  assert.equal(payload.headers.authorization, "[redacted]");
  assert.equal(await request.text(), '{"model":"m"}');
});

test("logs environment variable names for shell, never their values", async () => {
  await hooks["shell.create.before"]({ command: "env", env: { API_TOKEN: "abc" } });
  const [{ payload }] = await lines("shell.create.before");
  assert.deepEqual(payload.envNames, ["API_TOKEN"]);
  assert.doesNotMatch(JSON.stringify(payload), /abc/);
});

test("serializes circular references as a marker instead of throwing", async () => {
  const circular = { tool: "read" };
  circular.self = circular;
  await assert.doesNotReject(() => hooks["tool.execute.after"](circular));
  assert.equal((await lines("tool.execute.after"))[0].payload.self, "[Circular]");
});

test("returns a cleanup function", () => assert.equal(typeof cleanup, "function"));
