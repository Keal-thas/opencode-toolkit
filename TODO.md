# TODO

Follow-up work that should actually get done. Remove an item once it is done. Server work is in [mcp-servers/TODO.md](mcp-servers/TODO.md).

## On the target machine

- **Try the setup against the real model.** opencode v2 is tested only in the Linux sandbox with a fake model. Not exercised: Windows, the real vLLM + Qwen, installing and upgrading through the internal registry, connecting `java-lsp`/`spring-lsp` and whether the model writes the query commands' heredocs correctly (including non-ASCII text). `scripts/target-check.sh` covers the part that can be checked by script.
- **Memory MCP.** Check that the `# Memory` section of `deploy/system-prompt.txt` triggers neither too often nor too rarely. The memory file (`~/.config/opencode/memory.jsonl`) is not backed up by anything here. If prompt-only retrieval proves unreliable, a plugin session hook could always inject it.
- **`verifier` agent.** Not yet seen: whether the model calls it on its own and passes the request verbatim, how the web UI shows its result, and what happens when it needs a test command (rejected in a headless run). Open decision: whether the system prompt should tell the model to call it after non-trivial changes, at the cost of a subagent run each time.
- **IDEA debugger MCP.** The `idea` entry in `deploy/opencode.jsonc.example` is disabled with a placeholder URL. To try it: in IDEA enable `Settings | Tools | MCP Server` and the Debugger MCP toolset, use "Copy HTTP Stream Config" for the URL, paste it and remove `disabled`. Decide permission rules for `idea_xdebug_*` (evaluate and set-variable run code in a live JVM), check whether the port survives a restart, and note that it only works while IDEA has the project open and a run configuration exists.

## Later

- **Allowing deletion, deferred.** If the model should delete files, let it move them to the recycle bin with `trash` (npm `trash-cli`, Node 20+) and keep `rm` refused: set `trash *` to `ask` at first, and change the "File deletion" section of `deploy/system-prompt.txt`. Missing paths are silently ignored by it, and it is untried on the target machine.
- **Search over a large document corpus.** The deployed context is 128K and nothing here indexes documents. Try full-text search (ripgrep, SQLite FTS5) before vectors; vectors would need an embedding model the vLLM server is not known to offer, plus a store (Qdrant is the candidate; its official MCP server does dense search only).
- **`SKILL.md` files for recurring workflows** once the candidates are named; one idea is SQL descriptive statistics with `opencode-oracle-query`.
- **`tests/run-all.sh` needs the database fixtures started first** (see `docker/notes.md`). Either start them from the script or document the precondition in `tests/README.md`.
- **Two worktree races, low impact:** the first-ever start of a shared database fixture can fail with a container name conflict (retry), and concurrent image builds from different `Dockerfile`s silently overwrite the shared `:latest` tag.
