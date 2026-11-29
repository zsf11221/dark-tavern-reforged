#!/bin/sh
set -eu
commit=b4d57c55abf4a40cf8fdf8d895f4cc7228949d86
tree_blob=74a73121c75fdc892786f02be80b2665d035fe1c
mkdir -p test-cache
test_cache="$(mktemp test-cache/original.XXXXXX)"
trap 'rm -f "$test_cache"' EXIT
curl --fail --location --silent --show-error "https://raw.githubusercontent.com/zsf11221/pixel-dungeon-shooter/$commit/index.html" --output "$test_cache"
test "$(git hash-object "$test_cache")" = "$tree_blob"
mv "$test_cache" test-cache/original.html
