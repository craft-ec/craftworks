#!/usr/bin/env bash
# THE RELEASE PROBES on the private nodes fx/fy/fz (17691/17692/17693): every state that writes, on the candidate
# (decided 10-29: tested on the nodes, not an offline harness). Run with the candidate published to fx and fy.
#   MLS_OLD=<built v446 tree> PARKED_OLD=<built tree of the build before> NODE_LOGS="fx=<dir> fy=<dir> fz=<dir>" tools/release-probes/run.sh [probe …]
# k93-newest-member: MLS_OLD (a build that cannot say whom it holds) and PARKED_OLD (the build before, which lists them)
# are its two earlier builds; this tree the release over them — its identity build must differ from PARKED_OLD's.
# Every run keeps each page's WHOLE trace and the nodes' logs for its window in <OUT>/<probe>-trace/ — read, never re-run.
# k86-mls publishes MLS_OLD then this tree to fx, and the candidate again after it. Every probe page waits until it runs
# the build its node serves. Before a run: the nodes propagate (a publish via fx reached fy and fz in 34 s after a
# restart; nodes up for days had stopped — 10-28).
# A probe with no RESULT line FAILED (a crash, a stall, a probe gone): the verdict is per declared probe, never a tally.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; tree="$(cd "$here/../.." && pwd)"
CHROME=${CHROME:-$(ls -d ~/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell | tail -1)}; export CHROME
OUT=${OUT:-${TMPDIR:-/tmp}/craftworks-probes}; mkdir -p "$OUT"
ALL="k86-reg k85-two k85-node k87-rot k87-resume k87-three remove-control-bk k88-join-kick k68-erase k92-react k90-kick-closed k91-parked k93-newest-member k94-keys-late k86-mls"
PROBES=${*:-$ALL}
pass=0; fail=0
for p in $PROBES; do
  [ -f "$here/$p.mjs" ] || { echo "$p: NO SUCH PROBE"; fail=$((fail + 1)); continue; }
  for port in 17691 17692 17693 17694; do perl -e 'alarm 120; exec @ARGV' node "$here/logout.mjs" "$port" > /dev/null 2>&1; done
  t0=$(date +%s); since=$(date -u +%FT%T)
  if [ "$p" = k91-parked ]; then
    # (OLD: a built tree whose identity build lists its accounts — the release before; k91 ends on this tree.)
    [ -n "${PARKED_OLD:-}" ] || { echo "$p: FAIL (PARKED_OLD — a built tree of the build before — not given)"; fail=$((fail + 1)); continue; }
    OLD="$PARKED_OLD" NEW="$tree" perl -e 'alarm 3600; exec @ARGV' node "$here/$p.mjs" "r$(printf %05d $RANDOM)" > "$OUT/$p.log" 2>&1
  elif [ "$p" = k93-newest-member ]; then
    # (Three identity builds: the oldest cannot say whom it holds, the one before lists them, this tree over both.)
    [ -n "${MLS_OLD:-}" ] && [ -n "${PARKED_OLD:-}" ] || { echo "$p: FAIL (MLS_OLD and PARKED_OLD — its two earlier builds — not given)"; fail=$((fail + 1)); continue; }
    OLDEST="$MLS_OLD" MID="$PARKED_OLD" NEW="$tree" perl -e 'alarm 3600; exec @ARGV' node "$here/$p.mjs" "r$(printf %05d $RANDOM)" > "$OUT/$p.log" 2>&1
  elif [ "$p" = k86-mls ]; then
    [ -n "${MLS_OLD:-}" ] || { echo "$p: FAIL (MLS_OLD — a built v446 tree — not given)"; fail=$((fail + 1)); continue; }
    OLD="$MLS_OLD" NEW="$tree" perl -e 'alarm 5400; exec @ARGV' node "$here/$p.mjs" "r$(printf %05d $RANDOM)" > "$OUT/$p.log" 2>&1
  else
    perl -e 'alarm 3600; exec @ARGV' node "$here/$p.mjs" "r$(printf %05d $RANDOM)" > "$OUT/$p.log" 2>&1
  fi
  # EVERY RUN KEEPS ITS EVIDENCE (owner 11-04: "why running blind without log or debug?"): beside its page traces,
  # <OUT>/<probe>-trace/ holds the nodes' own log lines for its window (NODE_LOGS: name=log-dir pairs; default the four
  # private nodes' when they are where the release scripts keep them), and on a FAILURE every node's delegate trace
  # (`node_trace`) — read before the next probe overwrites it.
  NODE_LOGS=${NODE_LOGS:-$(for n in fx fy fz fw; do d="${PRIVATE_NODES:-$HOME/.claude/jobs/2a0aa3ae/tmp}/$n/log"; [ -d "$d" ] && printf '%s=%s ' "$n" "$d"; done)}
  [ -n "$NODE_LOGS" ] && NODE_LOGS="$NODE_LOGS" bash "$here/node-logs.sh" "$since" "$OUT/$p-trace" > /dev/null 2>&1
  r=$(grep -E "RESULT" "$OUT/$p.log" | tail -1)
  case "$r" in
    *"RESULT PASS"*) ;;
    *)
      tracer="$tree/tools/node-io/target/debug/examples/node_trace"
      if [ -x "$tracer" ] && [ -f "$tree/packages/build/identity.wasm" ]; then
        mkdir -p "$OUT/$p-trace"
        for port in 17691 17692 17693 17694; do
          perl -e 'alarm 120; exec @ARGV' "$tracer" "ws://127.0.0.1:$port/v1/contract/command?encodingProtocol=native" "$tree/packages/build/identity.wasm" > "$OUT/$p-trace/delegate-$port.txt" 2>&1
        done
      fi
      ;;
  esac
  echo "$p $(($(date +%s) - t0))s ${r:-RESULT MISSING}" | cut -c1-300
  case "$r" in *"RESULT PASS"*) pass=$((pass + 1)) ;; *) fail=$((fail + 1)) ;; esac
  # (k86-mls left fx on the candidate it published; fy follows by the network.)
done
echo "PROBES: $pass passed, $fail failed, of $(echo $PROBES | wc -w | tr -d ' ') (logs in $OUT)"
[ "$fail" = 0 ]
