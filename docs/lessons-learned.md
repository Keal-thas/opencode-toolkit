# Lessons learned

Debugging and verification findings that do not follow from reading the code, as conclusion plus trigger. Read before repeating investigative work. The rules they back are in [CLAUDE.md](../CLAUDE.md). Remove an entry once what it describes is gone.

## Working method

- **Prefer the platform's own mechanism, even if it means discarding work.** A hand-written plugin that rewrote the system prompt was dropped once plain config (`system` + `{file:...}`) did the same.
- **When cutting "hand-holding" from a prompt, diff against the original line by line.** The URL-guessing warning, explaining state-changing commands and not overstepping scope are safety guardrails, and a pass by feel missed them.
- **A subagent reporting "waiting" is not a result.** Resume it and ask for an actual answer, plus confirmation that any cleanup it owed happened.
- **Behaviour that must hold belongs in permissions, not prompt text.** Only a permission rule enforces anything; tone and delegation instructions exist only because the prompt says so.
- **A doc pass that greps for trigger words misses drift that is phrased differently.** Read each file against the source it describes ([checklist](doc-clarity-review.md)).
- **A history paragraph can carry design rationale.** Separate "why" from "when" before deleting it, or the reason for a choice is lost with the dates.

## opencode

- **`glob` and `grep` skip a gitignored directory; `read` does not.** On 2.4.3, `glob **/*` and `grep` miss `.local/`, `glob .local/**/*` finds nothing, and `path: ".local"` finds the files (`hidden: true` also does for `glob`). `read` on a directory lists hidden and ignored entries, one level.
- **opencode v2 loads plugins and MCP servers asynchronously.** Right after the background service starts, `opencode plugin list` and `opencode mcp list` can be empty even though both load fine seconds later, and `--standalone` shows nothing. Retry before concluding that something failed.
- **opencode v2 adds a large Code Mode section to the system prompt unless `execute` is denied** (about 11k characters in a default setup, 2.4.3, measured with a fake provider), and denying only `execute` turns those tools into direct ones. The `automation_*`, `generate_*` and `opencode_*` actions have to be denied too (about 1.7k characters then).
- **v1 and v2 are different npm packages.** `opencode-ai@latest` stays on 1.x; v2 is `@opencode/cli`. A sandbox that tracks `latest` of the old name keeps passing while testing the wrong product.
- **opencode sends a separate title-generator request before the real one**, so a fake provider that counts requests mis-attributes them. Decide by what the request contains, such as whether it offers tools.
- **Driving `opencode run` from a test:** close the child's stdin (it is read as part of the prompt), set `PWD` as well as the working directory, and redirect `HOME`, `USERPROFILE` and the `XDG_*` directories. `tests/integration/lib/harness.mjs` is the place for this.
- **Shell deny rules only match the command as written.** `rm`, also inside `&&`, `if` or `$(...)`, is refused; `/bin/rm`, `env rm`, `eval`, `bash -c`, `xargs rm`, `find -delete` and `$var` delete anyway, whether the rule is in `permissions` or `policies`. The upstream permissions page says a deny rule makes `eval` fail; on 2.4.3 it ran.
- **A custom `system` drops opencode's whole prompt**, per-model variants included, harness rules and all.
- **`opencode_worktree_remove` is gated by the `edit` permission**, so denying `opencode_*` does not hide it (read from the 2.4.3 source; removal not tried). Only the prompt forbids it.

## Windows

- **Tests must redirect `USERPROFILE`, not only `HOME`.** Windows' `os.homedir()` (Node, Bun, opencode) reads `USERPROFILE`, so a test that set only `HOME` wrote into the developer's real home. Before running anything that can start opencode on a machine in use, redirect `USERPROFILE`, `HOME` and `XDG_*` for the whole run, and check which process wrote a file before blaming a test.
- **A JVM ignores `USERPROFILE`**: `user.home` comes from the OS profile, so jdtls's embedded Maven wrote into the real `~/.m2`. Isolate with `-Duser.home=...` (jdtls: `--jvm-arg=-Duser.home=...`) and `-Dmaven.repo.local=...` for command-line Maven.
- **Production defects found on real Windows:** GNU tar from Git Bash cannot open a backslash path, so pass forward slashes; python.org's Python has `python`/`py` but no `python3`; jdtls refuses to start below JDK 21 even when pointed at a project's JDK 8 (that one goes in `java.configuration.runtimes`); a tarball packed on macOS can carry `._*` AppleDouble files that `tar -tzf` on macOS does not show. Test side: `node_modules/.bin/tsx` is a `.cmd` shim `execFile` cannot run, and opencode still holds its SQLite files when a test deletes its temp dir (retry `fs.rm`).
- **To test Windows against the sandbox databases, use an SSH reverse tunnel** (`ssh -R 1521:127.0.0.1:1521 ...`): no container change and nothing exposed to the LAN. Install private tools into a throwaway venv, npm prefix or `PLAYWRIGHT_BROWSERS_PATH`.

## Sandbox and repository

- **ripgrep honours `.gitignore` even for tracked paths**, which is what lets `docs/opencode-docs-reference/` stay tracked but out of searches. A new file under such a path needs `git add -f`.
- **`COMPOSE_PROJECT_NAME` overrides a compose file's own `name:`**, including for files that should keep it. `docker/dev.sh` must export it only for the per-worktree file, or the shared database fixtures get renamed per worktree.
- **`StdioClientTransport` does not pass the parent's environment to the server it spawns.** Pass `env: process.env`, or the failure looks like a broken install.
- **Run the whole suite after a Node bump.** One bump for native TypeScript also changed how `node --test` treats a bare directory.
- **Shell `grep -P` is unreliable for full-width punctuation.** Use a small Python script with explicit code points.
