#!/bin/bash
# Backwards-compatible command. Use the same verified local bundle everywhere.
set -euo pipefail
export NIUMA_LOCAL_RELEASE=1
exec bash "$(dirname "$0")/build-rc.sh" "$@"
