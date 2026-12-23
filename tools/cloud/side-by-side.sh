#!/usr/bin/env bash
# PROBES AT THE SAME TIME, each on its OWN four nodes (Linux only, as root):
#   tools/cloud/side-by-side.sh <probe> [probe …]        (OUT: where logs go; default $CW_HOME/runs/<time>)
# The provisioned nodes (README §2: started, published to, background allowed) are stopped and copied once per probe;
# each copy runs in a network and mount namespace of its own, so the ports and paths are the same in every one and no
# probe meets another's accounts or load. For a change being worked on. A release still runs the whole chain on one set
# of nodes (`release-probes/run.sh`): k68-erase has failed only on nodes the earlier probes had loaded.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
: "${PRIVATE_NODES:?source env.sh first}" "${SITE:?the nodes site address}"
[ $# -gt 0 ] || { echo "usage: side-by-side.sh <probe> …" >&2; exit 2; }
export OUT=${OUT:-$CW_HOME/runs/$(date -u +%m%d-%H%M%S)}; mkdir -p "$OUT"
"$here/nodes.sh" stop > /dev/null
one() { # (inside its namespaces) <probe> <its copy of the nodes>
  python3 -I -c 'import fcntl, socket, struct
s = socket.socket(); fcntl.ioctl(s, 0x8914, struct.pack("16sH14x", b"lo", 0x1 | 0x40))'   # lo up (SIOCSIFFLAGS)
  mount --bind "$2" "$PRIVATE_NODES" || exit 1
  "$here/nodes.sh" start > "$OUT/$1.nodes" 2>&1 || { echo "$1: its nodes did not start: $(tail -1 "$OUT/$1.nodes")"; exit 1; }
  "$here/../release-probes/run.sh" "$1" | grep -v '^PROBES:'
  "$here/nodes.sh" stop >> "$OUT/$1.nodes" 2>&1
}
export -f one; export here
t0=$(date +%s); pids=()
for p in "$@"; do
  set_dir=$OUT/$p.set; cp -r "$PRIVATE_NODES" "$set_dir"
  unshare -nm bash -c 'one "$1" "$2"' _ "$p" "$set_dir" > "$OUT/$p.result" 2>&1 &
  pids+=($!)
done
wait "${pids[@]}"
cat "$OUT"/*.result
passed=$(cat "$OUT"/*.result | grep -c 'RESULT PASS')
echo "$passed of $# passed in $(($(date +%s) - t0)) s (logs in $OUT)"
[ "$passed" = $# ]
