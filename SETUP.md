# Setup instructions (for an agent to execute)

Configure the local opencode installation on this machine to use a custom system prompt instead of the built-in default. Environment: git-bash on Windows, no public internet — an internal npm registry works for downloads (e.g. steps 6-10), but not for publishing anything. Step 12 needs PyPI instead (a different registry) — confirmed reachable too, see `docs/deployment-environment.md`. The repo arrives either as an extracted zip, or via `npm pack @kealthas-dev/opencode-toolkit` extracted to a `package/` directory (verify the package is actually published/mirrored first if using this route) — either way you end up with one plain extracted directory; step 0 just needs to find it. Don't `git clone` or fetch anything else over the network. Run each step's commands yourself, in order, and don't skip the verification step.

## 0. Find the opencode config directory and the extracted source

Run:

```bash
opencode debug paths
```

This deployment is for opencode v2 (`opencode --version` prints `opencode v2.x`; step 14 upgrades it). Use the `config` line from the output for all paths below (normally `~/.config/opencode` — substitute it everywhere `$CONFIG_DIR` appears if this machine differs). Set it as a variable for the rest of this session:

```bash
CONFIG_DIR="$(opencode debug paths | awk '/^config/ {print $2}')"
echo "$CONFIG_DIR"
```

Now find where the extracted source landed, somewhere on this machine (Desktop, Downloads, wherever it was extracted to). Its name depends on how it got here: `opencode-toolkit-master` if it's the GitHub zip export (branch name appended, unless renamed), or `package` if it's an extracted `npm pack` tarball. Locate it, e.g.:

```bash
find ~/Desktop ~/Downloads -maxdepth 2 \( -iname "opencode-toolkit*" -o -iname "package" \) -type d 2>/dev/null
```

Set it as a variable — substitute the real path you found:

```bash
SRC_DIR="/path/to/opencode-toolkit-master"
ls "$SRC_DIR"   # sanity check: should show README.md, deploy/, etc.
```

## 1. Copy the files in

```bash
cp "$SRC_DIR/deploy/system-prompt.txt" "$CONFIG_DIR/system-prompt.txt"
cp "$SRC_DIR/deploy/verifier-prompt.txt" "$CONFIG_DIR/verifier-prompt.txt"
```

## 2. Wire it into opencode.json

Check whether `$CONFIG_DIR/opencode.jsonc` or `$CONFIG_DIR/opencode.json` already exists (opencode reads either; the example is JSONC, with comments).

- **If neither exists yet**: copy the example, then uncomment its `model` and `providers` blocks and fill in the model server's real address and model ID — ask the human running this, never guess. Keep `"tools": true`: a vLLM model that opencode discovers by itself has tools turned off.

  ```bash
  cp "$SRC_DIR/deploy/opencode.jsonc.example" "$CONFIG_DIR/opencode.jsonc"
  ```

- **If one already exists** (most likely — your provider is probably already configured there): read it, then merge the example's `update`, `permissions`, `agents` and `mcp.servers` keys into it. Do not remove existing provider config. Two things in an old file do need changing: convert v1 keys (`agent`, `permission`, `provider`, `plugin`, `mcp.<name>`) to the v2 shape ([migration guide](docs/opencode-docs-reference/migrate-v1.mdx)), and remove every `@kealthas-dev/*` plugin entry that is not listed in [plugins/README.md](plugins/README.md), along with a `review-gate` agent and a `review_verdict` permission if present. `permissions` is an ordered list where the last matching rule wins, so append to an existing list rather than replacing it.

What the example sets:

- `build`, `plan` and `general` use `system-prompt.txt` as their system prompt.
- `verifier` is an independent, read-only reviewer. The main agent can call it as a subagent after a non-trivial change. It gets no edit or web tools and reads the git evidence itself: only the exact git commands listed (status, diff, log) run without asking, so anything else (a test command, say) asks for permission first. Keep that list to exact commands: a wildcard such as `git diff*` also matches `git diff --output=file`. In a headless `opencode run` a command that asks is rejected.
- Access outside the project asks first (`external_directory`).
- Code Mode (the `execute` tool) is off, as are the built-in tools that only matter through it, which keeps every request much smaller.
- `update` is `disable`: this machine cannot reach the update check, so upgrade by hand (step 14).

Keep the file valid, then check that opencode picked it up: `opencode debug agents` must show the text of `system-prompt.txt` as the `system` of `build`.

