#!/usr/bin/env bash
# THE RELEASE PROBES on the private nodes fx/fy/fz (17691/17692/17693): every state that writes, on the candidate
# (decided 10-29: tested on the nodes, not an offline harness). Run with the candidate published to fx and fy.
#   MLS_OLD=<built v446 tree> PARKED_OLD=<built tree of the build before> NODE_LOGS="fx=<dir> fy=<dir> fz=<dir>" tools/release-probes/run.sh [probe …]
# k91-parked (and k103-late-old-build, its flow with OLD answering late) and k93-newest-member need an earlier IDENTITY BUILD than this tree's (k91's OLD, k93's MID): IDENTITY_OLD,
# else PARKED_OLD when its identity build differs from this tree's, else the newest built sibling below it (releaseN-1,
# N-2, …) whose does — and for k93 differs from MLS_OLD's too (its OLDEST, a build that cannot say whom it holds). None
# distinct: both FAIL, said. (11-25, v459: PARKED_OLD was v458, the same identity build as the candidate — k91 found
# no account held by an earlier build, k93 no MID newer than OLDEST: neither tested anything.)
# Every run keeps each page's WHOLE trace and the nodes' logs for its window in <OUT>/<probe>-trace/ — read, never re-run.
# k86-mls publishes MLS_OLD then this tree to fx, and the candidate again after it. Every probe page waits until it runs
# the build its node serves. Before a run: the nodes propagate (a publish via fx reached fy and fz in 34 s after a
# restart; nodes up for days had stopped — 10-28).
# k99-discover-listing goes first: on nodes where no public space was ever listed, the list itself is still to be made.
# A probe with no RESULT line FAILED (a crash, a stall, a probe gone): the verdict is per declared probe, never a tally.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; tree="$(cd "$here/../.." && pwd)"
. "$here/platform.sh"
OUT=${OUT:-${TMPDIR:-/tmp}/craftworks-probes}; mkdir -p "$OUT"
ALL="k146-visitor-launcher k99-discover-listing k86-reg k98-login k85-two k85-node k87-rot k87-resume k87-three remove-control-bk k88-join-kick k68-erase k92-react k90-kick-closed k91-parked k103-late-old-build k93-newest-member k94-keys-late k95-long-tree k97-history-after-removal k-circles k100-public-joiner k101-captions k102-made-private k104-saved k105-browse k106-playlist-private k107-posting k108-refused-root k109-yours k111-usage k112-tally k113-by-number k113-spaces-list k114-catalog k114-unread k115-lost-items k116-home-list k117-many-places k117-card-listed-again k118-first-post k121-new-device k122-removed-stays k138-titles k142-studio k154-same-film k158-players k155-upload-resume k156-studio-drafts k157-drafts-elsewhere k160-who-sees k161-builder k161-cut-login k162-templates k163-unsent k165-keep-everything k142-visitor k143-first-steps k148-about k150-home-widgets k159-cover-rows k180-bar-order k184-all-public k185-join-asks k186-channel-link k189-wiki k154-uploads k86-mls k166-listed-sites k168-slow-lists k170-post-link k171-seen-then-joined k174-let-in k177-one-general k177-present k179-notify-bar k178-caption-link k180-drive-open k180-publish-behind k191-lowest-first k192-upright-films k193-video-cover k201-only-what-exists k201-presenter k202-office-files k210-beside"
PROBES=${*:-$ALL}
pass=0; fail=0
# A RUN's FRESH ID — its PINs (`<fresh>1`…) stay registered on the nodes for good: unique across runs, never 15 random
# bits (12-11, probes106 k95-long-tree: fresh r28236 drawn again a day after a996's k68-erase registered PIN r282361 on
# fx — "PinTaken", and the probe waited out its 300 s step on a registration already refused).
fresh_id() { printf 'r%s%05d' "$(date +%s)" "$RANDOM"; }
idb() { [ -f "$1/packages/build/identity.wasm" ] && shasum -a 256 "$1/packages/build/identity.wasm" | cut -c1-16; }
# THE EARLIER IDENTITY BUILD (above): its tree, or nothing (said on stderr). identity_old [<identity build to differ from too>]
identity_old() {
  local mine other c n base dir
  mine=$(idb "$tree"); other=${1:-}
  if [ -n "${IDENTITY_OLD:-}" ]; then set -- "$IDENTITY_OLD"
  else
    set -- ${PARKED_OLD:-}
    base=$(basename "${PARKED_OLD:-}"); dir=$(dirname "${PARKED_OLD:-.}")
    if [[ "$base" =~ ^(.*[^0-9])([0-9]+)$ ]]; then
      for ((n = BASH_REMATCH[2] - 1; n >= 0 && n >= BASH_REMATCH[2] - 20; n--)); do set -- "$@" "$dir/${BASH_REMATCH[1]}$n"; done
    fi
  fi
  for c in "$@"; do
    local h; h=$(idb "$c")
    [ -n "$h" ] && [ "$h" != "$mine" ] && [ "$h" != "$other" ] && { echo "$c"; return 0; }
  done
  echo "no built tree with an identity build other than this tree's ($mine)${other:+ and $other} among: $*" >&2
  return 1
}
for p in $PROBES; do
  [ -f "$here/$p.mjs" ] || { echo "$p: NO SUCH PROBE"; fail=$((fail + 1)); continue; }
  for port in 17691 17692 17693 17694; do perl -e 'alarm 120; exec @ARGV' node "$here/logout.mjs" "$port" > /dev/null 2>&1; done
  t0=$(date +%s); since=$(date -u +%FT%T)
  if [ "$p" = k91-parked ] || [ "$p" = k103-late-old-build ]; then
    # (OLD: a built tree whose identity build lists its accounts — the release before; k91 ends on this tree.)
    [ -n "${PARKED_OLD:-}${IDENTITY_OLD:-}" ] || { echo "$p: FAIL (PARKED_OLD — a built tree of the build before — not given)"; fail=$((fail + 1)); continue; }
    old=$(identity_old) || { echo "$p: FAIL (no earlier identity build — see above)"; fail=$((fail + 1)); continue; }
    echo "$p: OLD $old (identity $(idb "$old")), this tree's $(idb "$tree")" > "$OUT/$p.log"
    OLD="$old" NEW="$tree" perl -e 'alarm 3600; exec @ARGV' node "$here/$p.mjs" "$(fresh_id)" >> "$OUT/$p.log" 2>&1
  elif [ "$p" = k93-newest-member ]; then
    # (Three identity builds: the oldest cannot say whom it holds, the one before lists them, this tree over both.)
    [ -n "${MLS_OLD:-}" ] && [ -n "${PARKED_OLD:-}${IDENTITY_OLD:-}" ] || { echo "$p: FAIL (MLS_OLD and PARKED_OLD — its two earlier builds — not given)"; fail=$((fail + 1)); continue; }
    mid=$(identity_old "$(idb "$MLS_OLD")") || { echo "$p: FAIL (no MID identity build distinct from OLDEST and this tree — see above)"; fail=$((fail + 1)); continue; }
    echo "$p: OLDEST $MLS_OLD (identity $(idb "$MLS_OLD")), MID $mid (identity $(idb "$mid")), this tree's $(idb "$tree")" > "$OUT/$p.log"
    OLDEST="$MLS_OLD" MID="$mid" NEW="$tree" perl -e 'alarm 3600; exec @ARGV' node "$here/$p.mjs" "$(fresh_id)" >> "$OUT/$p.log" 2>&1
  elif [ "$p" = k86-mls ]; then
    [ -n "${MLS_OLD:-}" ] || { echo "$p: FAIL (MLS_OLD — a built v446 tree — not given)"; fail=$((fail + 1)); continue; }
    OLD="$MLS_OLD" NEW="$tree" perl -e 'alarm 5400; exec @ARGV' node "$here/$p.mjs" "$(fresh_id)" > "$OUT/$p.log" 2>&1
  else
    perl -e 'alarm 3600; exec @ARGV' node "$here/$p.mjs" "$(fresh_id)" > "$OUT/$p.log" 2>&1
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
