# Automated tests

Covers this workspace's parts with tests that don't require the real vLLM + Qwen model server (none of it is reachable from here anyway - see [docs/deployment-environment.md](../docs/deployment-environment.md)). What's covered, per top-level feature:

- **System-prompt override** (`deploy/opencode.jsonc.example` + `deploy/system-prompt.txt`) - `unit/config-consistency.test.mjs` checks the example config's shape and wiring; `integration/docker-prompt-override.test.sh` spins up a real container and asserts `opencode debug agents` resolves the override; `integration/verifier-agent.test.mjs` checks that a configured `system` is what reaches the model.
- **`hook-logger` plugin** - `unit/hook-logger.test.mjs`: one append-only JSONL file per hook, the request body captured with credential headers redacted, circular payloads serialized.
- **The plugins in a real opencode** - `integration/plugins.test.mjs` loads all of them into a real `opencode run` (the `opencode` on `PATH`, or `OPENCODE_BIN`) with a fake local model that replays scripted tool calls and records what it was shown.
- **`verifier` agent** - `integration/verifier-agent.test.mjs` runs a real `opencode run` with the agent read from `deploy/opencode.jsonc.example` and a fake local model: the verifier is offered no edit/write/web tools, the read-only git commands its prompt names run without asking, and a redirect or `--output=` asks for permission and writes nothing. The same file checks that `rm`, `mv`, `git rm` and `git clean` are refused, even when a project config allows them, while a quoted heredoc still runs.
- **Plugin npm-install mechanism** (`plugins/*` - each its own published npm package, see SETUP.md steps 4/5) - not covered by an automated test, which loads the plugins from the repo instead; see `docker/notes.md`'s "Plugin loading" section.
- **Shell scripts generally** (`docker/entrypoint.sh`, `docs/fetch-opencode-docs.sh`) - `unit/shell-syntax.test.mjs` runs `bash -n` over all of them.
- **`cli/oracle/`** - `oracle.test.ts` (lives here, not under `tests/unit`, for its own `node_modules` - see its header comment) runs the built `opencode-oracle-query` command with its own fake `$HOME` holding a config file: CSV output and quoting, a trailing semicolon, the SQL on stdin only (`$`, quotes and a backslash arriving untouched, a `V$` view through a quoted heredoc, an argument refused), a 50000-row result coming back whole, `| head` closing the pipe early, duplicate column names, dates/CLOB/BLOB/RAW as text, `ORACLE_DEFAULT_SCHEMA`, `INSERT`/`UPDATE`/`DELETE` refused with nothing changed, an Oracle error passed through untouched, usage errors, bad credentials, and a missing or broken config file. Needs a real Oracle instance (see `docker/notes.md`'s "Database test instances" section).
- **`cli/loki/`** - `loki.test.ts` runs the built `opencode-loki-query` command with its own fake `$HOME` holding a config file, against log lines pushed to a real Loki's push API: a query's streams and lines, `--since`, `--start`/`--end` and `--limit`, a query with `$`, backticks and a backslash arriving untouched, `--labels` and `--values`, a malformed query's error passed through, usage errors, an unreachable Loki, and a missing or broken config file; the Grafana path (datasource proxy, Basic auth, org header, a redirect, an error body) runs against a throwaway HTTP server standing in for Grafana. Needs a real Loki instance (see `docker/notes.md`'s "Database test instances" section).
- **`cli/mysql/`** - `mysql.test.ts` runs the built `opencode-mysql-query` command with its own fake `$HOME` holding a config file: CSV output and quoting, a 50000-row result coming back whole, `| head` closing the pipe early, duplicate column names, dates/big integers/binary/JSON as text, `$`, backticks and a backslash arriving untouched, `INSERT`/`UPDATE`/`DELETE` refused with nothing changed, a MySQL error passed through untouched, usage errors, bad credentials, and a missing or broken config file. Needs a real MySQL instance (see `docker/notes.md`'s "Database test instances" section).
- **opencode memory MCP** (the official `@modelcontextprotocol/server-memory` package - not our own code, see `mcp-servers/memory/README.md`) - `tests/integration/mcp-memory/memory.test.mjs` spawns the real package over stdio: tool listing, a create/search round-trip that checks the file is actually written to disk, and a delete showing up in a fresh read. `unit/config-consistency.test.mjs` separately checks the `opencode.jsonc.example` wiring.
- **`cli/redis/`** - `redis.test.ts` runs the built `opencode-redis-query` command with its own fake `$HOME` holding a config file, as the sandbox's ACL-restricted `readonlyuser`, with data seeded and writes checked over a second connection as the default user: strings, integers, lists, hashes, sorted sets and `SCAN` replies, a missing value, quoting as redis-cli reads it, `$`/backticks/backslashes arriving untouched, `| head` closing the pipe early, writes refused with Redis's own `NOPERM` and nothing written, an unknown command, a wrong password, an unreachable Redis failing at once, usage errors, and a missing or broken config file. Needs a real Redis instance (see `docker/notes.md`'s "Database test instances" section).
- **`mcp-servers/java-lsp/`/`mcp-servers/spring-lsp/` - NOT part of `./tests/run-all.sh`.** Each drives a real language server and needs a JDK 21+ (and Python 3 for jdtls's launcher), which the sandbox image doesn't have, so they run in the `lsp-tests` GitHub Actions workflow on Linux and Windows instead (the TypeScript build is still verified in the sandbox, since `tsc` needs no JDK). Run by hand: `cd mcp-servers/<package> && npm ci && npm run build && npm test`. Each package's README Status section says what is verified.

Not covered: `docs/fetch-opencode-docs.sh`'s actual GitHub fetch (would hit the network on every run for no benefit), and anything requiring the real vLLM + Qwen server.

## In GitHub Actions

`test.yml` runs the unit tests and builds every package with a build step, on each pull request, on `master`, and as the first job of a release: nothing is published unless it passes. `lsp-tests.yml` covers the language servers. Everything below runs only in the sandbox.

## Running the tests

**Development and testing for this repo always happen inside the `docker/` sandbox, never against the host's own node/opencode install** - see CLAUDE.md. The one entry point:

```bash
./tests/run-all.sh
```

This builds the dev image if needed, then runs everything in two stages:

1. `docker/dev.sh run --rm opencode-dev bash tests/run-in-container.sh` - unit tests plus the in-container integration tests, executed *inside* the dev container. Always via `docker/dev.sh`, not `docker compose` directly, so concurrent worktrees don't collide (see `docker/notes.md`'s "Per-worktree isolation" section).
2. `tests/integration/docker-prompt-override.test.sh` and `tests/integration/docker-entrypoint-config.test.sh` - the exceptions to "everything runs in the container," since they're what invoke `docker run` in the first place. Each starts its own disposable container(s) with a throwaway `HOME`/env (a real dev session's config is never at risk); everything they assert on still runs inside those containers. The second one drives `entrypoint.sh` directly with deliberately-chosen env vars (bypassing `docker-compose.yml`, which always sets every var from real fixture credentials) to check the oracle/loki/mysql `config.json` files it generates and the `DEEPSEEK_API_KEY`-from-file fallback - previously only syntax-checked, never checked for correct content.

To run just the container-side suite (e.g. while iterating, without the slower Docker-launching test):

```bash
docker/dev.sh run --rm opencode-dev bash tests/run-in-container.sh
```
