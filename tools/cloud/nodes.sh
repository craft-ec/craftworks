#!/usr/bin/env bash
# THE FOUR PRIVATE TEST NODES fx/fy/fz/fw (tools/cloud/README.md §2): fx the gateway, the others joined to it alone.
#   tools/cloud/nodes.sh start | stop | status | wipe
# Each node: its own HOME, data, config and log dirs under PRIVATE_NODES (default $CW_HOME/nodes) and its PID in
# <node>/pid; stopped by that PID only, and only while it is still that node's process.
# THE GATEWAY's KEYPAIR is made HERE, before fx starts (freenet 0.2.146, src/config/secret.rs `SecretArgs::build`: a
# path given by --transport-keypair is READ and a missing file is an error; without the flag the node makes its own
# but writes no public key file, and fy/fz/fw need one). Its format (src/transport/crypto.rs): the 32 raw X25519
# bytes as hex, in each of the two files, whatever their .pem names say.
set -euo pipefail
CW_HOME=${CW_HOME:-$HOME/cw}; FREENET=${FREENET:-$HOME/.cargo/bin/freenet}
ROOT=${PRIVATE_NODES:-$CW_HOME/nodes}
NODES=${NODES:-"fx fy fz fw"}   # (NODES="fx fy": a network of two)
k() { case $1 in fx) echo 1 ;; fy) echo 2 ;; fz) echo 3 ;; fw) echo 4 ;; esac; }
ws() { echo "1769$(k "$1")"; }
net() { echo "3769$(k "$1")"; }
# The PID, when its process is still THIS node (a PID used again by something else is never signalled).
alive() {
  local pid; pid=$(cat "$ROOT/$1/pid" 2> /dev/null) || return 1
  [ -n "$pid" ] && ps -ww -o command= -p "$pid" 2> /dev/null | grep -qF -- "--data-dir $ROOT/$1/data" && echo "$pid"
}
answers() { curl -s -o /dev/null -m 5 --noproxy '*' "http://127.0.0.1:$(ws "$1")/"; }

gateway_key() {
  local d=$ROOT/fx/keys; [ -s "$d/gw_private_key.pem" ] && [ -s "$d/gw_public_key.pem" ] && return
  mkdir -p "$d"
  # (The raw key is the last 32 bytes of either DER form.)
  (umask 077; openssl genpkey -algorithm X25519 -outform DER -out "$d/key.der")
  (umask 077; tail -c 32 "$d/key.der" | od -An -v -tx1 | tr -d ' \n' > "$d/gw_private_key.pem")
  openssl pkey -inform DER -in "$d/key.der" -pubout -outform DER | tail -c 32 | od -An -v -tx1 | tr -d ' \n' > "$d/gw_public_key.pem"
  rm -f "$d/key.der"
  [ "$(wc -c < "$d/gw_private_key.pem" | tr -d ' ')" = 64 ] && [ "$(wc -c < "$d/gw_public_key.pem" | tr -d ' ')" = 64 ] || { echo "the gateway's keypair was not made" >&2; exit 1; }
}

start_one() {
  local n=$1 N=$ROOT/$1 pid; shift
  if pid=$(alive "$n"); then echo "$n: already up, pid $pid"; return; fi
  # (A MIXED NETWORK, as the real one is: FREENET_fy=<binary> for one node, FREENET for the rest.)
  local own_bin=FREENET_$n; local bin=${!own_bin:-$FREENET}
  if answers "$n"; then echo "$n: something else already answers on $(ws "$n")" >&2; exit 1; fi
  mkdir -p "$N/home" "$N/data" "$N/config" "$N/log"
  if [ "$n" != fx ]; then
    printf '[[gateways]]\naddress = { host_address = "127.0.0.1:%s" }\npublic_key = "%s"\n' "$(net fx)" "$ROOT/fx/keys/gw_public_key.pem" > "$N/config/gateways.toml"
  fi
  # (--ws-api-address, --network-address: freenet's own defaults are IPv6 sockets, which a box without IPv6 refuses —
  # 12-23, os error 97; on loopback nothing outside this machine reaches a test node.)
  # (Telemetry off: a private test node reports to nobody, and a cloud box's network refuses it on every batch.)
  # (setsid where there is one: the node in a session of its own, so the end of the shell that started it is not its end.)
  local own; own=$(command -v setsid || true)
  HOME="$N/home" FREENET_TELEMETRY_ENABLED=false nohup $own "$bin" network --ws-api-address 127.0.0.1 --ws-api-port "$(ws "$n")" --network-address 127.0.0.1 --network-port "$(net "$n")" \
    --public-network-address 127.0.0.1 --public-network-port "$(net "$n")" --skip-load-from-network \
    --data-dir "$N/data" --config-dir "$N/config" --log-dir "$N/log" --disable-auto-update \
    --hosting-mem-share 1.0 --max-hosting-storage 4294967296 "$@" > "$N/stdout.log" 2>&1 < /dev/null &
  echo $! > "$N/pid"
  for _ in $(seq 1 90); do
    sleep 1   # (first: just forked, the PID is still this shell's copy, not the node)
    alive "$n" > /dev/null || { echo "$n: exited as it started:" >&2; tail -5 "$N/stdout.log" >&2; exit 1; }
    answers "$n" && { echo "$n: up, $("$bin" --version | awk 'NR == 1 { print $3 }'), pid $(cat "$N/pid"), ws $(ws "$n"), network $(net "$n")"; return; }
  done
  echo "$n: not answering on $(ws "$n") after 90 s" >&2; exit 1
}

stop_one() {
  local n=$1 pid; pid=$(alive "$n") || { echo "$n: not running"; rm -f "$ROOT/$n/pid"; return; }
  kill "$pid"
  for _ in $(seq 1 30); do alive "$n" > /dev/null || break; sleep 1; done
  if alive "$n" > /dev/null; then echo "$n: still up 30 s after TERM, killed"; kill -9 "$pid"; fi
  echo "$n: stopped (pid $pid)"; rm -f "$ROOT/$n/pid"
}

case ${1:-} in
  start)
    "$FREENET" --version | awk 'NR == 1'
    gateway_key
    # THE SITE's KEY on these nodes: a seed of their own, made once (README §2, "The site").
    [ -s "$ROOT/site-seed" ] || (umask 077; openssl rand -hex 32 > "$ROOT/site-seed")
    start_one fx --is-gateway --transport-keypair "$ROOT/fx/keys/gw_private_key.pem"
    for n in $NODES; do [ "$n" = fx ] || start_one "$n"; done ;;
  stop) for n in fw fz fy fx; do case " $NODES " in *" $n "*) stop_one "$n" ;; esac; done ;;
  status) for n in $NODES; do if pid=$(alive "$n"); then echo "$n: pid $pid, ws $(ws "$n") $(answers "$n" && echo answers || echo silent)"; else echo "$n: not running"; fi; done ;;
  wipe) # (Every account and site on them gone: fresh nodes at the next start, to be provisioned again.)
    for n in $NODES; do alive "$n" > /dev/null && { echo "$n is running: stop first" >&2; exit 1; }; done
    for n in $NODES; do rm -rf "${ROOT:?}/$n"; done; rm -f "$ROOT/site-seed"; echo "wiped $ROOT" ;;
  *) echo "usage: nodes.sh start | stop | status | wipe" >&2; exit 2 ;;
esac
