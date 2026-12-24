#!/usr/bin/env bash
# A WHOLE SITE ACROSS TWO NODES, for a freenet version: <old tree> published to fx, then <new tree> over it; after each,
# fy must serve that version and every piece of it.
#   tools/cloud/publish-check.sh <freenet binary> <old built tree> <new built tree>     (OUT: where logs go)
# In a namespace of its own, as freenet-check.sh.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
: "${CW_HOME:?source env.sh first}"
export FREENET=${1:?the freenet binary} OLD_TREE=${2:?the old tree} NEW_TREE=${3:?the new tree} here
export OUT=${OUT:-$CW_HOME/runs/publish-$(basename "$(dirname "$FREENET")")-$(date -u +%m%d-%H%M%S)}; mkdir -p "$OUT/nodes"
export NODES="fx fy" PRIVATE_NODES=$OUT/nodes
checks() {
  python3 -I -c 'import fcntl, socket, struct
s = socket.socket(); fcntl.ioctl(s, 0x8914, struct.pack("16sH14x", b"lo", 0x1 | 0x40))'   # lo up
  mount -t tmpfs none /tmp   # (the publish lock is per machine: these nodes are this check's alone)
  # (A publish writes its tree's identity-history: each tree seen through a layer of this check's own, left as it was.)
  for tree in "$OLD_TREE" "$NEW_TREE"; do
    l=/tmp/$(basename "$tree"); mkdir -p "$l/up" "$l/work"
    mount -t overlay overlay -o "lowerdir=$tree,upperdir=$l/up,workdir=$l/work" "$tree" || exit 1
  done
  "$here/nodes.sh" start || exit 1
  sleep 15
  export PUBLISH_KEY_SEED=$(cat "$PRIVATE_NODES/site-seed")
  v() { curl -sf -m 60 "http://127.0.0.1:$1/v1/contract/web/$SITE/manifest.json" | sha256sum | cut -c1-12; }
  good=1
  for tree in "$OLD_TREE" "$NEW_TREE"; do
    name=$(basename "$tree"); t=$(date +%s)
    said=$(PUB_LOG=$OUT/pub-$name.log "$here/../release-probes/publish-to.sh" "$tree" 17691); echo "$name: $said ($(($(date +%s) - t)) s)"
    export SITE=${SITE:-$(grep -oE 'SITE [A-Za-z0-9]+' <<< "$said" | tail -1 | cut -d' ' -f2)}
    [[ "$said" == *PUBLISH=0* ]] || { good=0; break; }
    want=$(v 17691); t=$(date +%s); got=
    while [ $(($(date +%s) - t)) -lt 180 ]; do got=$(v 17692); [ "$got" = "$want" ] && break; sleep 2; done
    if [ "$got" = "$want" ]; then echo "$name: fy serves $want after $(($(date +%s) - t)) s"; else echo "$name: fy STILL SERVES $got, not $want, after 180 s"; good=0; fi
    "$here/../previous-site.sh" "http://127.0.0.1:17691/v1/contract/web/$SITE" "$OUT/site-$name" > /dev/null || { echo "$name: fx does not serve every entry"; good=0; continue; }
    python3 -I -c 'import glob, json, sys
print("\n".join(sorted({p["address"] for f in glob.glob(sys.argv[1] + "/p/*.json") for p in json.load(open(f))["pieces"]})))' "$OUT/site-$name" > "$OUT/pieces-$name"
    for port in 17691 17692; do
      xargs -P 8 -I{} curl -s -o /dev/null -m 60 -w '%{http_code} {}\n' "http://127.0.0.1:$port/v1/contract/web/{}/piece" < "$OUT/pieces-$name" > "$OUT/fetched-$name-$port"
      ok=$(grep -c '^200' "$OUT/fetched-$name-$port"); all=$(wc -l < "$OUT/pieces-$name")
      echo "$name: pieces served by $port: $ok of $all"; [ "$ok" = "$all" ] || good=0
    done
  done
  unset PUBLISH_KEY_SEED
  "$here/nodes.sh" stop
  [ $good = 1 ] && echo "RESULT PASS" || echo "RESULT FAIL"
}
export -f checks
unshare -nm bash -c checks 2>&1 | tee "$OUT/result"