## 3. Stop the models catalog fetch (optional)

opencode refreshes its models.dev catalog in the background, which cannot succeed on this machine. It is harmless (the build carries its own copy, and this setup defines its model by hand). To silence it:

```bash
opencode service set env OPENCODE_DISABLE_MODELS_FETCH 1
```

## 4. How plugins get installed

An entry in the `plugins` list is a published npm package. opencode installs it from whatever registry this machine's npm is configured for (the internal mirror) and caches it. Write each one as `<package>@latest`: opencode then checks for a newer version at startup and every 24 hours, while a bare name stays on the version it first installed.

Check what actually loaded:

```bash
opencode plugin list
```

Each working plugin appears with its ID and version. Right after the background service starts the list can still be empty, so run it again after a few seconds. If a plugin stays missing, look for its name in the log under the `log` directory of `opencode debug paths`.

## 5. Plugins (all opt-in)

The prompt override needs no plugin. Each plugin in `plugins/` is its own npm package, and `deploy/opencode.jsonc.example` lists them all commented out:

- `@kealthas-dev/opencode-hook-logger` — logs plugin hooks and server events as JSONL under `~/opencode-hook-output/`, including each request sent to the model. The logs contain your prompts and file contents.
- `@kealthas-dev/opencode-llm-review-gate` — asks a model to review every `shell` command before it runs, and blocks it unless the answer is ALLOW. A review that errors or times out blocks too. It adds a model call per command.
- `@kealthas-dev/opencode-loop-guard` — warns, then refuses, a model that keeps calling the same tool with the same arguments. Its thresholds are untested against this machine's model.

To enable one, add it to the `plugins` list:

```json
"plugins": ["@kealthas-dev/opencode-loop-guard@latest"]
```

## Steps 6, 7, 10, 12: the query commands

Steps 6, 7, 10 and 12 (`oracle`, `loki`, `mysql`, `redis`) each install one command, published as a real npm package under `@kealthas-dev/opencode-<name>-query`. They are commands, not MCP servers: the agent runs them with its `shell` tool, which lets it pipe, cut and redirect the output instead of taking every row into its context. So there is nothing to start and leave running, no port, and no `mcp` entry in `opencode.json`; `deploy/system-prompt.txt`'s `# Databases` section is what tells the model they exist. Each takes no arguments: the query goes on stdin, in a heredoc with a quoted delimiter.

