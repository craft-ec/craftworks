#!/usr/bin/env bash
# KEEP THE LIVE SITE ON THE NODE THAT SERVES IT: every piece of the version served now, read once. A freenet node since
# 0.2.175 keeps at most 8,192 contracts nobody subscribes to and lets go first those read least; a node with Craftworks open
# on it reads the app's pieces itself (packages/keep.js), but the publishing node runs no page. Run it every six hours
# (a systemd timer or cron); reading only, nothing put. THE LOADER's SITE with it (12-26: four full 1.0.0 nodes had every
# piece and no loader 25 minutes after a start: the app opened nowhere, and nothing rebuilds that one contract).
# WITHIN 8 MINUTES OF A START: TEN READS (the second argument; about 30 s). What a node keeps is weighed by its reads, and it
# begins to let go in the 8th minute. 12-26, four 1.0.0 nodes with 100,000 more items each, 100 min after ONE reading: one read
# and the loader was on none; four, and 218 of 1,718 pieces were gone from the node that read them; ten or thirty, none.
# "list" in place of the reads: only the contracts' addresses, one a line (the site, the loader's site, every piece), for
# tools/node-io's `hold`, which FOLLOWS them: 1.0.0 lets go of what nobody follows from its first minutes on, not from the 8th.
#   tools/keep-site.sh <site http base: http://127.0.0.1:<port>/v1/contract/web/<site>> [reads, 1 when left out | list]
# Exits 1 when a package has fewer pieces there than rebuild it, or the loader is not there.
set -euo pipefail
base=${1%/}; web=${base%/*}; reads=${2:-1}
[ "$reads" = list ] || [[ $reads =~ ^[1-9][0-9]*$ ]] || { echo "keep-site: the number of reads must be 1 or more, not $reads" >&2; exit 1; }
dir=$(mktemp -d); trap 'rm -rf "$dir"' EXIT
loader=$(curl -sf -m 120 "$base/boot.js" | sed -n 's/^const LOADER_SITE = "\([A-Za-z0-9]*\)";$/\1/p') || true
[ -n "$loader" ] || { echo "keep-site: the site's boot.js names no loader" >&2; exit 1; }
"$(cd "$(dirname "$0")" && pwd)/previous-site.sh" "$base" "$dir/site" > /dev/null
python3 -I - "$dir/site" > "$dir/pieces" <<'PY'
import glob, json, sys
for f in sorted(glob.glob(sys.argv[1] + "/p/*.json")):
    j = json.load(open(f))
    for p in j["pieces"]: print(j["sha256"][:16], j["k"], p["address"])
PY
if [ "$reads" = list ]; then echo "${base##*/}"; echo "$loader"; cut -d' ' -f3 "$dir/pieces" | sort -u; exit; fi
# Eight at a time: a piece not here any more is fetched from the network by its read. The last read is the one reported.
for ((i = 0; i < reads; i++)); do
  curl -s -o /dev/null -m 90 "$base/boot.js" || true
  said=$(curl -s -o /dev/null -w "%{http_code}" -m 90 "$web/$loader/loader.js") || true
  xargs -P 8 -L 1 sh -c 'printf "%s %s %s\n" "$2" "$3" "$(curl -s -o /dev/null -w "%{http_code}" -m 90 "$1/$4/piece")"' sh "$web" < "$dir/pieces" > "$dir/said"
done
echo "keep-site: the loader's site $loader $([ "$said" = 200 ] && echo there || echo "NOT there ($said)")"
awk '{ all++; k[$1] = $2; if ($3 == 200) { got++; n[$1]++ } }
  END { for (s in k) if (n[s] < k[s]) { bad++; print "keep-site: " s " has " n[s] + 0 " of the " k[s] " pieces it needs" }
        print "keep-site: " got + 0 " of " all " pieces there, " length(k) " packages"; exit bad > 0 }' "$dir/said"
[ "$said" = 200 ]
