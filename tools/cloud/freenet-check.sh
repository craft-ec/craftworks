#!/usr/bin/env bash
# A FREENET VERSION's CHECK, apart from the app: do writes reach the other node, on fresh private nodes of their own?
#   tools/cloud/freenet-check.sh <freenet binary> [client pieces, default 90]     (OUT: where logs go)
# 1. a DELEGATE's writes with no page carrying them (freenet #6409): read by its own node's client, by the other node,
#    and by the other node alone with the maker stopped; 2. a CLIENT's writes, both ways between the two nodes.
# (A mixed pair: FREENET_fy=<another binary>.)
# Two nodes (fx, fy) in a network and mount namespace of their own (Linux, root), so versions run side by side.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; tree="$(cd "$here/../.." && pwd)"
: "${CW_HOME:?source env.sh first}"
export FREENET=${1:?the freenet binary}; COUNT=${2:-90}
export OUT=${OUT:-$CW_HOME/runs/freenet-$(basename "$(dirname "$FREENET")")-$(date -u +%m%d-%H%M%S)}; mkdir -p "$OUT/nodes"
export NODES="fx fy" PRIVATE_NODES=$OUT/nodes here COUNT
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-$CW_HOME/target-check}
(cd "$tree/tools/cloud/put-delegate" && cargo build -q --release --target wasm32-unknown-unknown) || exit 1
(cd "$tree/tools/node-io" && cargo build -q --release --example propagation) || exit 1
export P=$CARGO_TARGET_DIR/release/examples/propagation D=$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/put_delegate.wasm
cd "$tree"
checks() {
  python3 -I -c 'import fcntl, socket, struct
s = socket.socket(); fcntl.ioctl(s, 0x8914, struct.pack("16sH14x", b"lo", 0x1 | 0x40))'   # lo up
  ws() { echo "ws://127.0.0.1:1769$1/v1/contract/command?encodingProtocol=native"; }
  "$here/nodes.sh" start || exit 1
  sleep 15   # (joined)
  echo "== a delegate's writes, made on fy"; "$P" delegate "$D" "$(ws 2)" "$(ws 1)" "$OUT/delegate.ids"
  echo "== a delegate's writes it then follows, made on fy"; "$P" follow "$D" "$(ws 2)" "$(ws 1)" "$OUT/follow.ids"
  # (Followed ones nobody has asked fx for, read after fy started again: a subscription is freenet's to keep.)
  echo "== a delegate's writes it follows, fy then restarted"
  "$P" followed "$D" "$(ws 2)" "$OUT/followed.ids" 12; NODES=fy "$here/nodes.sh" stop; NODES="fx fy" "$here/nodes.sh" start; sleep 20
  "$P" read "$(ws 1)" "$OUT/followed.ids"
  echo "== a client's writes, made on fx";   "$P" client "$COUNT" "$(ws 1)" "$(ws 2)" "$OUT/client-fx.ids"
  echo "== a client's writes, made on fy";   "$P" client "$COUNT" "$(ws 2)" "$(ws 1)" "$OUT/client-fy.ids"
  # (New ones nobody has asked fx for: what it holds with fy stopped was SENT to it.)
  echo "== a delegate's writes nobody asked for, fy then stopped"
  "$P" unasked "$D" "$(ws 2)" "$OUT/unasked.ids" 12; sleep 30
  NODES=fy "$here/nodes.sh" stop; "$P" read "$(ws 1)" "$OUT/unasked.ids"
  NODES=fx "$here/nodes.sh" stop
}
export -f checks
unshare -nm bash -c checks 2>&1 | tee "$OUT/result"
