#!/bin/sh
# Only remove the fresh directory created for this command, never the caller's TMPDIR.
set -eu
[ "$#" -gt 0 ] || { echo '用法: sh test/isolated.sh node --test' >&2; exit 2; }
scratch=$(mktemp -d "${TMPDIR:-/tmp}/niuma-check.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
TMPDIR="$scratch" TEMP="$scratch" TMP="$scratch" "$@"
