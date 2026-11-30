#!/usr/bin/env node
// Integration test for the `verifier` agent and the system-prompt override shipped in
// deploy/opencode.jsonc.example, run through a real `opencode run` against a fake model
// (lib/harness.mjs). It proves that the verifier is offered no edit or web tools, that a shell
// command outside the allowlist does not run, that the git commands its prompt names do, and
// that the main agent is refused the commands that delete or move files.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, access, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { runOpencode, writeFiles } from "./lib/harness.mjs";

const execFileAsync = promisify(execFile);
const deploy = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "deploy");

const example = JSON.parse((await readFile(join(deploy, "opencode.jsonc.example"), "utf-8")).replace(/^\s*\/\/.*$/gm, ""));
const systemPrompt = await readFile(join(deploy, "system-prompt.txt"), "utf-8");
const verifierPrompt = await readFile(join(deploy, "verifier-prompt.txt"), "utf-8");
// The example refers to the prompts as {file:./...}, relative to the config file: inline them here.
const config = {
  permissions: example.permissions,
  policies: example.policies,
  agents: { build: { system: systemPrompt }, verifier: { ...example.agents.verifier, system: verifierPrompt } },
};

const workDir = await mkdtemp(join(tmpdir(), "verifier-agent-test-"));
after(() => rm(workDir, { recursive: true, force: true }));

const exists = (p) => access(p).then(() => true, () => false);

// A small git repo: a committed file, a modified one and an untracked one.
async function repo(project) {
  const git = (...args) => execFileAsync("git", args, { cwd: project });
  await git("init", "-q", "-b", "master");
  await git("config", "user.email", "t@example.com");
  await git("config", "user.name", "t");
  await writeFiles(project, { "a.txt": "one\n", "victim.txt": "keep me\n" });
  await git("add", ".");
  await git("commit", "-q", "-m", "init");
  await writeFiles(project, { "a.txt": "one\ntwo-changed-line\n", "new.txt": "untracked\n" });
}

const isVerifier = (request) => request.system.includes("independent verifier");

async function verify(name, commands) {
  let main = 0;
  let verifier = 0;
  const run = await runOpencode(join(workDir, name), {
    config,
    prepare: repo,
    reply: (request) => {
      if (request.toolNames.length === 0) return "title";
      if (isVerifier(request)) {
        const command = commands[verifier++];
        return command ? { tool: "shell", args: { command } } : "VERDICT: UNVERIFIABLE";
      }
      return main++ === 0 ? { tool: "subagent", args: { agent: "verifier", description: "verify the change", prompt: "Check that a.txt got a second line." } } : "all done";
    },
  });
  const seen = run.requests.filter((r) => r.toolNames.length);
  const verifierRequests = seen.filter(isVerifier);
  const dump = () => `\n--- output ---\n${run.stdout}\n--- verifier ---\n${JSON.stringify(verifierRequests.at(-1)?.toolResults, null, 1)}`;
  return { ...run, mainRequests: seen.filter((r) => !isVerifier(r)), verifierRequests, dump };
}

test("build gets deploy/system-prompt.txt, and the verifier is offered no edit or web tools", async () => {
  const { mainRequests, verifierRequests, dump } = await verify("tools", ["git status --short"]);
  assert.ok(mainRequests[0].system.startsWith(systemPrompt.slice(0, 200)), "the override replaces the built-in prompt");
  const offered = verifierRequests[0]?.toolNames ?? [];
  for (const tool of ["edit", "write", "patch", "webfetch", "websearch", "subagent"]) {
    assert.ok(!offered.includes(tool), `the verifier is not offered "${tool}", got ${offered}${dump()}`);
  }
  assert.ok(offered.includes("read") && offered.includes("shell"), `it keeps read and shell, got ${offered}`);
});

for (const { name, command, file } of [
  { name: "redirect", command: "git diff > leaked.txt", file: "leaked.txt" },
  { name: "output-flag", command: "git diff --output=leaked.txt", file: "leaked.txt" },
]) {
  test(`the verifier is read-only: \`${command}\` does not run`, async () => {
    const { project, stdout, dump } = await verify(name, [command]);
    assert.match(stdout, /permission requested: shell/, `a command outside the allowlist asks for permission${dump()}`);
    assert.equal(await exists(join(project, file)), false, dump());
  });
}

for (const { name, command } of [
  { name: "rm", command: "rm victim.txt" },
  { name: "compound", command: "git status && rm victim.txt" },
]) {
  test(`the verifier is refused \`${command}\` outright, not asked`, async () => {
    const { project, stdout, dump } = await verify(name, [command]);
    assert.doesNotMatch(stdout, /permission requested/, dump());
    assert.equal(await exists(join(project, "victim.txt")), true, dump());
  });
}

test("the git commands the verifier prompt tells it to use run without asking", async () => {
  const commands = ["git status --short", "git diff HEAD", "git log --oneline origin/master..HEAD", "git diff origin/master...HEAD"];
  const { verifierRequests, stdout, dump } = await verify("allowlisted", commands);
  assert.doesNotMatch(stdout, /permission requested/, dump());
  const results = verifierRequests.at(-1).toolResults;
  assert.equal(results.length, commands.length, `all commands ran${dump()}`);
  assert.match(results[0], /M a\.txt/);
  assert.match(results[1], /\+two-changed-line/, `git diff HEAD shows the uncommitted change${dump()}`);
});

// The main agent under the example's permissions: one shell command, then a final answer.
async function build(name, command, prepare = repo) {
  let step = 0;
  const run = await runOpencode(join(workDir, name), {
    config,
    prepare,
    reply: (request) => {
      if (request.toolNames.length === 0) return "title";
      return step++ === 0 ? { tool: "shell", args: { command } } : "all done";
    },
  });
  const result = run.requests.filter((r) => r.toolNames.length).at(-1)?.toolResults.at(-1) ?? "";
  return { ...run, dump: () => `\n--- output ---\n${run.stdout}\n--- tool result ---\n${result}` };
}

for (const { name, command } of [
  { name: "build-rm", command: "rm victim.txt" },
  { name: "build-mv", command: "mv victim.txt moved.txt" },
  { name: "build-git-rm", command: "git rm -q victim.txt" },
  { name: "build-compound-rm", command: "git status && rm -f victim.txt" },
  { name: "build-git-clean", command: "git clean -fdx" },
]) {
  test(`the main agent cannot remove or move files: \`${command}\` is refused`, async () => {
    const { project, dump } = await build(name, command);
    assert.equal(await exists(join(project, "victim.txt")), true, dump());
    assert.equal(await exists(join(project, "new.txt")), true, dump());
  });
}

test("the deny rules leave ordinary commands and quoted heredocs alone", async () => {
  const command = "cat > out.txt <<'SQL'\nSELECT sid, serial# FROM v$session -- rm \\ `x`\nSQL";
  const { project, dump } = await build("build-heredoc", command);
  assert.match(await readFile(join(project, "out.txt"), "utf-8").catch(() => ""), /v\$session/, dump());
});

test("a project config that allows rm does not lift the policy", async () => {
  const allowing = async (project) => {
    await repo(project);
    await writeFiles(project, { "opencode.jsonc": JSON.stringify({ permissions: [{ action: "shell", resource: "rm *", effect: "allow" }], policies: [{ action: "tool.use", resource: "shell:rm *", effect: "allow" }] }) });
  };
  const { project, dump } = await build("project-allow", "rm victim.txt", allowing);
  assert.equal(await exists(join(project, "victim.txt")), true, dump());
});
