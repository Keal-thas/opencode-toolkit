// loop-guard.ts only reads what opencode passes to its hooks, so it runs here with a fake context - no opencode, no model.
import { test } from "node:test";
import assert from "node:assert/strict";

const { default: plugin } = await import("../../plugins/loop-guard/loop-guard.ts");

async function load() {
  const hooks = {};
  const register = (domain) => ({ hook: async (name, fn) => { hooks[`${domain}.${name}`] = fn; } });
  await plugin.setup({ tool: register("tool"), session: register("session") });
  return hooks;
}

// Drives one tool call through the hooks the way opencode does: before, then (if it did not throw) after.
async function call(hooks, { tool = "read", input = { path: "/a" }, content = "same", sessionID = "s1", fail = false } = {}) {
  await hooks["tool.execute.before"]({ tool, sessionID, input });
  const after = fail ? { tool, sessionID, input, status: "error", error: new Error("no") } : { tool, sessionID, input, status: "completed", result: { content } };
  await hooks["tool.execute.after"](after);
  return after.result?.content;
}

const text = (content) => (typeof content === "string" ? content : content.map((c) => c.text).join(""));

test("appends a notice from the 3rd identical call with an identical result", async () => {
  const hooks = await load();
  assert.equal(await call(hooks), "same");
  assert.equal(await call(hooks), "same");
  assert.match(await call(hooks), /^same\n\n\[REPEATED TOOL CALL - STOP\]/);
});

test("appends the notice to list content as one more text part", async () => {
  const hooks = await load();
  const content = [{ type: "text", text: "same" }];
  await call(hooks, { content });
  await call(hooks, { content });
  const third = await call(hooks, { content });
  assert.equal(third.length, 2);
  assert.match(text(third), /REPEATED TOOL CALL/);
  assert.equal(content.length, 1, "the original result is not mutated");
});

test("the notice does not make the next identical result look like a change", async () => {
  const hooks = await load();
  for (let i = 0; i < 3; i++) await call(hooks);
  assert.equal((await call(hooks)).match(/REPEATED TOOL CALL/g).length, 1);
});

test("a different result restarts the run, so a legitimate re-read never accumulates", async () => {
  const hooks = await load();
  await call(hooks, { content: "v1" });
  await call(hooks, { content: "v1" });
  await call(hooks, { content: "v2" });
  assert.equal(await call(hooks, { content: "v2" }), "v2");
});

test("different arguments restart the run, and key order does not matter", async () => {
  const hooks = await load();
  await call(hooks, { input: { a: 1, b: 2 } });
  await call(hooks, { input: { b: 2, a: 1 } });
  assert.match(await call(hooks, { input: { a: 1, b: 2 } }), /REPEATED TOOL CALL/);
  assert.equal(await call(hooks, { input: { a: 1, b: 3 } }), "same");
});

test("refuses the 6th identical read-only call", async () => {
  const hooks = await load();
  const grep = { tool: "grep", input: { pattern: "x" } };
  for (let i = 0; i < 5; i++) await call(hooks, grep);
  await assert.rejects(() => call(hooks, grep), /Refusing to run "grep"/);
  await assert.rejects(() => call(hooks, grep), /Refusing/);
  assert.equal(await call(hooks, { tool: "grep", input: { pattern: "y" } }), "same");
});

test("counts failing calls too", async () => {
  const hooks = await load();
  for (let i = 0; i < 5; i++) await call(hooks, { fail: true });
  await assert.rejects(() => call(hooks, { fail: true }), /Refusing to run "read"/);
});

test("warns but never refuses a tool with side effects", async () => {
  const hooks = await load();
  let last;
  for (let i = 0; i < 8; i++) last = await call(hooks, { tool: "shell", input: { command: "make" } });
  assert.match(last, /REPEATED TOOL CALL/);
});

test("a new user message resets the session, and sessions are independent", async () => {
  const hooks = await load();
  for (let i = 0; i < 5; i++) await call(hooks, { sessionID: "a" });
  assert.equal(await call(hooks, { sessionID: "b" }), "same", "another session is unaffected");
  await hooks["session.prompt"]({ sessionID: "a" });
  assert.equal(await call(hooks, { sessionID: "a" }), "same");
});

test("ignores the subagent tool", async () => {
  const hooks = await load();
  for (let i = 0; i < 8; i++) assert.equal(await call(hooks, { tool: "subagent", input: { prompt: "x" } }), "same");
});
