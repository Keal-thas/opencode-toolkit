#!/usr/bin/env bash
# Mirrors upstream's English opencode docs (anomalyco/opencode, dev branch,
# services/site/src/docs/content/, subdirectories included) into
# docs/opencode-docs-reference/, replacing what is there. Committed to git on
# purpose: the actual target machine has no internet access at all, so this
# travels with the repo in the zip transfer, and whoever is deploying or
# troubleshooting there can read the real docs instead of opencode.ai/docs.
#
# The directory IS listed in .gitignore, but that's only to keep
# ripgrep-based tools (grep/glob, in both Claude Code and opencode) from
# sweeping these long pages into unrelated broad searches - it does not
# untrack anything already committed. A page this script adds for the first
# time needs `git add -f`, since gitignored paths don't show up as untracked
# automatically.
#
# The locale subdirectories (ar/, de/, zh-cn/, ...) are skipped on purpose.
#
# Usage: ./docs/fetch-opencode-docs.sh
# Needs: curl, python3 (both already assumed elsewhere in this repo).

set -euo pipefail

REPO="anomalyco/opencode"
BRANCH="dev"
DOC_PATH="services/site/src/docs/content"
OUT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/opencode-docs-reference"

tree_url="https://api.github.com/repos/${REPO}/git/trees/${BRANCH}:${DOC_PATH}?recursive=1"
pages=$(curl -sf "$tree_url" | python3 -c "
import json, re, sys
tree = json.load(sys.stdin)
if tree.get('truncated'):
    sys.exit('GitHub truncated the file listing')
for item in tree['tree']:
    path = item['path']
    if item['type'] == 'blob' and path.endswith('.mdx') and not re.match(r'([a-z]{2}(-[a-z]{2})?|zht)/', path):
        print(path)
")

# Fetch into a scratch directory first, so a failure halfway leaves the old mirror intact.
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

count=0
while IFS= read -r page; do
  [[ -z "$page" ]] && continue
  mkdir -p "$tmp_dir/$(dirname "$page")"
  curl -sf "https://raw.githubusercontent.com/${REPO}/${BRANCH}/${DOC_PATH}/${page}" -o "$tmp_dir/$page"
  echo "[fetched] $page"
  count=$((count + 1))
done <<< "$pages"

[[ "$count" -gt 0 ]] || { echo "no pages found" >&2; exit 1; }

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"
cp -R "$tmp_dir/." "$OUT_DIR/"

echo "Done: $count files into $OUT_DIR"
