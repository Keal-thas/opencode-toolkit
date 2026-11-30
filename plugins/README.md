# plugins

opencode plugins, one npm package each (`@kealthas-dev/opencode-<name>`). To use one, add `<package>@latest` to `opencode.json`'s `plugins` list; opencode installs it from npm itself and keeps it up to date (`docker/notes.md`, "Plugin loading"). Each directory's README has the details.

A plugin default-exports `{ id, setup(ctx) }` and imports `@opencode/plugin` for types only, so it has no runtime dependency.

This table is the one list of plugins; other docs link here instead of repeating it.

| Plugin | What it does | In `deploy/opencode.jsonc.example` | Published |
|---|---|---|---|
| [`hook-logger`](hook-logger/README.md) | logs hooks, server events and model requests as JSONL | commented out (opt-in) | yes |
| [`llm-review-gate`](llm-review-gate/README.md) | LLM safety review before each `shell` call | commented out (opt-in) | yes |
| [`loop-guard`](loop-guard/README.md) | warns on, then refuses, a model repeating the same tool call | commented out (opt-in) | yes |

"Published" means included in `release.yml`'s package loop ([docs/npm-publishing.md](../docs/npm-publishing.md)).
