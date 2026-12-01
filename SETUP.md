# Setup

[中文](SETUP.zh.md)

The target machine runs Windows and needs Git Bash and Node 20 or later, with npm pointed at the internal registry. Download the latest zip from [GitHub Releases](https://github.com/Keal-thas/opencode-toolkit/releases/latest), extract it and open Git Bash in that directory.

## 1. Install opencode

```bash
npm install -g --allow-scripts=@opencode/cli @opencode/cli@latest
opencode --version
```

## 2. Configure

```bash
mkdir -p ~/.config/opencode
cp deploy/system-prompt.txt ~/.config/opencode/
cp deploy/verifier-prompt.txt ~/.config/opencode/
cp deploy/opencode.jsonc.example ~/.config/opencode/opencode.jsonc
```

Set a Windows user environment variable so opencode does not try to download its model catalog. It applies to every way of starting opencode, in terminals opened afterwards, so reopen Git Bash.

```bash
setx OPENCODE_DISABLE_MODELS_FETCH 1
```

Then change these in `~/.config/opencode/opencode.jsonc`:

- Uncomment `model` and `providers` and fill in the model server's address and the model ID.
- Replace `REPLACE_WITH_CONFIG_DIR` with the full path of the config directory, for example `C:/Users/me/.config/opencode`.
- If you are not installing the Java servers in step 5, add `"disabled": true` to `java-lsp` and `spring-lsp`.

## 3. Memory server

```bash
npm install -g @modelcontextprotocol/server-memory
```

## 4. Database and log commands

Install the ones you use:

```bash
npm install -g @kealthas-dev/opencode-oracle-query
npm install -g @kealthas-dev/opencode-mysql-query
npm install -g @kealthas-dev/opencode-loki-query
npm install -g @kealthas-dev/opencode-redis-query
```

Each command has its own config file. Give it a read-only account.

`~/.config/kealthas-dev/opencode-oracle-query/config.json` ([details](cli/oracle/README.md))

```json
{
  "ORACLE_CONNECT_STRING": "host:1521/service",
  "ORACLE_USER": "user",
  "ORACLE_PASSWORD": "password"
}
```

`~/.config/kealthas-dev/opencode-mysql-query/config.json` ([details](cli/mysql/README.md))

```json
{
  "MYSQL_CONNECT_STRING": "mysql://user:password@host:3306/database"
}
```

If the password contains `@ : / ? #` or a space, URL-encode that character (`@` becomes `%40`).

`~/.config/kealthas-dev/opencode-loki-query/config.json` ([details](cli/loki/README.md), including access through Grafana)

```json
{
  "LOKI_BASE_URL": "http://host:3100"
}
```

`~/.config/kealthas-dev/opencode-redis-query/config.json` ([details](cli/redis/README.md))

```json
{
  "REDIS_HOST": "host",
  "REDIS_PORT": 6379,
  "REDIS_USERNAME": "user",
  "REDIS_PASSWORD": "password"
}
```

Try them:

```bash
echo "SELECT 1 AS one FROM dual" | opencode-oracle-query
echo "SELECT 1 AS one" | opencode-mysql-query
opencode-loki-query --labels --since 24h
echo "DBSIZE" | opencode-redis-query
```

## 5. Java language servers (optional)

Both need JDK 21 or later. `java-lsp` also needs Python. `spring-lsp` works only on Maven projects and needs `mvn`. This script checks the environment:

```bash
scripts/windows-preflight.sh
```

```bash
npm install -g @kealthas-dev/opencode-mcp-java-lsp
npm install -g @kealthas-dev/opencode-mcp-spring-lsp
```

`~/.config/kealthas-dev/opencode-mcp-java-lsp/config.json` ([details](mcp-servers/java-lsp/README.md))

```json
{
  "JAVA_LSP_WORKSPACE_ROOT": "C:/work/project",
  "JDTLS_DATA_DIR": "C:/work/jdtls-data"
}
```

`~/.config/kealthas-dev/opencode-mcp-spring-lsp/config.json` ([details](mcp-servers/spring-lsp/README.md))

```json
{
  "SPRING_LSP_WORKSPACE_ROOT": "C:/work/project"
}
```

If your default `java` is older than 21, or the project uses JDK 8, you also have to set the JDK paths as described there.

Run each server in its own terminal and leave it open while you work. Restart it after changing its config.

```bash
opencode-mcp-java-lsp
```

```bash
opencode-mcp-spring-lsp
```

## 6. Check

```bash
scripts/target-check.sh <provider>/<model>
```

To see what is actually sent to the model, enable `hook-logger` under `plugins` in the config, send a request and run the command below. The log contains your prompts and file contents, so disable it when you are done.

```bash
tail -n 1 ~/opencode-hook-output/session.http.request.jsonl
```

## Upgrade

Close `java-lsp` and `spring-lsp` first, then run this, removing any package you never installed.

```bash
opencode service stop
npm install -g --allow-scripts=@opencode/cli @opencode/cli@latest
npm install -g @modelcontextprotocol/server-memory@latest
npm install -g @kealthas-dev/opencode-oracle-query@latest
npm install -g @kealthas-dev/opencode-mysql-query@latest
npm install -g @kealthas-dev/opencode-loki-query@latest
npm install -g @kealthas-dev/opencode-redis-query@latest
npm install -g @kealthas-dev/opencode-mcp-java-lsp@latest
npm install -g @kealthas-dev/opencode-mcp-spring-lsp@latest
```

Finally, download the new zip and copy the two prompt files again as in step 2. If `deploy/opencode.jsonc.example` changed, merge the changes into your config by hand.
