# hook-logger

Logs what opencode passes to a plugin as JSONL, one append-only file per hook, under `~/opencode-hook-output/<hook-name>.jsonl`. A debugging/observability aid with no connection to the prompt override.

- Package: `@kealthas-dev/opencode-hook-logger`, source `hook-logger.ts`.
- Opt-in (commented out in `deploy/opencode.jsonc.example`); independent of every other plugin. SETUP.md step 6.
- Covers the session, tool, shell and permission hooks, plus the server's event stream (`event.jsonl`).
- `session.http.request.jsonl` holds the request actually sent to the model server: system prompt, messages, tool definitions and sampling parameters.
- Credential headers are redacted and shell environment variables are logged by name only. Prompts, file contents and command output are logged as they are, so treat the directory as sensitive.
- Circular payloads are serialized safely instead of throwing.

Tests: `tests/unit/hook-logger.test.mjs` (file routing, request capture and redaction, circular references); `tests/integration/plugins.test.mjs` checks the captured request in a real opencode.
