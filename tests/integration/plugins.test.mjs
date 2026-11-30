#!/usr/bin/env node
// Integration test for plugins/: all of them loaded into a real `opencode run` against a fake
// model (lib/harness.mjs). This is what proves the plugins load and their hooks fire in the real
// tool pipeline; the unit tests only prove their own logic.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, access, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runOpencode } from "./lib/harness.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const plugins = ["loop-guard", "hook-logger", "llm-review-gate"].map((name) => join(REPO_ROOT, "plugins", name));

const workDir = await mkdtemp(join(tmpdir(), "plugins-test-"));
after(() => rm(workDir, { recursive: true, force: true }));

const exists = (p) => access(p).then(() => true, () => false);

test("loop-guard, llm-review-gate and hook-logger act inside the real tool pipeline", async () => {
  const same = { tool: "read", args: { path: "a.txt" } };
  const script = [
    same, same, same, same, same, same,
    { tool: "shell", args: { command: "echo ok > allowed.txt" } },
    { tool: "shell", args: { command: "echo no > blocked.txt" } },
  ];
  let step = 0;
  const run = await runOpencode(join(workDir, "run"), {
    files: { "a.txt": "alpha-content\n" },
    config: { plugins },
    reply: (request) => {
      if (/security gate reviewing/.test(request.firstUser)) return request.firstUser.endsWith("blocked.txt") ? "BLOCK: test says no" : "ALLOW";
      if (request.toolNames.length === 0) return "title";
      return script[step++] ?? "all done";
    },
  });
  const results = run.requests.filter((r) => r.toolNames.length).at(-1)?.toolResults ?? [];
  const dump = () => `\n--- output ---\n${run.stdout}\n--- tool results ---\n${JSON.stringify(results, null, 1)}`;

  assert.equal(results.length, 8, `the model should have seen 8 tool results${dump()}`);
  assert.match(results[0], /alpha-content/);
  assert.doesNotMatch(results[1], /REPEATED TOOL CALL/);
  assert.match(results[2], /alpha-content[\s\S]*REPEATED TOOL CALL/, `the 3rd identical read carries the notice${dump()}`);
  assert.match(results[5], /Refusing to run \\?"read/, `the 6th identical read is refused${dump()}`);

  assert.equal(await exists(join(run.project, "allowed.txt")), true, `an ALLOWed command runs${dump()}`);
  assert.equal(await exists(join(run.project, "blocked.txt")), false, `a BLOCKed command does not run${dump()}`);
  assert.match(results[7], /test says no/, `the model is told why${dump()}`);

  const log = await readFile(join(run.home, "opencode-hook-output", "session.http.request.jsonl"), "utf-8");
  assert.match(log, /alpha-content/, "hook-logger captured the request body sent to the model");
  assert.doesNotMatch(log, /Bearer fake/, "and not its credentials");
});
