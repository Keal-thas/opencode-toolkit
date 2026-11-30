# 使用手册(中文)

这个仓库要做的事:把 opencode 内置的啰嗦系统 prompt 换成精简版,顺带打包了几个 opencode 插件和几个 MCP 服务器。本文档只讲怎么把这些东西接到一台 opencode 上跑起来,按操作步骤精简写,完整到可以照抄执行的英文版本见 SETUP.md;仓库整体是什么、目录结构见 README.md。

## 部署环境

目标机器:没有公网,但有能下载(不能发布)的内网 npm 镜像,Windows + git-bash,opencode v2 已经装好。仓库用最新 [GitHub Release](https://github.com/Keal-thas/opencode-toolkit/releases/latest) 里附带的 zip,解压后是一个普通目录。

## 关键步骤

1. `opencode debug paths` 找到 `config` 目录(记作 `$CONFIG_DIR`)。
2. 把 `deploy/system-prompt.txt` 拷贝到 `$CONFIG_DIR`。
3. `$CONFIG_DIR/opencode.jsonc` 和 `opencode.json` 都不存在就直接拷贝 `deploy/opencode.jsonc.example` 为 `opencode.jsonc`;已经存在其一就合并示例里的 `update`/`permissions`/`agents`/`mcp.servers`,不要动已有的 provider 配置;旧的 v1 字段改成 v2 写法(见 SETUP.md 第 2 步)。新拷贝的文件要取消注释并填好 `model`/`providers`。
4. `deploy/opencode.jsonc.example` 里的插件全部默认注释掉(清单见 [plugins/README.md](plugins/README.md)),需要时取消 `plugins` 数组里对应那一行的注释,写成 `包名@latest`;MCP 服务器默认启用(见 [mcp-servers/README.md](mcp-servers/README.md)),要不要关掉哪个自己决定:
   - Transport 为 remote 的服务器(java-lsp、spring-lsp)要自己单独 `npm install && npm run build && npm start` 常驻;Transport 为 local 的(memory)由 opencode 自己启动,只需装一次依赖。
   - Transport 为 CLI 的(oracle、loki、mysql、redis)没有 MCP 工具也没有常驻服务:agent 用 `shell` 工具执行 `opencode-oracle-query`、`opencode-loki-query`、`opencode-mysql-query`、`opencode-redis-query`,查询语句从 stdin 用 heredoc 传入,命令直接连数据库。它们都是配置文件驱动的:真实连接信息写进一个固定位置的 JSON 文件(如 `~/.config/kealthas-dev/opencode-oracle-query/config.json`),不需要设置任何环境变量;要切换多个环境(prod/dev/...)才用 `<X>_CONFIG_ENV=<名字>` 这个环境变量,指向同目录下 `config-<名字>.json`。只读靠数据库账号保证,所以给它们配只读账号。详见各自的 README.md 和 SETUP.md 对应步骤。
5. 跑一句 `opencode run --model <provider>/<model> "say hi"`,(先临时启用 hook-logger 插件)再看 `~/opencode-hook-output/session.http.request.jsonl` 最后一行里的 `payload.body`——系统提示应该以 `system-prompt.txt` 开头,这样才算真的生效。
6. 升级 opencode:内置更新检查已关闭,用内网镜像手动升级到最新版(SETUP.md 第 14 步)。

## 各目录是什么(简版)

| 目录 | 是什么 |
|---|---|
| `deploy/` | 上面步骤用到的所有文件:system-prompt.txt、opencode.jsonc.example |
| `plugins/` | opencode 插件,各自是独立的 npm 包,清单见 [plugins/README.md](plugins/README.md) |
| `mcp-servers/` | MCP 服务器,清单见 [mcp-servers/README.md](mcp-servers/README.md) |

## 更多

完整、可直接执行的英文步骤见 SETUP.md;仓库整体介绍、每个目录的详细说明见 README.md。
