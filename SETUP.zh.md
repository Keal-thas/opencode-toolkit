# 部署

[English](SETUP.md)

目标机是 Windows, 需要先装好 Git Bash 和 Node 20 以上版本, npm 配置成内网镜像. 从 [GitHub Release](https://github.com/Keal-thas/opencode-toolkit/releases/latest) 下载最新的 zip, 解压后在该目录打开 Git Bash.

## 1. 安装 opencode

```bash
npm install -g --allow-scripts=@opencode/cli @opencode/cli@latest
opencode --version
```

## 2. 配置

```bash
mkdir -p ~/.config/opencode
cp deploy/system-prompt.txt ~/.config/opencode/
cp deploy/verifier-prompt.txt ~/.config/opencode/
cp deploy/opencode.jsonc.example ~/.config/opencode/opencode.jsonc
```

设置一个 Windows 用户环境变量, 让 opencode 不去下载模型目录. 它对所有启动方式都有效, 只在之后新开的终端里生效, 所以要重新打开 Git Bash.

```bash
setx OPENCODE_DISABLE_MODELS_FETCH 1
```

然后修改 `~/.config/opencode/opencode.jsonc` 里的这几处:

- 取消 `model` 和 `providers` 的注释, 填上模型服务的地址和模型 ID.
- 把 `REPLACE_WITH_CONFIG_DIR` 换成配置目录的完整路径, 例如 `C:/Users/me/.config/opencode`.
- 如果不装第 5 步的 Java 服务, 在 `java-lsp` 和 `spring-lsp` 里加上 `"disabled": true`.

## 3. memory 服务

```bash
npm install -g @modelcontextprotocol/server-memory
```

## 4. 数据库和日志命令

用哪个装哪个:

```bash
npm install -g @kealthas-dev/opencode-oracle-query
npm install -g @kealthas-dev/opencode-mysql-query
npm install -g @kealthas-dev/opencode-loki-query
npm install -g @kealthas-dev/opencode-redis-query
```

每个命令有自己的配置文件, 账号请用只读的.

`~/.config/kealthas-dev/opencode-oracle-query/config.json` ([说明](cli/oracle/README.md))

```json
{
  "ORACLE_CONNECT_STRING": "host:1521/service",
  "ORACLE_USER": "user",
  "ORACLE_PASSWORD": "password"
}
```

`~/.config/kealthas-dev/opencode-mysql-query/config.json` ([说明](cli/mysql/README.md))

```json
{
  "MYSQL_CONNECT_STRING": "mysql://user:password@host:3306/database"
}
```

密码里如果有 `@ : / ? #` 或空格, 要写成 URL 编码, 比如 `@` 写成 `%40`.

`~/.config/kealthas-dev/opencode-loki-query/config.json` ([说明](cli/loki/README.md), 只能通过 Grafana 访问时也看这里)

```json
{
  "LOKI_BASE_URL": "http://host:3100"
}
```

`~/.config/kealthas-dev/opencode-redis-query/config.json` ([说明](cli/redis/README.md))

```json
{
  "REDIS_HOST": "host",
  "REDIS_PORT": 6379,
  "REDIS_USERNAME": "user",
  "REDIS_PASSWORD": "password"
}
```

装好后试一下:

```bash
echo "SELECT 1 AS one FROM dual" | opencode-oracle-query
echo "SELECT 1 AS one" | opencode-mysql-query
opencode-loki-query --labels --since 24h
echo "DBSIZE" | opencode-redis-query
```

## 5. Java 语言服务 (可选)

需要 JDK 21 以上. `java-lsp` 另外需要 Python, `spring-lsp` 只支持 Maven 项目, 需要能运行 `mvn`. 可以先用脚本检查环境:

```bash
scripts/windows-preflight.sh
```

```bash
npm install -g @kealthas-dev/opencode-mcp-java-lsp
npm install -g @kealthas-dev/opencode-mcp-spring-lsp
```

`~/.config/kealthas-dev/opencode-mcp-java-lsp/config.json` ([说明](mcp-servers/java-lsp/README.md))

```json
{
  "JAVA_LSP_WORKSPACE_ROOT": "C:/work/project",
  "JDTLS_DATA_DIR": "C:/work/jdtls-data"
}
```

`~/.config/kealthas-dev/opencode-mcp-spring-lsp/config.json` ([说明](mcp-servers/spring-lsp/README.md))

```json
{
  "SPRING_LSP_WORKSPACE_ROOT": "C:/work/project"
}
```

如果默认的 `java` 版本低于 21, 或者项目用的是 JDK 8, 还要按说明指定 JDK 路径.

两个服务各开一个终端运行, 使用期间不要关. 改过配置要重启.

```bash
opencode-mcp-java-lsp
```

```bash
opencode-mcp-spring-lsp
```

## 6. 检查

```bash
scripts/target-check.sh <provider>/<model>
```

如果想看实际发给模型的内容, 在配置的 `plugins` 里启用 `hook-logger`, 发一次请求, 再运行下面的命令. 日志里有提示词和文件内容, 看完记得关掉.

```bash
tail -n 1 ~/opencode-hook-output/session.http.request.jsonl
```

## 升级

先关掉 `java-lsp` 和 `spring-lsp`, 然后执行下面的命令, 没装过的包从里面删掉.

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

最后下载新的 zip, 按第 2 步重新复制两个提示词文件. `deploy/opencode.jsonc.example` 如果有改动, 手动合并到自己的配置里.
