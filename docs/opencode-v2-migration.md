# Migrating this repo to opencode v2

Everything in this repo that talks to opencode is still written for v1, while the target machine already runs v2. This is the list of what has to move. Remove a line once it is done, and delete this file when the list is empty.

The findings come from reading upstream's v2 docs and source (`anomalyco/opencode`, `@opencode/cli` 2.4.3). None of them has been tried against a running v2, so check each one in the sandbox as it is migrated.

Ground rules: v2 only, no v1 compatibility, no pinned opencode versions.

## 1. Sandbox and tests

Do this first: `docker/Dockerfile` installs `opencode-ai@latest`, which is the v1 line, so a green test run says nothing about v2.

- [ ] `docker/Dockerfile`: install `@opencode/cli@latest`.
- [ ] `docker/entrypoint.sh`: generate a v2 config.
- [ ] `tests/integration/docker-prompt-override.test.sh`: it parses the v1 shape of `opencode debug config`.
- [ ] `tests/integration/guard-plugins.test.mjs`, `verifier-agent.test.mjs`: v1 config and tool names; pass `--standalone` to `opencode run` so it does not use a background service.
- [ ] `tests/capability-probes/`: built on `@opencode-ai/sdk` and asks about v1 internals. Delete, and write new probes only when a question comes up.
- [ ] `tests/unit/config-consistency.test.mjs`: follow the new config shape.

## 2. Deployment payload and setup

- [ ] `deploy/opencode.jsonc.example`: native v2 shape (`agents.*.system`, the ordered `permissions` array with `shell` and `subagent`, `mcp.servers` with `disabled`, `plugins`).
- [ ] Same file: remove the `plugin` entry, no v1 plugin runs on v2.
- [ ] Same file: set `codemode: false` on every MCP server. v2 otherwise has the model reach MCP tools by writing JavaScript for the `execute` tool; direct tools are expected to suit a small model better (untested).
- [ ] Same file: decide whether to ask before access outside the project (`external_directory` is allowed by default in v2).
- [ ] Same file: declare the vLLM model by hand with `capabilities.tools` and `limit`; discovered vLLM models start with tools disabled.
- [ ] Same file: `"update": "disable"` for the offline machine, with the manual upgrade through the internal npm registry in SETUP.md.
- [ ] `deploy/system-prompt.txt`: `bash` is now `shell`, the Task tool is `subagent`, the "Windows paths" section can go, and non-GPT models get `edit`/`write` but no patch tool.
- [ ] `verifier` agent: retest the exact-command allowlist (v2 matches what its shell scanner extracts) and the headless behaviour (subagents run in the background).
- [ ] `SETUP.md`, `SETUP.zh.md`: install, config snippets, plugin steps and cache checks.
- [ ] `deploy/fetch-models-snapshot.sh`: confirm `opencode models --refresh` and the cache path.

## 3. Docs

- [ ] `docs/fetch-opencode-docs.sh`: point at `services/site/src/docs/content`, recurse into subdirectories, refetch the mirror.
- [ ] `docs/deployment-environment.md`: package name and upstream source paths.
- [ ] `docs/context-management.md`: re-measure, v2 compaction settings differ.
- [ ] `docs/lessons-learned.md`: mark which plugin and built-in tool behaviour was observed on v1.
- [ ] `TODO.md`: drop or rewrite items that depend on v1 behaviour.

## 4. Plugins (low priority, none is in use)

- [ ] `gitbash-edit-path-fix`: delete, with its unit test, probe and `probe-gitbash-path-bug.yml`. v2 converts `/c/...`, `/cygdrive/...` and `/mnt/...` paths itself.
- [ ] `path-guard`: delete. v2 reports a missing search path and suggests paths for a missing file; it does not repair them silently.
- [ ] `loop-guard`: port to `ctx.tool.hook`, reset on `ctx.session.hook("prompt")`.
- [ ] `llm-review-gate`: rewrite on `ctx.permission.hook("evaluate")` with `ctx.generate.text`; the `review-gate` agent and `review_verdict` tool go away. An explicit `deny` never reaches the hook.
- [ ] `hook-logger`: rewrite on the v2 hooks; `ctx.session.hook("http.request")` can capture the real request body, which also settles that TODO item.

A v2 plugin default-exports `id` and `setup(ctx)`. Keep `@opencode/plugin` a type-only dev dependency at `latest`. List a plugin as `<package>@latest` in `plugins`: a bare name stays on the version first installed.

## Unaffected

`cli/` and `mcp-servers/` do not depend on the opencode version. Check once that `java-lsp` and `spring-lsp` connect to v2, which has no built-in LSP support.
