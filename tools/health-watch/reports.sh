#!/usr/bin/env bash
# WHAT PEOPLE REPORTED, on the live network: read, worked on and closed from here (README.md). Through B, under the one
# shared lock, as check-live.sh. It needs the support key (HEALTH_KEY, else ~/.config/craftworks/health.key).
#   tools/health-watch/reports.sh list | show <problem> | set <problem> looking|fixed|closed … | note … | join …
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
(cd "$here" && cargo build -q --release --bin reports)
TOOL=reports exec "$here/check-live.sh" "$@"
