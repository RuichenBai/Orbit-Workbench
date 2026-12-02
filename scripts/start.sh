#!/usr/bin/env sh
set -eu
ORBIT_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ORBIT_ROOT"
umask 077
command -v node >/dev/null 2>&1 || { echo '需要 Node.js 24 或更新版本。' >&2; exit 1; }
exec node server.mjs
