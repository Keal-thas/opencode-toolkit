# llm-review-gate

Gates `shell` tool calls behind an LLM safety review. Before a command runs, a model is asked for ALLOW or BLOCK; this sits on top of opencode's own permission config, it does not replace it.

- Package: `@kealthas-dev/opencode-llm-review-gate`, source `llm-review-gate.ts`.
- **Opt-in.** Commented out in `deploy/opencode.jsonc.example` because it adds a model call before every `shell` command and can block commands. SETUP.md step 5.
- Fails closed: a review that errors, times out (30 s) or answers neither ALLOW nor BLOCK blocks the command.
- The session's own model reviews. To use another one, give the plugin entry an option: `{ "package": "@kealthas-dev/opencode-llm-review-gate@latest", "options": { "model": "provider/model" } }`.
- Every verdict is appended to `~/opencode-hook-output/llm-review.jsonl`.

## Why it is built this way

- **In the tool hook, not the permission hook.** `execute.before` sees the command exactly as the model wrote it, redirects included, while the permission rules see what opencode's shell scanner extracts. Throwing blocks the call, and the model is told why.
- **A bare generation call** (`ctx.experimental.generate.text`): no session, no history and no tools, so the reviewer judges one command in isolation and cannot trigger itself. The API is marked experimental upstream, so check this plugin first after an opencode upgrade.

## Tests and limits

- `tests/unit/llm-review-gate.test.mjs` drives it with a fake context: verdicts, model selection, fail-closed behavior, other tools skipped.
- `tests/integration/plugins.test.mjs` proves in a real opencode with a fake model that an allowed command runs and a blocked one does not.
- Not verified against the real Qwen model: whether it reliably answers in the one-line format.
