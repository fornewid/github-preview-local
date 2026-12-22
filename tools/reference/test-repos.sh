#!/usr/bin/env bash
# The scratch repositories the tests use, made in <dir>:
#   <dir>/imgrepo            a branch with changed, added and removed images and a text file
#                            (browser-test.mjs; ui-test.mjs's second export, `--base main`)
#   <dir>/ReadMoreTextView   a public repository's branch (ui-test.mjs's first export)
#
#   tools/reference/test-repos.sh <dir>
set -euo pipefail
dir=${1:?usage: test-repos.sh <dir>}
icons=$(cd "$(dirname "$0")/../../src-tauri/icons" && pwd)
mkdir -p "$dir" && dir=$(cd "$dir" && pwd)
# `.ready` is written last: a repository whose making was interrupted is made again.
if [ ! -f "$dir/imgrepo/.git/.ready" ]; then (
  rm -rf "$dir/imgrepo" && mkdir "$dir/imgrepo" && cd "$dir/imgrepo"
  git init -q -b main && git config user.name t && git config user.email t@t
  cp "$icons/32x32.png" logo.png && cp "$icons/128x128.png" old.png
  printf 'line one\nline two\nline three\nline four\nline five\nline six\n' > notes.txt
  git add -A && git commit -q -m base
  git checkout -q -b feature
  cp "$icons/128x128.png" logo.png && git rm -q old.png && cp "$icons/icon.png" new.png
  printf 'line one\nline 2 changed\nline three\nline four\nline five more\nline six\nline seven\n' > notes.txt
  git add -A && git commit -q -m "images and notes"
  touch .git/.ready
) fi
if [ ! -f "$dir/ReadMoreTextView/.git/.ready" ]; then
  rm -rf "$dir/ReadMoreTextView"
  git clone -q https://github.com/webtoon/ReadMoreTextView "$dir/ReadMoreTextView"
  # The branch as the tests were written against it (it may move on, or go).
  commit=872122bd818250e02c3f2c1d1e23e8e1340765e3
  git -C "$dir/ReadMoreTextView" cat-file -e "$commit^{commit}" 2>/dev/null || git -C "$dir/ReadMoreTextView" fetch -q origin "$commit"
  git -C "$dir/ReadMoreTextView" checkout -q -B fix/126-intrinsic-measurements "$commit"
  touch "$dir/ReadMoreTextView/.git/.ready"
fi
