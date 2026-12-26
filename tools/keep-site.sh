#!/usr/bin/env bash
# KEEP THE LIVE SITE ON THE NODE THAT SERVES IT: every piece of the version served now, read once. A freenet node since
# 0.2.175 keeps at most 8,192 contracts nobody subscribes to and lets go first those read least; a node with Craftworks open
# on it reads the app's pieces itself (packages/keep.js), but the publishing node runs no page. Run it every six hours
# (a systemd timer or cron); reading only, nothing put. THE LOADER's SITE with it (12-26: four full 1.0.0 nodes had every
# piece and no loader 25 minutes after a start: the app opened nowhere, and nothing rebuilds that one contract).
#   tools/keep-site.sh <site http base: http://127.0.0.1:<port>/v1/contract/web/<site>>
# Exits 1 when a package has fewer pieces there than rebuild it, or the loader is not there.
set -euo pipefail
base=${1%/}; web=${base%/*}
dir=$(mktemp -d); trap 'rm -rf "$dir"' EXIT
loader=$(curl -sf -m 120 "$base/boot.js" | sed -n 's/^const LOADER_SITE = "\([A-Za-z0-9]*\)";$/\1/p') || true
[ -n "$loader" ] || { echo "keep-site: the site's boot.js names no loader" >&2; exit 1; }
said=$(curl -s -o /dev/null -w "%{http_code}" -m 90 "$web/$loader/loader.js") || true
echo "keep-site: the loader's site $loader $([ "$said" = 200 ] && echo there || echo "NOT there ($said)")"
"$(cd "$(dirname "$0")" && pwd)/previous-site.sh" "$base" "$dir/site" > /dev/null
python3 -I - "$dir/site" > "$dir/pieces" <<'PY'
import glob, json, sys
for f in sorted(glob.glob(sys.argv[1] + "/p/*.json")):
    j = json.load(open(f))
    for p in j["pieces"]: print(j["sha256"][:16], j["k"], p["address"])
PY
# Eight at a time: a piece not here any more is fetched from the network by its read.
xargs -P 8 -L 1 sh -c 'printf "%s %s %s\n" "$2" "$3" "$(curl -s -o /dev/null -w "%{http_code}" -m 90 "$1/$4/piece")"' sh "$web" < "$dir/pieces" > "$dir/said"
awk '{ all++; k[$1] = $2; if ($3 == 200) { got++; n[$1]++ } }
  END { for (s in k) if (n[s] < k[s]) { bad++; print "keep-site: " s " has " n[s] + 0 " of the " k[s] " pieces it needs" }
        print "keep-site: " got + 0 " of " all " pieces there, " length(k) " packages"; exit bad > 0 }' "$dir/said"
[ "$said" = 200 ]
