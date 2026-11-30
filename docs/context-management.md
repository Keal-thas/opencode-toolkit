# Context management: what opencode does

From opencode's documentation ([compaction](opencode-docs-reference/compaction.mdx), [config](opencode-docs-reference/config.mdx)), not measured against this setup. Verify in the sandbox before relying on a number.

## Big tool results are capped

A tool result keeps at most `tool_output.max_lines` lines and `tool_output.max_bytes` bytes (defaults 2000 and 51200). One call therefore costs a bounded number of tokens, but a long session of them still fills the window.

## Compaction

- On by default (`compaction.auto`). Near the limit, opencode summarizes the conversation and keeps about `compaction.keep.tokens` (15000) of recent history beside the summary.
- `compaction.buffer` is the share of the window kept free (default 15%, at least 16k tokens).
- The window is the model's `limit.input`, capped at `limit.context`. **A model with neither has no automatic compaction**: it compacts once, only after the server rejects a request as too long.
- The summary is written ahead of time in the background (`compaction.background`), and `agents.compaction.model` chooses the model that writes it (default: the session's).
- Compaction cannot help when the system prompt and tool definitions alone nearly fill the window.

## For the target deployment

The 128K ceiling is not known to opencode unless the model block says so. A hand-written provider block must carry `limit` (`context: 131072`, plus `output`), as `deploy/opencode.jsonc.example` shows, otherwise the first sign of trouble is the server rejecting an oversized request.