1. Install globally via the internal npm registry (see this doc's intro for why that registry, not public npm, resolves this) — same mechanism that already makes the `opencode` command itself work on this machine. This puts the command on `PATH` (its name is in the table). If `npm install` unexpectedly fails, report it rather than working around by guessing at a substitute package or how to fix the environment.
2. Each reads its connection settings from a file, not raw environment variables (see the relevant README's Configuration section). The file's *location* is fixed, not an arbitrary path: with no `<X>_CONFIG_ENV` env var set (see the table for the exact name) it is read from `~/.config/kealthas-dev/opencode-<name>-query/config.json`; setting `<X>_CONFIG_ENV=prod` reads `config-prod.json` instead, for multi-environment setups. It is read on every run, so editing it needs nothing restarted.
3. Create the config file yourself — **real values only, never guessed by an executing agent; ask the human running this.**
4. Check the command with the one-liner in its step.
5. Use an account that can only read. Every one of these runs the query as given, with at most a read-only transaction on top, so the account's own grants are the real boundary (Oracle and MySQL do not stop `CREATE`/`DROP` with the transaction alone; Redis has no guard but its ACL).

Per-command specifics:

| | oracle (step 6) | loki (step 7) | mysql (step 10) | redis (step 12) |
|---|---|---|---|---|
| Package | `@kealthas-dev/opencode-oracle-query` | `@kealthas-dev/opencode-loki-query` | `@kealthas-dev/opencode-mysql-query` | `@kealthas-dev/opencode-redis-query` |
| Command | `opencode-oracle-query` | `opencode-loki-query` | `opencode-mysql-query` | `opencode-redis-query` |
| Prerequisites | none | none | none | none |
| Config env var | `ORACLE_CONFIG_ENV` | `LOKI_CONFIG_ENV` | `MYSQL_CONFIG_ENV` | `REDIS_CONFIG_ENV` |
| Config file keys | `ORACLE_CONNECT_STRING`, `ORACLE_USER`, `ORACLE_PASSWORD` (required); `ORACLE_DEFAULT_SCHEMA` (optional — sets the session's current schema, so the SQL can leave the schema prefix off) | `LOKI_BASE_URL` (required); `LOKI_USERNAME`/`LOKI_PASSWORD`/`LOKI_ORG_ID` (optional, only if that instance requires them); `LOKI_VIA_GRAFANA`/`LOKI_GRAFANA_DATASOURCE_ID` (optional — set when Loki is only reachable through Grafana's own datasource proxy; see step 7) | `MYSQL_CONNECT_STRING` (required, a `mysql://` URI) | `REDIS_HOST` (required); `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_TLS` (optional) |
| Notes | read-only transaction on every query, but DDL still goes through — see `cli/oracle/README.md` | takes Loki's own query parameters (`--since`, `--start`, `--end`, `--limit`) — see `cli/loki/README.md` | read-only transaction on every query, but DDL still goes through — see `cli/mysql/README.md` | no guard of its own, the ACL account is the whole boundary — see `cli/redis/README.md` |

## 6. Add the Oracle command

Oracle is reached with a command, `opencode-oracle-query`, which reads the SQL from stdin, not an MCP tool: the agent runs it with its `shell` tool, so it can pipe, cut and redirect the output instead of taking every row into its context. The command connects straight to Oracle, so there is nothing to start and leave running.

```bash
npm install -g @kealthas-dev/opencode-oracle-query
```

This puts `opencode-oracle-query` on `PATH`. Create the config file with real values (see the shared pattern above):

```bash
mkdir -p ~/.config/kealthas-dev/opencode-oracle-query
cat > ~/.config/kealthas-dev/opencode-oracle-query/config.json <<'EOF'
{
  "ORACLE_CONNECT_STRING": "...",
  "ORACLE_USER": "...",
  "ORACLE_PASSWORD": "..."
}
EOF
```

Check it:

```bash
opencode-oracle-query <<'SQL'
SELECT 1 AS one FROM dual
SQL
```

It should print `ONE` and `1`. Nothing goes into `opencode.json` for Oracle: there is no `mcp` entry, and `deploy/system-prompt.txt`'s `# Databases` section already tells the model about the command.

Use an account that can only read: every query runs in a read-only transaction, which stops `INSERT`, `UPDATE` and `DELETE`, but not `CREATE`/`DROP`. `cli/oracle/README.md` has the recommended grants.

## 7. Add the Loki command

Loki is reached with a command, `opencode-loki-query`, which reads the LogQL from stdin and asks Loki directly.

```bash
npm install -g @kealthas-dev/opencode-loki-query
```

This puts `opencode-loki-query` on `PATH`. Create the config file with real values (see the shared pattern above):

```bash
mkdir -p ~/.config/kealthas-dev/opencode-loki-query
cat > ~/.config/kealthas-dev/opencode-loki-query/config.json <<'EOF'
{
  "LOKI_BASE_URL": "..."
}
EOF
```

**If Loki has no directly reachable port of its own and the only way in is Grafana's own datasource proxy** — check this first if the check below prints a redirect-to-login error instead of data — point `LOKI_BASE_URL` at Grafana's own URL instead of Loki's, and add `LOKI_VIA_GRAFANA`/`LOKI_GRAFANA_DATASOURCE_ID`/`LOKI_USERNAME`/`LOKI_PASSWORD` (a real Grafana user's Basic Auth, not a Loki credential):

```bash
cat > ~/.config/kealthas-dev/opencode-loki-query/config.json <<'EOF'
{
  "LOKI_BASE_URL": "http://<grafana-host>:3000",
  "LOKI_VIA_GRAFANA": true,
  "LOKI_GRAFANA_DATASOURCE_ID": "1",
  "LOKI_USERNAME": "...",
  "LOKI_PASSWORD": "..."
}
EOF
```

See `cli/loki/README.md`'s Configuration section for the full field list and how to find the datasource ID.

Check it:

```bash
opencode-loki-query --labels --since 24h
```

It should print the label names Loki knows, one per line. A query goes on stdin, with Loki's own time options:

```bash
opencode-loki-query --since 1h <<'LOGQL'
{app="api"} |= "error"
LOGQL
```

Nothing goes into `opencode.json` for Loki: there is no `mcp` entry, and `deploy/system-prompt.txt`'s `# Databases` section already tells the model about the command.

## Steps 8-9: the shared MCP server pattern

Steps 8 and 9 (`java-lsp`, `spring-lsp`) are the two servers that stay MCP: they hold a stateful language-server session, so each is a persistent HTTP server, published as a real npm package under `@kealthas-dev/opencode-mcp-<name>`:

1. Install globally via the internal npm registry (see this doc's intro for why that registry, not public npm, resolves this) — same mechanism that already makes the `opencode` command itself work on this machine. This puts an `opencode-mcp-<name>` binary on `PATH`. If `npm install` (or a prerequisite check below) unexpectedly fails, report it rather than working around by guessing at a substitute package or how to fix the environment.
2. Each is wired as `type: "remote"` in `opencode.json`: opencode connects to it as an already-running HTTP endpoint rather than spawning and owning it. The server process has to be started independently, before opencode ever tries to use it — a persistent terminal/session running the binary, a process supervisor, or a container, whichever fits this machine — and left running. opencode itself never starts, stops, or restarts either of them.
3. Each reads its config from files, not raw environment variables (see the relevant README's Configuration section) — a config file plus a `server.json` for just the port (only needed if the default port below isn't free; an `<X>_MCP_PORT` env var overrides it too, for running more than one instance). The config file's *location* is fixed too, not an arbitrary path: with no `<X>_CONFIG_ENV` env var set (see the table below for the exact name) it's read from `~/.config/kealthas-dev/opencode-mcp-<name>/config.json`; setting `<X>_CONFIG_ENV=prod` reads `config-prod.json` instead, for multi-environment setups.
4. Create the config file yourself — **real values only, never guessed by an executing agent; ask the human running this.**
5. Start the server and leave it running. Both read their config once at startup (their LSP session is stateful and tied to one workspace) and need a restart after an edit.
6. `deploy/opencode.jsonc.example` already carries the two server blocks below, enabled, with placeholder ports — only add one by hand if step 2 merged into an existing `opencode.json` instead of copying the example fresh (merge into `mcp.servers`, don't replace it).

Per-server specifics:

| | java-lsp (step 8) | spring-lsp (step 9) |
|---|---|---|
| Package | `@kealthas-dev/opencode-mcp-java-lsp` | `@kealthas-dev/opencode-mcp-spring-lsp` |
| Prerequisites | `python3` + JDK 21+ `java` on `PATH`, separate from whatever JDK the analyzed project targets — neither confirmed present on the actual target machine yet | JDK 21+ `java` on `PATH` (no `python3` needed), and Maven (`mvn`) on `PATH` for a Maven project (see step 9) |
| Config env var | `JAVA_LSP_CONFIG_ENV` | `SPRING_LSP_CONFIG_ENV` |
| Config file keys | `JAVA_LSP_WORKSPACE_ROOT` (project to analyze), `JDTLS_DATA_DIR` (jdtls's own index storage — a scratch dir, not the project root) — both required | `SPRING_LSP_WORKSPACE_ROOT` (project to analyze, required) |
| Default port / override key | `8092` / `JAVA_LSP_MCP_PORT` | `8093` / `SPRING_LSP_MCP_PORT` |
| Notes | vendored `jdtls` (Eclipse JDT Language Server) ships inside the npm package — nothing extra to download | vendored `spring-boot-language-server` ships inside the npm package; classpath-aware richness needs pairing with a `java-lsp` jdtls instance via a "classpath listener" not implemented yet — see `mcp-servers/TODO.md` |

## 8. Add the java-lsp MCP server

Check the prerequisites first:

```bash
python3 --version   # on Windows, `python --version` or `py -3 --version` also count
java -version
```

Or run [scripts/windows-preflight.sh](scripts/windows-preflight.sh) in Git Bash (pass the path to a JDK 21 `java.exe` when the `java` on `PATH` is older) — it checks all of the above and says what is missing.

**If `java -version` is missing or below 21**, the internal npm registry (this doc's intro) doesn't help — a JDK isn't an npm package. Get a JDK 21+ Windows build (Temurin/Corretto/Microsoft Build of OpenJDK all work — jdtls doesn't care which vendor) onto this machine the same way anything else without an internal-registry path gets here: download the zip on a machine with public internet, transfer it over (USB/internal file share/however this machine's other software already arrives), unzip anywhere. No system install/PATH change needed — point `KEALTHAS_JAVA_LSP_JDTLS_LAUNCHER_JAVA_EXECUTABLE` in the config file below at `<unzip-dir>/bin/java.exe` instead.

```bash
npm install -g @kealthas-dev/opencode-mcp-java-lsp
```

Create the config file with real values (see the shared pattern above), then start the server:

```bash
mkdir -p ~/.config/kealthas-dev/opencode-mcp-java-lsp
cat > ~/.config/kealthas-dev/opencode-mcp-java-lsp/config.json <<'EOF'
{
  "JAVA_LSP_WORKSPACE_ROOT": "...",
  "JDTLS_DATA_DIR": "..."
}
EOF
```

When the `java` on `PATH` is older than 21 (say JDK 8) and a JDK 21 is unzipped elsewhere, put it in the config file instead of changing `PATH`. Write Windows paths with forward slashes:

```json
{
  "JAVA_LSP_WORKSPACE_ROOT": "C:/work/my-project",
  "JDTLS_DATA_DIR": "C:/work/jdtls-data",
  "KEALTHAS_JAVA_LSP_JDTLS_LAUNCHER_JAVA_EXECUTABLE": "C:/tools/jdk-21/bin/java.exe"
}
```

That key only chooses the JDK that runs jdtls. To have jdtls analyze the project against the JDK it really builds with (e.g. JDK 8), also add `KEALTHAS_JAVA_LSP_ANALYZED_PROJECT_JDK_RUNTIMES` ([README](mcp-servers/java-lsp/README.md#jdk-version)). If the launcher key is missing or wrong, the first tool call fails with `LSP server unavailable: process exited (code=1 ...)`; run `java -version` against the path you configured to check it.

```bash
opencode-mcp-java-lsp
```

```json
"mcp": {
  "servers": {
    "java-lsp": {
      "type": "remote",
      "url": "http://localhost:8092/mcp",
      "codemode": false
    }
  }
}
```

If port `8092` is taken, write `~/.config/kealthas-dev/opencode-mcp-java-lsp/server.json` (`{"JAVA_LSP_MCP_PORT": <port>}`) and update the `url` above to match.

## 9. Add the spring-lsp MCP server

Check the prerequisites first (same as step 8's `java -version`; `python3` is not needed here). The project to analyze must be a Maven project (`pom.xml` at `SPRING_LSP_WORKSPACE_ROOT`): the server asks its client for the project's classpath and this package answers it by running `mvn dependency:build-classpath`, so `mvn` has to work on this machine (put its path in `KEALTHAS_SPRING_LSP_MAVEN_COMMAND` in the config file if it is not on `PATH`). Without a `pom.xml`, or if Maven fails, every `spring_*` tool answers empty.

```bash
java -version
mvn -v
```

```bash
npm install -g @kealthas-dev/opencode-mcp-spring-lsp
```

Create the config file with real values (see the shared pattern above), then start the server:

```bash
mkdir -p ~/.config/kealthas-dev/opencode-mcp-spring-lsp
cat > ~/.config/kealthas-dev/opencode-mcp-spring-lsp/config.json <<'EOF'
{
  "SPRING_LSP_WORKSPACE_ROOT": "..."
}
EOF
```

```bash
opencode-mcp-spring-lsp
```

```json
"mcp": {
  "servers": {
    "spring-lsp": {
      "type": "remote",
      "url": "http://localhost:8093/mcp",
      "codemode": false
    }
  }
}
```

If port `8093` is taken, write `~/.config/kealthas-dev/opencode-mcp-spring-lsp/server.json` (`{"SPRING_LSP_MCP_PORT": <port>}`) and update the `url` above to match.

## 10. Add the MySQL command

MySQL is reached with a command, `opencode-mysql-query`, which reads the SQL from stdin and connects straight to MySQL.

```bash
npm install -g @kealthas-dev/opencode-mysql-query
```

This puts `opencode-mysql-query` on `PATH`. Create the config file with real values (see the shared pattern above):

```bash
mkdir -p ~/.config/kealthas-dev/opencode-mysql-query
cat > ~/.config/kealthas-dev/opencode-mysql-query/config.json <<'EOF'
{
  "MYSQL_CONNECT_STRING": "mysql://username:password@hostname:3306/database_name"
}
EOF
```

**If the password has any of `@ : / ? #` or a space in it, percent-encode that character first** (e.g. a literal `@` becomes `%40`) — these are the URI's own delimiters, and an unencoded one gets parsed as part of the host instead of the password, failing in a confusing way rather than a clean auth error. See `cli/mysql/README.md`'s Configuration section.

Check it:

```bash
opencode-mysql-query <<'SQL'
SELECT 1 AS one
SQL
```

It should print `one` and `1`. Nothing goes into `opencode.json` for MySQL: there is no `mcp` entry, and `deploy/system-prompt.txt`'s `# Databases` section already tells the model about the command.

Before pointing this at a real database: every statement runs inside `START TRANSACTION READ ONLY`, which blocks `INSERT`/`UPDATE`/`DELETE` outright — but not `CREATE`/`DROP`/`ALTER` (DDL implicitly commits before running, escaping the transaction). If a hard guarantee against schema changes matters here, the connecting account also needs its `CREATE`/`DROP`/`ALTER`/`EXECUTE` grants removed — see `cli/mysql/README.md`'s "Recommended read-only account" section.

## 11. Add the Memory MCP server

Unlike steps 6-10 and 12, this isn't code this repo wrote — it's the official upstream `@modelcontextprotocol/server-memory` package (a local knowledge-graph memory: entities/relations/observations in a JSONL file, keyword search only, no embeddings). See `mcp-servers/memory/README.md` for why this one and not a vector/RAG approach. It's also wired as `type: "local"` (opencode spawns and owns the process itself), unlike steps 6-10's `type: "remote"` — no separate terminal or process supervisor to keep running.

Install it globally via the internal npm registry (same registry steps 6-10 and 12 already confirmed works for third-party packages):

```bash
npm install -g @modelcontextprotocol/server-memory
```

This puts an `mcp-server-memory` binary on `PATH` (same mechanism that already makes the `opencode` command itself work on this machine). Deliberately not wired as `npx -y @modelcontextprotocol/server-memory` in `opencode.json` — that would make every opencode startup depend on the internal registry being reachable at that moment; installing once and pointing straight at the resulting binary avoids a live-network dependency on every run.

Pick a stable, absolute path for the memory file — not the package's own default location (a global npm package's directory can move or get wiped on an upgrade). `$CONFIG_DIR` is already this deployment's stable home (same place `system-prompt.txt` landed in step 1):

```bash
MEMORY_FILE_PATH="$CONFIG_DIR/memory.jsonl"
echo "$MEMORY_FILE_PATH"
```

`deploy/opencode.jsonc.example` already carries this same block, but with no `environment` (the example can't know this machine's `$CONFIG_DIR` in advance) — add that `environment` block to the `memory` server in `opencode.json` (merge, don't replace, same rule as step 2). Substitute the real path you just echoed for `<MEMORY_FILE_PATH>` below:

```json
"mcp": {
  "servers": {
    "memory": {
      "type": "local",
      "command": ["mcp-server-memory"],
      "codemode": false,
      "environment": {
        "MEMORY_FILE_PATH": "<MEMORY_FILE_PATH>"
      }
    }
  }
}
```

`deploy/system-prompt.txt`'s `# Memory` section already tells the model when to use this tool (checked at session start, durable facts only) — no extra `AGENTS.md` instructions needed on top of what step 1 already copied in.

This knowledge graph will contain whatever the model decides is worth remembering about the user/project over time — unlike this repo's own git-tracked `memory/`, `$CONFIG_DIR/memory.jsonl` is local machine state, not backed up or version-controlled by anything in this repo. If that's not the durability/privacy tradeoff wanted here, that's a real open decision, not something to guess at — flag it back rather than silently changing where the file lives.

## 12. Add the Redis command

Redis is reached with a command, `opencode-redis-query`, which reads one Redis command from stdin and connects straight to Redis.

**Create the dedicated read-only Redis account first** — the command has no guard of its own, the account it connects as is the actual safety boundary (see `cli/redis/README.md`):

```
ACL SETUSER readonlyuser on >mypassword ~* +@read -@write
```

That account is refused `INFO`, `PING` and `CLIENT` too, which are not in `@read`; add `+info +ping` to the rule if you want the model to be able to run them.

```bash
npm install -g @kealthas-dev/opencode-redis-query
```

This puts `opencode-redis-query` on `PATH`. Create the config file with real values (see the shared pattern above):

```bash
mkdir -p ~/.config/kealthas-dev/opencode-redis-query
cat > ~/.config/kealthas-dev/opencode-redis-query/config.json <<'EOF'
{
  "REDIS_HOST": "...",
  "REDIS_PORT": 6379,
  "REDIS_USERNAME": "readonlyuser",
  "REDIS_PASSWORD": "..."
}
EOF
```

Check it:

```bash
opencode-redis-query <<'REDIS'
DBSIZE
REDIS
```

It should print a number. Nothing goes into `opencode.json` for Redis: there is no `mcp` entry, and `deploy/system-prompt.txt`'s `# Databases` section already tells the model about the command. It needs no `uv` or Python: an earlier setup used the official `redis-mcp-server` PyPI package through `uvx`, and a `redis` entry left over from that in `opencode.json` should be removed.

## 13. Verify

Run a trivial request against your actual local model:

```bash
opencode run --model <your-provider>/<your-model> "say hi in one word"
```

`opencode mcp list` should show each enabled server connected.

To check what actually got sent, enable `hook-logger` (step 5), run the request again and look at the last logged model request:

```bash
tail -n 1 ~/opencode-hook-output/session.http.request.jsonl
```

Its `payload.body` should start the system message with the content of `system-prompt.txt`, not opencode's built-in prompt, and list tools by name (`read`, `edit`, `shell`, `subagent`, plus the MCP tools). If the prompt is the built-in one, the `agents.<id>.system` setting was not picked up — check `opencode debug agents` and the JSON syntax of `opencode.json`. Remove `hook-logger` afterwards.

## 14. Upgrade opencode

Always run the newest release. The built-in update check is off (step 2), so upgrade through the internal npm registry:

```bash
opencode service stop
npm install -g --allow-scripts=@opencode/cli @opencode/cli@latest
opencode --version
```

This path is not yet confirmed on this machine; report what happens. Stopping the background service first avoids Windows keeping the old files locked.

## 15. Cleanup (optional)

`$SRC_DIR` (the extracted zip) and the original zip file can be deleted once `$CONFIG_DIR/system-prompt.txt` and the globally-installed packages from steps 6-12 are in place — the global installs are not copied-in source trees, and plugins live in opencode's own cache, so nothing under `$SRC_DIR` is needed afterwards. Ask the human running this before deleting anything, don't assume.

## Report back

State plainly, as a checklist:

- Did `opencode.json` already exist (merged) or get created fresh (copied)?
- Did step 13 confirm the custom prompt is actually being sent? If not, what did the output look like instead?
- Which plugins did `opencode plugin list` show, if any were enabled?
- Did steps 6-12's `npm install` succeed against the internal registry, and did each command's check print what the step says it should? For steps 8/9: were `python3`/JDK 21+ `java` already present, or did they need manually transferring in (see step 8's note)?
- If step 11 was installed: did `npm install -g` put `mcp-server-memory` on `PATH`? Did the model actually call the memory tools during step 13, or does `deploy/system-prompt.txt`'s `# Memory` section need stronger wording for this model?
- If step 14 was run: did the upgrade work through the internal registry?

## Updating the installed packages later

All the packages share this repo's one version number and get bumped together on every release, even a package whose own code didn't change (see [docs/npm-publishing.md](docs/npm-publishing.md) for why) — so update them together rather than tracking which one actually changed. Name them explicitly instead of a blanket `npm update -g`, which would also touch every other global npm package on this machine unrelated to this repo. Plugins need nothing here (step 4).

**Stop `java-lsp` and `spring-lsp` first, if they are running.** They are the only ones that stay running between uses: on Windows especially, `npm install -g` needs to remove/replace the old package's files, and a still-running `opencode-mcp-*` process holds those files locked — updating first and restarting after (the wrong order) fails with an `EPERM`/`rmdir` error, not a clean update. The four commands (`oracle`, `loki`, `mysql`, `redis`) have nothing running between uses and update in place. Then:

```bash
npm install -g @kealthas-dev/opencode-oracle-query@latest @kealthas-dev/opencode-loki-query@latest @kealthas-dev/opencode-mysql-query@latest @kealthas-dev/opencode-redis-query@latest @kealthas-dev/opencode-mcp-java-lsp@latest @kealthas-dev/opencode-mcp-spring-lsp@latest
```

Then re-run each of `java-lsp` and `spring-lsp`'s start commands from steps 8-9 to pick the update back up. If an `EPERM` happens anyway (a lock survives the killed process, or antivirus is holding the directory open), the leftover is at `%APPDATA%\npm\node_modules\@kealthas-dev\opencode-mcp-<name>` on Windows — delete that directory by hand, then re-run the `npm install -g` command above.
