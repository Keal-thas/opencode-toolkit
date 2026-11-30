# java-lsp mcp server

An MCP server exposing semantic Java code intelligence — `java_definition`, `java_references`, `java_hover`, `java_implementation`, `java_document_symbols`, `java_workspace_symbols`, `java_diagnostics` — by driving a real [jdtls](https://github.com/eclipse-jdtls/eclipse.jdt.ls) (Eclipse JDT Language Server) over LSP stdio. TypeScript (`src/`, compiled to `dist/`) on `@modelcontextprotocol/sdk`. It runs as a persistent process that opencode connects to over Streamable HTTP (`type: "remote"`), and owning the spawn means it chooses which `java` and `jdtls` to launch, independent of the agent's `PATH`.

## Design

- **jdtls does all the analysis.** `src/lsp-client.ts` only drives the protocol (framing, request correlation, the `initialize` handshake, document sync). It is copied into `mcp-servers/spring-lsp/` rather than shared, because each package installs on its own; spring-lsp's copy adds an `onServerRequest` hook.
- **One jdtls process for the server's lifetime.** Indexing takes real time and jdtls cannot share a `-data` directory, so the `LspClient` is a singleton started on the first tool call. The MCP/HTTP layer above it stays stateless per request.
- **Paths are resolved against `JAVA_LSP_WORKSPACE_ROOT`** and rejected if they escape it.
- **Line and character positions are 0-indexed**, as in the LSP spec.
- **URIs are built with `pathToFileURL`**, never string concatenation, so Windows drive letters and non-ASCII paths match what jdtls itself produces.

## Vendoring

jdtls ([EPL-2.0](http://www.eclipse.org/legal/epl-2.0)) is committed as `vendor/jdt-language-server-*.tar.gz` (about 49 MB, Eclipse's official milestone build) and redistributed in the npm package, which is accepted for this single-user use. `fetch-jdtls.sh` refreshes it. `src/server.ts` extracts it on first run with `mkdir` and `tar` from `PATH`, so on Windows run the server from Git Bash.

Its `bin/jdtls` launcher is a Python script, so **Python 3 must be on `PATH`**. On Windows the server runs it with the first of `python3`, `python`, `py -3` that answers `--version` (python.org's installer has no `python3`, and the Microsoft Store one is a stub). `JDTLS_COMMAND` replaces the vendored build; on Windows it must be directly executable (`.exe`/`.bat`/`.cmd`).

## JDK version

Two different JDKs are involved, configured by two different keys:

- **The JDK that launches jdtls itself** must be 21+ (jdtls refuses to start on anything older). By default it's whatever `JAVA_HOME`/`PATH` provides; set `KEALTHAS_JAVA_LSP_JDTLS_LAUNCHER_JAVA_EXECUTABLE` (passed to jdtls's own `--java-executable` flag) to a `java` binary only when no 21+ JDK is on the machine's `PATH`.
- **The JDK(s) your analyzed project builds against** — e.g. a JDK 8 project — go in `KEALTHAS_JAVA_LSP_ANALYZED_PROJECT_JDK_RUNTIMES`, a list of `{ "name", "path", "default" }` entries handed to jdtls as its `java.configuration.runtimes` setting. `name` must be jdtls's own execution-environment name (`JavaSE-1.8`, `JavaSE-11`, `JavaSE-17`, ...), `path` a JDK home directory (not `bin/java`), and `default: true` marks the one used when the project doesn't say. Pointing `KEALTHAS_JAVA_LSP_JDTLS_LAUNCHER_JAVA_EXECUTABLE` at an old JDK does not do this — jdtls rejects it at startup with `jdtls requires at least Java 21`.

`java-lsp-launcher.test.ts` covers the case where `PATH`'s `java` is 8 and a JDK 21 lives elsewhere: with `KEALTHAS_JAVA_LSP_JDTLS_LAUNCHER_JAVA_EXECUTABLE` set, jdtls is started through that executable and the tools work; pointed at a path that does not exist, jdtls fails to start even though `PATH` has a working `java`; and without the setting, an old `java` first on `PATH` makes jdtls refuse to start.

## Configuration

Config comes from two files, not env vars:

- **`$HOME/.config/kealthas-dev/opencode-mcp-java-lsp/server.json`** — the port to listen on. `JAVA_LSP_MCP_PORT` env var overrides it, for running more than one instance (one per project, say). Otherwise optional: if missing, defaults to `8092`; if present, must be valid JSON or the server refuses to start. Shape (see `server.example.json`):
  ```json
  { "JAVA_LSP_MCP_PORT": 8092 }
  ```
- **A config file, read once at startup** (the jdtls session is tied to one workspace, so changing config means restarting the process). The *location* it's read from is never user-supplied — only a short environment/project name is, via `JAVA_LSP_CONFIG_ENV`; a user-supplied path breaks when a shell fails to expand `~`. With no `JAVA_LSP_CONFIG_ENV` set, it's read from `config.json`; with `JAVA_LSP_CONFIG_ENV=my-project`, from `config-my-project.json` instead. Required (one file or the other must exist) — the server prints a sample and exits if the resolved file doesn't exist or `JAVA_LSP_WORKSPACE_ROOT`/`JDTLS_DATA_DIR` is missing from it. Shape (see `config.example.json`):
  ```json
  {
    "JAVA_LSP_WORKSPACE_ROOT": "/path/to/your/java/project",
    "JDTLS_DATA_DIR": "/path/to/a/scratch/dir/jdtls-data",
    "JDTLS_COMMAND": "/path/to/some/other/jdtls",
    "KEALTHAS_JAVA_LSP_JDTLS_LAUNCHER_JAVA_EXECUTABLE": "/path/to/jdk21/bin/java",
    "KEALTHAS_JAVA_LSP_ANALYZED_PROJECT_JDK_RUNTIMES": [{ "name": "JavaSE-1.8", "path": "/path/to/jdk8", "default": true }]
  }
  ```
  `JAVA_LSP_WORKSPACE_ROOT` — absolute path to the Java project jdtls should analyze. `JDTLS_DATA_DIR` — jdtls's own workspace/index storage directory (its `-data` flag), **not** the project root; dedicate one per project — jdtls refuses to share a `-data` dir across concurrently-running instances for different projects. `JDTLS_COMMAND` — optional, the jdtls launcher, defaults to the vendored jdtls above. `KEALTHAS_JAVA_LSP_JDTLS_LAUNCHER_JAVA_EXECUTABLE`, `KEALTHAS_JAVA_LSP_ANALYZED_PROJECT_JDK_RUNTIMES` — both optional, see "JDK version" above. On Windows, write these paths with forward slashes (`C:/Users/you/project`) rather than backslashes — Node accepts both, and forward slashes need no escaping in JSON (an unescaped `C:\Users\...` breaks `JSON.parse` with a cryptic error).

## Run

Published as `@kealthas-dev/opencode-mcp-java-lsp` — on a real deployment, install it globally and run the resulting binary:

```bash
npm install -g @kealthas-dev/opencode-mcp-java-lsp
mkdir -p ~/.config/kealthas-dev/opencode-mcp-java-lsp
# real config at ~/.config/kealthas-dev/opencode-mcp-java-lsp/config-my-project.json (see config.example.json for the shape)
JAVA_LSP_CONFIG_ENV=my-project opencode-mcp-java-lsp
```

For local dev/testing against this repo's own checkout (this directory, not the published package), same idea — drop a real config file at the default location, or a named `config-<name>.json` (see `config.example.json` for the shape):

```bash
npm install
npm run build
npm start   # reads ~/.config/kealthas-dev/opencode-mcp-java-lsp/config.json
```

`npm run dev` runs `src/server.ts` directly via `tsx watch` instead, for a compile-on-save loop.

Either way, point opencode at it with a `type: "remote"` entry (see `deploy/opencode.jsonc.example`) — it needs to already be running and stay running, since opencode connects rather than spawns it.

## Status

- `java-lsp.test.ts` runs all seven tools against the vendored jdtls 1.61.0 and a small multi-file project, including the path-escape rejection. `java-lsp-launcher.test.ts` covers a JDK 8 on `PATH` with the launcher JDK elsewhere. Both run in the `lsp-tests` GitHub Actions workflow on Linux and Windows; the sandbox image has no JDK ([tests/README.md](../../tests/README.md)).
- Verified on Windows 10 (Git Bash, JDK 21, no `python3` on `PATH`), including a multi-file Maven project built for JDK 8. The first call takes a few seconds while jdtls warms up.
- Not tested: a Gradle project, concurrent calls during indexing, a `JDTLS_DATA_DIR` that already has an index.
