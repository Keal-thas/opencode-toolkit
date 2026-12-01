# opencode tooling workspace

A workspace for building on top of `opencode` (the CLI coding agent): a system-prompt override, custom opencode plugins, MCP servers for LAN-internal ops tooling and Java/Spring code intelligence.

The target machine is Windows + git-bash with no general internet access, only an internal npm mirror for packages. The repo reaches it as the zip attached to the latest [GitHub Release](https://github.com/Keal-thas/opencode-toolkit/releases/latest); deployment works from the extracted copy.

- [SETUP.md](SETUP.md) ([中文](SETUP.zh.md)) — the deployment steps, written to be handed to an agent and executed one by one.
- This README — what each part is and why it looks the way it does.
- [CLAUDE.md](CLAUDE.md) — how to work on the repo. [TODO.md](TODO.md) — what is next.

## Repo layout

| Dir | What |
|---|---|
| `deploy/` | The deployment payload: prompt override, full `opencode.jsonc.example` (incl. MCP wiring) |
| `plugins/` | opencode plugins, one npm package each — the list is in [plugins/README.md](plugins/README.md) |
| `mcp-servers/` | MCP servers — the list is in [mcp-servers/README.md](mcp-servers/README.md) |
| `cli/` | Commands the agent runs with its `shell` tool to reach Oracle, Loki, MySQL and Redis — the list is in [cli/README.md](cli/README.md) |
| `docker/` | Local sandbox for exercising the prompt, plugins and servers against a real opencode install without touching your own config — [docker/notes.md](docker/notes.md) |
| `tests/` | `./tests/run-all.sh` is the entry point — [tests/README.md](tests/README.md) |
| `docs/` | Reference notes, design notes, lessons learned, and a local mirror of opencode's own docs; [docs/generated-files.md](docs/generated-files.md) lists every generated or vendored file |
| `scripts/` | Release and maintenance scripts |

## System-prompt override

opencode replaces the system prompt it sends to a model through its own config; no plugin is needed for the override itself.

### What's in `deploy/`

- `system-prompt.txt` — the replacement prompt. Also carries a `# Memory` policy section for the memory MCP server.
- `verifier-prompt.txt` — the prompt of the read-only `verifier` agent, an independent reviewer of the current changes; the main agent can call it as a subagent. Its permissions deny edits and web access, and let only a fixed list of exact read-only git commands run without asking; any other command asks first.
- `opencode.jsonc.example` — wires `system-prompt.txt` in, refuses the plain shell commands that delete or move files, wires the MCP servers listed in [mcp-servers/README.md](mcp-servers/README.md), lists the plugins of [plugins/README.md](plugins/README.md) commented out, and defines the read-only `verifier` agent. Each MCP server still needs its own process started or its credentials supplied per SETUP.md before it works; disable in `opencode.json` whichever ones are not wanted.

### How the override works

An agent's `system` setting replaces opencode's built-in prompt for that agent. opencode still adds its own sections after it: the model's name, available skills, project instructions, the date and an `<env>` block describing the working directory.

`build`, `plan` and `general` get this prompt (see `deploy/opencode.jsonc.example`). The other built-in agents keep their own narrow prompts, unrelated to coding style, and overriding those would hurt them.

### Why system-prompt.txt looks the way it does

It is written for a professional user: short, with no hand-holding or few-shot examples. Because it replaces opencode's prompt entirely, including any per-model one, it has to carry what that prompt would have:

- The harness rules: `<system-update>` and `<background-result>` messages are not the user speaking. Without them a model can take a background result for an instruction.
- Treating unfamiliar files and changes as the user's work.

Guardrails kept on purpose: never invent or guess a URL; say what a command reaching beyond the task does before running it; don't act beyond what was asked; report failures and unchecked work as such; and never work around a refused command. Delegating broad exploration to a subagent is spelled out because a plain "prefer grep/glob" gives the model no reason to ever spawn one.

When upgrading opencode, compare `packages/core/src/session/runner/prompt/system.txt` upstream for new harness rules.
