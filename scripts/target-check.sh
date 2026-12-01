#!/usr/bin/env bash
# Checks a deployed machine after SETUP.md: run it in Git Bash and bring the output back. It changes
# no configuration and writes nothing to a database; the model checks create opencode sessions.
#
# Usage: scripts/target-check.sh [provider/model]
#
# Without an argument the model checks use opencode's configured default model. A query command that
# is not installed is skipped. Error text is printed as the tools report it, which can include host
# and user names: read it before passing it on.
set -u
MODEL="${1:-}"
FAILS=0
ok() { echo "  OK    $*"; }
bad() { echo "  FAIL  $*"; FAILS=$((FAILS + 1)); }
skip() { echo "  SKIP  $*"; }
show() { printf '%s\n' "$1" | head -n 15 | sed 's/^/        /'; }
limit() { if command -v timeout >/dev/null 2>&1; then timeout 180 "$@"; else "$@"; fi; }

echo "== opencode"
if ! command -v opencode >/dev/null 2>&1; then
  bad "opencode is not on PATH"
  echo; echo "CHECK FAILED (1 problem)"; exit 1
fi
version=$(opencode --version 2>&1)
case "$version" in *v2.*|2.*) ok "$version" ;; *) bad "not opencode v2: $version" ;; esac

config_dir=$(opencode debug paths 2>/dev/null | awk '/^config/ {print $2}')
if [ -n "$config_dir" ] && [ -f "$config_dir/system-prompt.txt" ]; then
  ok "system-prompt.txt is in $config_dir"
  # The first line of the installed prompt has no characters that JSON escapes.
  first_line=$(head -n 1 "$config_dir/system-prompt.txt" | tr -d '\r')
  if opencode debug agents 2>/dev/null | grep -qF -- "$first_line"; then ok "opencode debug agents shows it"; else bad "opencode debug agents does not show the installed prompt (SETUP.md step 2)"; fi
else
  bad "no system-prompt.txt in the config directory '${config_dir}' (SETUP.md step 2)"
fi

echo "== MCP servers"
if out=$(opencode mcp list 2>&1); then ok "opencode mcp list (read it: each enabled server should be connected)"; else bad "opencode mcp list failed"; fi
show "$out"

echo "== query commands"
# name, expected substring of the output (empty: any output), the query, then the command's arguments
query() {
  name=$1; expected=$2; input=$3; shift 3
  if ! command -v "$name" >/dev/null 2>&1; then skip "$name is not installed"; return; fi
  if out=$(printf '%s\n' "$input" | limit "$name" "$@" 2>&1) && { [ -z "$expected" ] || printf '%s' "$out" | grep -qF -- "$expected"; }; then
    ok "$name"
  else
    bad "$name"
  fi
  show "$out"
}
# Non-ASCII text has to survive the shell, the command and the database unchanged.
query opencode-oracle-query "中文" "SELECT '中文' AS text FROM dual"
query opencode-mysql-query "中文" "SELECT '中文' AS text"
query opencode-loki-query "" "" --labels --since 24h
query opencode-redis-query "" "DBSIZE"

echo "== model (slow: two real requests)"
run() { if [ -n "$MODEL" ]; then limit opencode run --model "$MODEL" "$1" </dev/null 2>&1; else limit opencode run "$1" </dev/null 2>&1; fi; }
if out=$(run "Reply with the single word: pong") && printf '%s' "$out" | grep -qi pong; then ok "the model answers"; else bad "no answer from the model"; fi
show "$out"
# A tool call is what a model server with the wrong tool-call parser gets wrong.
marker="target-check-$$"
if out=$(run "Run this exact command with the shell tool and report its output: echo $marker-\$((6*7))") && printf '%s' "$out" | grep -qF "$marker-42"; then ok "the model calls the shell tool"; else bad "the shell tool call did not produce $marker-42"; fi
show "$out"

echo
if [ "$FAILS" -eq 0 ]; then echo "CHECK PASSED"; else echo "CHECK FAILED ($FAILS problem(s))"; exit 1; fi
