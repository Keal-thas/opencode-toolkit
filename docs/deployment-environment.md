# Deployment environment

Background facts about the upstream project, the target machine, and the model this repo's `deploy/`/`SETUP.md` setup targets. Linked from [CLAUDE.md](../CLAUDE.md)'s "Deep reference".

## opencode upstream

[anomalyco/opencode](https://github.com/anomalyco/opencode) (`dev` branch), npm packages `@opencode/cli` and, for plugin types, `@opencode/plugin`. The documentation source is `services/site/src/docs/content/`, mirrored in `docs/opencode-docs-reference/`.

- Agents: `packages/core/src/agent.ts`, built-in ones in `packages/core/src/plugin/agent.ts`.
- Built-in tools: `packages/core/src/tool/plugin/`.
- Permission logic: `packages/core/src/permission.ts`.
- Base prompts chosen by model: `packages/core/src/plugin/system-prompt/`, default `packages/core/src/session/runner/prompt/system.txt`.
- Config shape and v1 conversion: `packages/core/src/config/normalize.ts`, `packages/core/src/v1/config/migrate.ts`.

## Two machines, don't conflate them

1. **The restricted/offline machine** — single-user, Windows, git-bash, no public internet. Runtimes and tools a feature needs (a JDK, Python, a newer Node) can be installed there, so a missing prerequisite is a setup step, not a reason to rule a feature out. Where SETUP.md actually gets executed (also used via `web`/`serve` modes, not just CLI — all interfaces read the same `opencode.json`). opencode v2 is installed from the registry below and kept on the newest release. GitHub Release downloads work for this setup, which is how the repo gets there. This machine has a working internal npm registry reachable over the intranet, for downloading only — it cannot be used to publish/release this repo's own code. "No internet" only ever meant no public/external access. The registry is a full mirror of public npm, not a curated subset, so the third-party dependencies of `cli/` and `mcp-servers/` install through it (SETUP.md steps 3-5), and so do this repo's own packages, which are published to the public registry.
2. **A separate vLLM model-serving machine**, reachable over the restricted machine's internal network. Franco has no admin access, only consumes it as an API client; no multi-user file-contention concern on the opencode side.

The target machine's model server exposes an **OpenAI-compatible API** — relevant for the `providers` block in `opencode.json`; opencode supports OpenAI-compatible providers natively.

## The work done there

- Java backend development: Spring projects built with Maven on JDK 8, in IntelliJ IDEA. A JDK 21 beside it runs the language servers.
- Windows 10, Node 20 or newer.
- Databases: Oracle mostly, MySQL and Redis besides. Loki is reachable only through Grafana.
- Expect antivirus software that may block executables bundled in packages.

## The model: Qwen3.6-35B-A3B

Real, released 2026-04-16, Apache 2.0, sparse MoE — postdates the knowledge cutoff, don't rely on training-data recall.

- Native context 262,144 tokens, extensible to 1,010,000 via RoPE scaling — but **the actual deployed context is only 128K** (not yet traced to a specific vLLM flag like `--max-model-len`). Treat 128K as the real ceiling for anything context-budget-sensitive until the gap is explained.
- Has a "thinking preservation" feature (retains reasoning traces across multi-turn) — worth checking whether `opencode.json`'s model config needs anything set to use it.
- Hardware specs of the model server unknown. The config directory on the restricted machine is opencode's default (no override).
- **Known quirk, not an opencode/repo issue**: a "tool call not supported" error was hit on one smaller Qwen model ("qwen2.7b", exact model unconfirmed). Not fixable from this repo's prompt override; if it recurs, check vLLM's `--tool-call-parser` flag.

## models.dev catalog fetch

Doesn't block startup on an offline machine: each opencode release carries a snapshot of the catalog. The only cost is a failing background fetch, silenced with `OPENCODE_DISABLE_MODELS_FETCH=1` (SETUP.md step 2). This setup's Qwen provider is defined by hand in `opencode.json`, not looked up from the catalog.
