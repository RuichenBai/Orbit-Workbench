#!/bin/bash
set -eu
die() {
  printf '%s\n' "$1" >&2
  if [[ -t 0 && $# -eq 2 ]]; then read -r -p '按回车关闭…' _ || true; fi
  exit 1
}
if (( $# > 1 )) || [[ $# == 1 && $1 != 'orbit-codex://open' && $1 != 'orbit-codex://open/' ]]; then
  die '只接受固定的 Codex 启动入口。'
fi
(( EUID != 0 )) || die '请用自己的普通 Linux 账号运行 Codex。' pause
launcher=$(readlink -f -- "${BASH_SOURCE[0]}")
prefix=$(dirname -- "$(dirname -- "$launcher")")
cd -- "$prefix/workspace/agents/codex" || die '当前用户无法访问 Codex 工作目录。' pause
command -v codex >/dev/null || die '请用当前账号安装 Codex CLI，让终端能够找到 codex，然后重新打开。' pause
exec codex
