# Setup

[中文](SETUP.zh.md)

Target: Windows, Git Bash, Node 20+, no public internet, npm on an internal registry. Ask for addresses, credentials and paths. If a step fails, report it.

Extract the zip from the latest [GitHub Release](https://github.com/Keal-thas/opencode-toolkit/releases/latest) and run everything from that directory.

## 1. Install opencode

```bash
npm install -g --allow-scripts=@opencode/cli @opencode/cli@latest
opencode --version
```

## 2. Copy the config

```bash
mkdir -p ~/.config/opencode
cp deploy/system-prompt.txt deploy/verifier-prompt.txt ~/.config/opencode/
cp deploy/opencode.jsonc.example ~/.config/opencode/opencode.jsonc
opencode service set env OPENCODE_DISABLE_MODELS_FETCH 1
```

Edit `~/.config/opencode/opencode.jsonc`:

- Uncomment `model` and `providers`, fill in the server address and model ID. Keep `"tools": true`.
- Replace `REPLACE_WITH_CONFIG_DIR` with this directory's absolute path (`C:/Users/<name>/.config/opencode`).
- Skipping step 5: add `"disabled": true` to `java-lsp` and `spring-lsp`.

## 3. Install the memory server

```bash
npm install -g @modelcontextprotocol/server-memory
```

## 4. Database and log commands

Install what you need:

```bash
npm install -g @kealthas-dev/opencode-oracle-query
npm install -g @kealthas-dev/opencode-mysql-query
npm install -g @kealthas-dev/opencode-loki-query
npm install -g @kealthas-dev/opencode-redis-query
```

Config: `~/.config/kealthas-dev/<command>/config.json`. Use read-only accounts.

| Command | `config.json` | Details |
|---|---|---|
| `opencode-oracle-query` | `{"ORACLE_CONNECT_STRING": "...", "ORACLE_USER": "...", "ORACLE_PASSWORD": "..."}` | [README](cli/oracle/README.md) |
| `opencode-mysql-query` | `{"MYSQL_CONNECT_STRING": "mysql://user:password@host:3306/database"}` (percent-encode `@ : / ? #` and spaces in the password) | [README](cli/mysql/README.md) |
| `opencode-loki-query` | `{"LOKI_BASE_URL": "http://host:3100"}` (through Grafana: see README) | [README](cli/loki/README.md) |
| `opencode-redis-query` | `{"REDIS_HOST": "...", "REDIS_PORT": 6379, "REDIS_USERNAME": "...", "REDIS_PASSWORD": "..."}`  | [README](cli/redis/README.md) |

Check:

```bash
echo "SELECT 1 AS one FROM dual" | opencode-oracle-query
echo "SELECT 1 AS one" | opencode-mysql-query
opencode-loki-query --labels --since 24h
echo "DBSIZE" | opencode-redis-query
```

## 5. Java language servers (optional)

Needs JDK 21+. `java-lsp` also needs Python, `spring-lsp` a Maven project and `mvn`.

```bash
scripts/windows-preflight.sh
```

```bash
npm install -g @kealthas-dev/opencode-mcp-java-lsp @kealthas-dev/opencode-mcp-spring-lsp
```

Config: `~/.config/kealthas-dev/opencode-mcp-<name>/config.json`

| Server | `config.json` | Details |
|---|---|---|
| `java-lsp` | `{"JAVA_LSP_WORKSPACE_ROOT": "C:/work/project", "JDTLS_DATA_DIR": "C:/work/jdtls-data"}` | [README](mcp-servers/java-lsp/README.md) |
| `spring-lsp` | `{"SPRING_LSP_WORKSPACE_ROOT": "C:/work/project"}` | [README](mcp-servers/spring-lsp/README.md) |

`java` on `PATH` older than 21, or a JDK 8 project: set the JDK keys from the README.

Run each in its own terminal and keep it running. Restart after config changes.

```bash
opencode-mcp-java-lsp
```

```bash
opencode-mcp-spring-lsp
```

## 6. Verify

```bash
scripts/target-check.sh <provider>/<model>
```

Report the output, private details removed.

To see what is sent to the model, uncomment `hook-logger` under `plugins`, send a request, then comment it out again (the log holds prompts and file contents).

```bash
tail -n 1 ~/opencode-hook-output/session.http.request.jsonl
```

## Upgrade

Stop `java-lsp` and `spring-lsp` first. Drop packages you did not install.

```bash
opencode service stop
npm install -g --allow-scripts=@opencode/cli @opencode/cli@latest
npm install -g @modelcontextprotocol/server-memory@latest @kealthas-dev/opencode-oracle-query@latest @kealthas-dev/opencode-mysql-query@latest @kealthas-dev/opencode-loki-query@latest @kealthas-dev/opencode-redis-query@latest @kealthas-dev/opencode-mcp-java-lsp@latest @kealthas-dev/opencode-mcp-spring-lsp@latest
```

Then, from the new zip, copy the prompt files again (step 2) and merge changes in `deploy/opencode.jsonc.example`.
