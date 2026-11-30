#!/usr/bin/env node
// Integration test for plugins/: all of them loaded into a real `opencode run` against a fake
// model (lib/harness.mjs). This is what proves the plugins load and their hooks fire in the real
// tool pipeline; the unit tests only prove their own logic.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runOpencode } from "./lib/harness.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const plugins = [join(REPO_ROOT, "plugins", "hook-logger")];

const workDir = await mkdtemp(join(tmpdir(), "plugins-test-"));
after(() => rm(workDir, { recursive: true, force: true }));

test("hook-logger acts inside the real tool pipeline", async () => {
  let step = 0;
  const run = await runOpencode(join(workDir, "run"), {
    files: { "a.txt": "alpha-content\n" },
    config: { plugins },
    reply: (request) => {
      if (request.toolNames.length === 0) return "title";
      return step++ === 0 ? { tool: "read", args: { path: "a.txt" } } : "all done";
    },
  });
  const results = run.requests.filter((r) => r.toolNames.length).at(-1)?.toolResults ?? [];
  assert.match(results[0] ?? "", /alpha-content/, `the model should have seen the file\n--- output ---\n${run.stdout}`);

  const log = await readFile(join(run.home, "opencode-hook-output", "session.http.request.jsonl"), "utf-8");
  assert.match(log, /alpha-content/, "hook-logger captured the request body sent to the model");
  assert.doesNotMatch(log, /Bearer fake/, "and not its credentials");
});
