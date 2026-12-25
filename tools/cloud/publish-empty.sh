#!/usr/bin/env bash
# A WHOLE RELEASE TO AN EMPTY NODE, several times over: each time fresh nodes, <built tree> published to fx, and every
# piece must be taken and served.
#   tools/cloud/publish-empty.sh <freenet binary> <built tree> [times, 3]     (OUT: where logs go; NODES: "fx fy fz fw")
# STALL=<seconds>: the other nodes stand still that long, 3 s into the pieces (12-25: 75 s of it and the publisher sent
# every piece again on top of what the node still had queued; 0.2.180 refused them: 5 minutes, and 5 of 1,527 lost).
# In a namespace of its own, as publish-check.sh, so two can run side by side.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
: "${CW_HOME:?source env.sh first}"
export FREENET=${1:?the freenet binary} TREE=${2:?the built tree} TIMES=${3:-3} STALL=${STALL:-0} here
export OUT=${OUT:-$CW_HOME/runs/publish-empty-$(basename "$FREENET")-$(date -u +%m%d-%H%M%S)}; mkdir -p "$OUT/nodes"
export NODES=${NODES:-"fx fy fz fw"} PRIVATE_NODES=$OUT/nodes
unset SITE   # (each time a site of its own: the nodes' seed is made afresh)
stall() {
  local pids=() n
  for n in $NODES; do [ "$n" = fx ] || pids+=("$(cat "$PRIVATE_NODES/$n/pid")"); done
  until grep -qs "^already up" /tmp/tmp.*/pub.log; do sleep 0.2; done
  sleep 3; kill -STOP "${pids[@]}"; sleep "$STALL"; kill -CONT "${pids[@]}"
}
checks() {
  python3 -I -c 'import fcntl, socket, struct
s = socket.socket(); fcntl.ioctl(s, 0x8914, struct.pack("16sH14x", b"lo", 0x1 | 0x40))'   # lo up
  mount -t tmpfs none /tmp   # (the publish lock is per machine: these nodes are this check's alone)
  l=/tmp/layer; mkdir -p $l/up $l/work   # (a publish writes its tree's identity-history: a layer of this check's own)
  mount -t overlay overlay -o "lowerdir=$TREE,upperdir=$l/up,workdir=$l/work" "$TREE" || exit 1
  export IDENTITY_ARCHIVE=/tmp/no-archive; mkdir -p $IDENTITY_ARCHIVE
  good=1
  for i in $(seq "$TIMES"); do
    rm -rf /tmp/tmp.*   # (publish-to.sh's own folder of the time before)
    "$here/nodes.sh" start > "$OUT/start-$i.log" 2>&1 || { cat "$OUT/start-$i.log"; good=0; break; }
    sleep 5
    [ "$STALL" = 0 ] || { stall & }
    said=$(PUB_LOG=$OUT/pub-$i.log PUBLISH_KEY_SEED=$(cat "$PRIVATE_NODES/site-seed") "$here/../release-probes/publish-to.sh" "$TREE" 17691)
    wait
    took=$(grep -E '^pieces: [0-9]+ of [0-9]+ accepted' "$OUT/pub-$i.log")
    echo "$i: ${took:-no pieces line}; $(grep -cE 'not taken|unanswered 60 s' "$OUT/pub-$i.log") more tries; $(grep -o 'PUBLISH=[0-9]*' <<< "$said")"
    n=$(sed -nE 's/^pieces: ([0-9]+) of ([0-9]+) accepted.*/\1/p' <<< "$took"); all=$(sed -nE 's/^pieces: ([0-9]+) of ([0-9]+) accepted.*/\2/p' <<< "$took")
    [[ "$said" == *PUBLISH=0* ]] && [ -n "$all" ] && [ "$n" = "$all" ] && grep -q "^pieces: all $all accepted ones served" "$OUT/pub-$i.log" || good=0
    "$here/nodes.sh" stop > /dev/null; "$here/nodes.sh" wipe > /dev/null
  done
  [ $good = 1 ] && echo "RESULT PASS" || echo "RESULT FAIL"
}
export -f checks stall
unshare -nm bash -c checks 2>&1 | tee "$OUT/result"
