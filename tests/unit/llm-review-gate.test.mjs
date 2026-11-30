// llm-review-gate.ts only touches what setup() receives, so it runs here with a fake context and no model.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const fakeHome = await mkdtemp(join(tmpdir(), "llm-review-gate-test-"));
process.env.HOME = fakeHome;
process.env.USERPROFILE = fakeHome;

const { default: plugin } = await import("../../plugins/llm-review-gate/llm-review-gate.ts");

after(() => rm(fakeHome, { recursive: true, force: true }));

async function gate(reply, { options = {} } = {}) {
  const calls = [];
  let hook;
  await plugin.setup({
    options,
    session: { get: async () => ({ model: { providerID: "p", id: "session-model" } }) },
    experimental: { generate: { text: async (input) => { calls.push(input); return { text: await reply() }; } } },
    tool: { hook: async (_name, fn) => { hook = fn; } },
  });
  const run = (tool = "shell", command = "ls") => hook({ tool, sessionID: "s", id: "c", input: { command } });
  return { run, calls };
}

const lastLog = async () => JSON.parse((await readFile(join(fakeHome, "opencode-hook-output", "llm-review.jsonl"), "utf-8")).trim().split("\n").at(-1));

test("lets an ALLOW verdict through, reviewing with the session's model", async () => {
  const { run, calls } = await gate(() => "ALLOW");
  await assert.doesNotReject(() => run("shell", "ls -la"));
  assert.equal(calls[0].model.id, "session-model");
  assert.match(calls[0].prompt, /Command:\nls -la$/);
  assert.equal((await lastLog()).verdict, "allow");
});

test("the model option overrides the session's model", async () => {
  const { run, calls } = await gate(() => "ALLOW", { options: { model: "vllm/qwen/reviewer" } });
  await run();
  assert.deepEqual(calls[0].model, { providerID: "vllm", id: "qwen/reviewer" });
});

test("blocks on BLOCK and surfaces the reason", async () => {
  const { run } = await gate(() => "BLOCK: deletes the home directory");
  await assert.rejects(() => run("shell", "rm -rf ~"), /deletes the home directory/);
  assert.equal((await lastLog()).verdict, "block");
});

test("blocks when the verdict cannot be parsed", async () => {
  const { run } = await gate(() => "ALLOWED, probably? not sure");
  await assert.rejects(() => run(), /could not parse/);
  assert.equal((await lastLog()).verdict, "unclear");
});

test("blocks when the review call fails", async () => {
  const { run } = await gate(() => { throw new Error("model server down"); });
  await assert.rejects(() => run(), /review unavailable.*model server down/);
  assert.equal((await lastLog()).verdict, "error");
});

test("never reviews other tools", async () => {
  const { run, calls } = await gate(() => "BLOCK: should never run");
  await run("edit");
  assert.equal(calls.length, 0);
});
