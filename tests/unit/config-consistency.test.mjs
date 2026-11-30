// Static checks on the config/docs that ship the system-prompt override.
// No opencode install needed - these just read files and parse JSON/markdown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// opencode.jsonc.example is JSONC: it carries whole-line // comments (e.g. the opt-in plugin lines).
const parseJsonc = (text) => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ""));

test("deploy/opencode.jsonc.example is valid JSON wiring build/plan/general to system-prompt.txt", async () => {
  const raw = await readFile(join(repoRoot, "deploy", "opencode.jsonc.example"), "utf-8");
  const config = parseJsonc(raw);
  for (const agent of ["build", "plan", "general"]) {
    assert.equal(config.agents?.[agent]?.system, "{file:./system-prompt.txt}", `agents.${agent}.system`);
  }
});

test("deploy/opencode.jsonc.example wires the memory MCP server as a local, enabled stdio server", async () => {
  const raw = await readFile(join(repoRoot, "deploy", "opencode.jsonc.example"), "utf-8");
  const server = parseJsonc(raw).mcp?.servers?.memory;
  assert.equal(server?.type, "local");
  assert.deepEqual(server?.command, ["mcp-server-memory"]);
  assert.notEqual(server?.disabled, true);
});

test("deploy/system-prompt.txt carries the harness rules opencode's own prompt would have given", async () => {
  const custom = await readFile(join(repoRoot, "deploy", "system-prompt.txt"), "utf-8");
  for (const tag of ["<system-update>", "<background-result>"]) assert.ok(custom.includes(tag), `missing ${tag}`);
});

test("every MCP server in the example lists its tools directly (codemode off)", async () => {
  const raw = await readFile(join(repoRoot, "deploy", "opencode.jsonc.example"), "utf-8");
  for (const [name, server] of Object.entries(parseJsonc(raw).mcp.servers)) {
    assert.equal(server.codemode, false, `mcp.servers.${name}.codemode`);
  }
});

test("deploy/system-prompt.txt is non-empty and doesn't contain upstream's default identity paragraph", async () => {
  const custom = await readFile(join(repoRoot, "deploy", "system-prompt.txt"), "utf-8");
  assert.ok(custom.trim().length > 0, "system-prompt.txt should not be empty");
  // The upstream identity paragraph is the clearest signal the override
  // didn't actually take effect - our replacement must not contain it.
  assert.ok(!custom.includes("interactive CLI tool that helps users with software engineering tasks"));
});
