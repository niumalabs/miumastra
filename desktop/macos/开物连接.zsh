#!/bin/zsh -f
# NIUMA_MANAGED_PRAXIS=1
set -eu
unsetopt XTRACE
base="$HOME/Library/Application Support/牛马罗盘本地版/launcher"
fail() { print -ru2 -- '请先打开本机牛马罗盘，在「个人设置 → Agent 接入」为开物开启长期只读。'; exit 1; }
[[ -f "$base/active-release" && ! -L "$base/active-release" ]] || fail
release="$(<"$base/active-release")"
[[ "$release" =~ '^[0-9]+[.][0-9]+[.][0-9]+-[a-f0-9]{12}$' ]] || fail
program="$base/releases/$release"
entry="$program/workbench/database/praxis-mcp.mjs"
[[ -x "$program/node" && -x "$program/NiumaCredential" && -r "$entry" ]] || fail
exec /usr/bin/env -i HOME="$HOME" PATH=/usr/bin:/bin "$program/node" "$entry"
