# spring-lsp mcp server

An MCP server exposing Spring-aware code intelligence — `spring_hover`, `spring_completion`, `spring_document_symbols`, `spring_workspace_symbols`, `spring_diagnostics`, `spring_boot_structure` — by driving a real [`spring-boot-language-server`](https://github.com/spring-projects/sts4) (the one behind the VS Code "Spring Boot Tools" extension) over LSP stdio. It has the same structure and `type: "remote"` deployment as [`java-lsp`](../java-lsp/README.md), whose Design section applies here too.

This exists because generic Java tooling such as jdtls has no notion of Spring's dependency-injection/annotation-driven wiring — `@Autowired` interface fields resolve to the interface, not the actual injected bean; `@EventListener`/`@Scheduled`/`@RequestMapping` handler methods show zero references even though the framework calls them via reflection; `application.properties`/`.yml` are invisible to it entirely. `spring-boot-language-server` is Spring's own answer to that gap.

## Vendoring

The language server is published to no package registry ([project FAQ](https://github.com/spring-projects/spring-tools/wiki/FAQ)); it ships only inside the VS Code extension's `.vsix`. `vendor/spring-boot-language-server-*.tar.gz` (committed, about 81 MB, the repository's largest file) holds its jar and the `lib/` directory its `MANIFEST.MF` requires beside it. `src/server.ts` extracts it on first run, and `fetch-spring-boot-language-server.sh` refreshes it. On Windows run the server from Git Bash (extraction needs `mkdir` and `tar`).

## JDK version

The language server needs **JDK 21+** (its `MANIFEST.MF` says `Java-Version: 21`). Set `KEALTHAS_SPRING_LSP_LAUNCHER_JAVA_EXECUTABLE` if the `java` on `PATH` is older; this is independent of the JDK your project targets.

## Configuration

Config comes from two files, as in [`java-lsp`](../java-lsp/README.md#configuration):

- **`$HOME/.config/kealthas-dev/opencode-mcp-spring-lsp/server.json`** — the port to listen on. `SPRING_LSP_MCP_PORT` env var overrides it, for running more than one instance (one per project, say). Otherwise optional: if missing, defaults to `8093`; if present, must be valid JSON or the server refuses to start. Shape (see `server.example.json`):
  ```json
  { "SPRING_LSP_MCP_PORT": 8093 }
  ```
- **A config file, read once at startup** (changing config means restarting the process). The *location* it's read from is never user-supplied — only a short environment/project name is, via `SPRING_LSP_CONFIG_ENV`. With no `SPRING_LSP_CONFIG_ENV` set, it's read from `config.json`; with `SPRING_LSP_CONFIG_ENV=my-project`, from `config-my-project.json` instead. Required (one file or the other must exist) — the server prints a sample and exits if the resolved file doesn't exist or `SPRING_LSP_WORKSPACE_ROOT` is missing from it. Shape (see `config.example.json`):
  ```json
  {
    "SPRING_LSP_WORKSPACE_ROOT": "/path/to/your/spring-boot/project",
    "KEALTHAS_SPRING_LSP_LAUNCHER_JAVA_EXECUTABLE": "/path/to/jdk21/bin/java",
    "KEALTHAS_SPRING_LSP_MAVEN_COMMAND": "/path/to/mvn"
  }
  ```
  `SPRING_LSP_WORKSPACE_ROOT` — absolute path to the Spring Boot project to analyze. `KEALTHAS_SPRING_LSP_LAUNCHER_JAVA_EXECUTABLE` — optional, see "JDK version" above; defaults to whatever `java` resolves to on `PATH`. `KEALTHAS_SPRING_LSP_MAVEN_COMMAND` — optional, the Maven used to compute the project's classpath (see "Classpath" below); defaults to `mvn` on `PATH`. On Windows, write these paths with forward slashes (`C:/Users/you/project`) rather than backslashes — Node accepts both, and forward slashes need no escaping in JSON (an unescaped `C:\Users\...` breaks `JSON.parse` with a cryptic error).

## Run

Published as `@kealthas-dev/opencode-mcp-spring-lsp` (including the vendored tarball above — a global install is fully self-contained) — on a real deployment, install it globally and run the resulting binary:

```bash
npm install -g @kealthas-dev/opencode-mcp-spring-lsp
mkdir -p ~/.config/kealthas-dev/opencode-mcp-spring-lsp
# real config at ~/.config/kealthas-dev/opencode-mcp-spring-lsp/config-my-project.json (see config.example.json for the shape)
SPRING_LSP_CONFIG_ENV=my-project opencode-mcp-spring-lsp
```

For local dev/testing against this repo's own checkout (this directory, not the published package), same idea — drop a real config file at the default location, or a named `config-<name>.json` (see `config.example.json` for the shape):

```bash
npm install
npm run build
npm start   # reads ~/.config/kealthas-dev/opencode-mcp-spring-lsp/config.json
```

`npm run dev` runs `src/server.ts` directly via `tsx watch` instead, for a compile-on-save loop.

Either way, point opencode at it with a `type: "remote"` entry (see `deploy/opencode.jsonc.example`).

## Classpath

`spring-boot-language-server` does not work out the project's classpath itself. Right after startup it sends its client a custom `sts/addClasspathListener` request and waits for the client to call back the command id it registered with the project's classpath (VS Code's Java extension does this for it). Nothing here plays that role except this package: `src/classpath.ts` runs Maven's `dependency:build-classpath` once, in the background as soon as the server process starts, and builds the event the server expects (the dependency jars, the JDK's `jrt-fs.jar` as the system library, and the project's `src/main` / `src/test` source folders); `src/server.ts` starts the language server only after that is ready and answers its request by calling the command back with it. The event has to arrive within the language server's ~15s wait or it is dropped for the process's lifetime, hence the ordering; a slow first Maven run (tens of seconds while plugins resolve) therefore delays the first tool call rather than emptying its result.

Maven projects only (`pom.xml` at `SPRING_LSP_WORKSPACE_ROOT`). Without one, or when the Maven run fails (a message is written to stderr), the server gets no classpath and every tool answers empty after its ~15s wait.

## Status

- `spring-lsp.test.ts` runs against the vendored 2.5.0-SNAPSHOT in the `lsp-tests` workflow (the sandbox image has no JDK): handshake, extraction, document sync and `spring_boot_structure`. Keep `defaultClientCapabilities()` in `src/lsp-client.ts`; this server requires that fuller object. The test also passes on Windows 10 (Git Bash, JDK 21).
- Verified on macOS against a Spring Boot 3.3.4 Maven project, compiled so its `@ConfigurationProperties` have metadata: diagnostics, completion, hover on properties, document symbols and workspace symbols (`/api` endpoints) work. `spring_boot_structure` and hover on annotations such as `@GetMapping` return empty, since they describe a running app.
- Not tested: that project setup on Windows (where `mvn` is `mvn.cmd`, run through a shell), and Gradle.
