# 部署

[English](SETUP.md)

目标机: Windows, Git Bash, Node 20+, 无公网, npm 走内网镜像. 地址, 账号, 路径问人. 某步失败就报告.

解压最新 [GitHub Release](https://github.com/Keal-thas/opencode-toolkit/releases/latest) 的 zip, 命令都在解压目录里执行.

## 1. 安装 opencode

```bash
npm install -g --allow-scripts=@opencode/cli @opencode/cli@latest
opencode --version
```

## 2. 拷贝配置

```bash
mkdir -p ~/.config/opencode
cp deploy/system-prompt.txt deploy/verifier-prompt.txt ~/.config/opencode/
cp deploy/opencode.jsonc.example ~/.config/opencode/opencode.jsonc
opencode service set env OPENCODE_DISABLE_MODELS_FETCH 1
```

编辑 `~/.config/opencode/opencode.jsonc`:

- 取消 `model` 和 `providers` 的注释, 填服务地址和模型 ID. 保留 `"tools": true`.
- `REPLACE_WITH_CONFIG_DIR` 换成这个目录的绝对路径 (`C:/Users/<name>/.config/opencode`).
- 跳过第 5 步的话, 给 `java-lsp` 和 `spring-lsp` 加 `"disabled": true`.

## 3. 安装 memory 服务

```bash
npm install -g @modelcontextprotocol/server-memory
```

## 4. 数据库和日志命令

按需安装:

```bash
npm install -g @kealthas-dev/opencode-oracle-query
npm install -g @kealthas-dev/opencode-mysql-query
npm install -g @kealthas-dev/opencode-loki-query
npm install -g @kealthas-dev/opencode-redis-query
```

配置: `~/.config/kealthas-dev/<命令名>/config.json`. 用只读账号.

| 命令 | `config.json` | 详情 |
|---|---|---|
| `opencode-oracle-query` | `{"ORACLE_CONNECT_STRING": "...", "ORACLE_USER": "...", "ORACLE_PASSWORD": "..."}` | [README](cli/oracle/README.md) |
| `opencode-mysql-query` | `{"MYSQL_CONNECT_STRING": "mysql://user:password@host:3306/database"}` (密码里的 `@ : / ? #` 和空格要做 percent-encoding) | [README](cli/mysql/README.md) |
| `opencode-loki-query` | `{"LOKI_BASE_URL": "http://host:3100"}` (经 Grafana 访问见 README) | [README](cli/loki/README.md) |
| `opencode-redis-query` | `{"REDIS_HOST": "...", "REDIS_PORT": 6379, "REDIS_USERNAME": "...", "REDIS_PASSWORD": "..."}`  | [README](cli/redis/README.md) |

检查:

```bash
echo "SELECT 1 AS one FROM dual" | opencode-oracle-query
echo "SELECT 1 AS one" | opencode-mysql-query
opencode-loki-query --labels --since 24h
echo "DBSIZE" | opencode-redis-query
```

## 5. Java 语言服务 (可选)

需要 JDK 21+. `java-lsp` 还要 Python, `spring-lsp` 要 Maven 项目和 `mvn`.

```bash
scripts/windows-preflight.sh
```

```bash
npm install -g @kealthas-dev/opencode-mcp-java-lsp @kealthas-dev/opencode-mcp-spring-lsp
```

配置: `~/.config/kealthas-dev/opencode-mcp-<name>/config.json`

| 服务 | `config.json` | 详情 |
|---|---|---|
| `java-lsp` | `{"JAVA_LSP_WORKSPACE_ROOT": "C:/work/project", "JDTLS_DATA_DIR": "C:/work/jdtls-data"}` | [README](mcp-servers/java-lsp/README.md) |
| `spring-lsp` | `{"SPRING_LSP_WORKSPACE_ROOT": "C:/work/project"}` | [README](mcp-servers/spring-lsp/README.md) |

`PATH` 上的 `java` 低于 21, 或项目用 JDK 8: 按 README 配 JDK.

各开一个终端运行, 不要关. 改配置后重启.

```bash
opencode-mcp-java-lsp
```

```bash
opencode-mcp-spring-lsp
```

## 6. 验证

```bash
scripts/target-check.sh <provider>/<model>
```

报告输出, 去掉私密信息.

看实际发给模型的内容: 取消 `plugins` 下 `hook-logger` 的注释, 发一次请求, 看完再注释掉 (日志含提示词和文件内容).

```bash
tail -n 1 ~/opencode-hook-output/session.http.request.jsonl
```

## 升级

先停 `java-lsp` 和 `spring-lsp`. 没装的包从命令里去掉.

```bash
opencode service stop
npm install -g --allow-scripts=@opencode/cli @opencode/cli@latest
npm install -g @modelcontextprotocol/server-memory@latest @kealthas-dev/opencode-oracle-query@latest @kealthas-dev/opencode-mysql-query@latest @kealthas-dev/opencode-loki-query@latest @kealthas-dev/opencode-redis-query@latest @kealthas-dev/opencode-mcp-java-lsp@latest @kealthas-dev/opencode-mcp-spring-lsp@latest
```

然后用新 zip 重新拷贝提示词文件 (第 2 步), 合并 `deploy/opencode.jsonc.example` 的改动.
