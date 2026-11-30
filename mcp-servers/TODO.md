# mcp-servers/ backlog

The query-shaped capabilities are commands in `cli/`, and the servers that hold a stateful session (`java-lsp`, `spring-lsp`) are persistent HTTP MCP servers; the reasoning is in [design-philosophy.md](../docs/design-philosophy.md). A new server reuses `java-lsp/src/server.ts`'s skeleton: Node's `http` plus the SDK's `StreamableHTTPServerTransport` in stateless mode. `memory` and IDEA's debugger stay MCP because no command exists for them.

- **java-lsp / spring-lsp: untested cases** — a Gradle project, concurrent tool calls while still indexing a large project, and a `JDTLS_DATA_DIR` that already holds an index.
- **java-lsp / spring-lsp: reload config without a restart.** The language-server session is tied to one workspace, so this needs its own design: live clients keyed by workspace, idle eviction, and care for requests in flight during a swap.
- **loki: test `LOKI_VIA_GRAFANA` against a real Grafana.** Only a fake HTTP server stands in for it now. Needs `docker/docker-compose.grafana.yml` (official `grafana/grafana` image joined to `loki-net`), a provisioning YAML registering the `loki` service as a datasource (it gets ID `1`, the default of `LOKI_GRAFANA_DATASOURCE_ID`) and a throwaway `GF_SECURITY_ADMIN_PASSWORD`.
- **playwright: try on the Windows target, then add it to `deploy/opencode.jsonc.example`** ([playwright/README.md](playwright/README.md)). Look at the official `@playwright/cli` first: a command may fit better than the MCP server.
- **xxl-job** — no existing implementation ([xuxueli/xxl-job#3775](https://github.com/xuxueli/xxl-job/issues/3775)). It would read xxl-job-admin's internal AJAX endpoints, for job and log status only; never trigger or kill.

Candidates not yet worth a line each: Nacos/Apollo (read-only config), RocketMQ/Kafka (consumer lag), SkyWalking/Zipkin (traces), Jenkins/GitLab CI (build status).
