#!/usr/bin/env bash
# A RELEASE TO A FULL NODE: does it keep what it was just sent? (1-02, v532: 32 of 467 new pieces gone at the third asking.)
#   tools/cloud/full-node.sh <freenet binary> <publisher> <built tree> <folder for logs> [fill, default 9000]
# Two fresh private nodes, filled with contracts nobody follows (freenet 1.0.0 keeps 8,192 of them), then the whole release
# published to fx. Then it is asked for once more, a minute after the publisher ended, by who never followed it.
# STOP_AT=<words>: the publisher killed (KILL) as its log says them, STOP_AFTER=<seconds> later.
# HELPER=<command>: what takes the pieces over for good (publish `hand_over`), started before the publisher with <folder> as
# its argument. It makes <folder>/ready, waits for <folder>/ask, answers in <folder>/answer, and adds to <folder>/ids.
# <folder>/nodes kept from an earlier run is used as it is: the filling (9,000, about 11 minutes) is then only topped up.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; io=$here/../node-io/target/release/examples
abs() { echo "$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"; }
FREENET=$(abs "${1:?freenet}") PUB=$(abs "${2:?publisher}") TREE=$(abs "${3:?tree}") OUT=$(abs "${4:?logs}") FILL=${5:-9000}; export FREENET NODES="fx fy" PRIVATE_NODES=$OUT/nodes
ws() { echo "ws://127.0.0.1:$1/v1/contract/command?encodingProtocol=native"; }
mkdir -p "$OUT/nodes" "$OUT/none" "$OUT/previous/p"; echo '{}' > "$OUT/previous/manifest.json"; [ -f "$OUT/ids" ] || : > "$OUT/ids"; rm -f "$OUT/ask" "$OUT/answer" "$OUT/ready"
bash "$here/nodes.sh" start | tail -2; trap 'kill $(jobs -p) 2>/dev/null; bash "$here/nodes.sh" stop' EXIT; sleep 5
count() { cat "$OUT"/nodes/fx/log/*.log "$OUT/nodes/fx/stdout.log" 2>/dev/null | sed "s#\x1b\[[0-9;]*m##g" | grep -cE "reason=\"(tier0_contract_count|update_cpu_us_s)"; }
was=$(count); echo "fill: $("$io/fill" "$(ws 17691)" "$TREE/contracts/webapp.wasm" "$FILL" "$(date +%s)")"
from=$(count); echo "put out by the node while filling: $((from - was))"
pub() { (cd "$TREE" && PUBLISH_KEY_SEED=$(cat "$OUT/nodes/site-seed") IDENTITY_ARCHIVE=$OUT/none PUBLISHED_MANIFEST=$OUT/previous/manifest.json PREVIOUS_SITE=$OUT/previous \
  CRAFTWORKS_TOKEN=off SIGNER_WAIT_S=60 FIND_WS=$(ws 17692) exec ${HELPER:+env "FOLLOW_ASK=$OUT/ask" "FOLLOW_ANSWER=$OUT/answer"} "$PUB" "$(ws 17691)" . > "$OUT/pub.log" 2>&1); }
if [ -n "${HELPER:-}" ]; then "$HELPER" "$OUT" > "$OUT/helper.log" 2>&1 & for _ in $(seq 1 60); do [ -e "$OUT/ready" ] && break; sleep 1; done; fi
list=$(wc -l < "$OUT/ids"; shasum "$OUT/ids"); t=$(date +%s); pub & p=$!
if [ -n "${STOP_AT:-}" ]; then until grep -q "$STOP_AT" "$OUT/pub.log" 2>/dev/null || ! kill -0 $p 2>/dev/null; do sleep 0.2; done; sleep "${STOP_AFTER:-0}"; pkill -KILL -P $p && echo "publisher: killed $(( $(date +%s) - t )) s in"; fi
wait $p; rc=$?; echo "publisher: exit $rc after $(( $(date +%s) - t )) s"
grep -E "^pieces:|^findable|not taken|followed while|^SITE|^Error|pieces accepted \(any" "$OUT/pub.log"
echo "put out by the node meanwhile: $(( $(count) - from ))"
sleep 3; now=$(wc -l < "$OUT/ids"; shasum "$OUT/ids"); [ "$now" = "$list" ] && echo "the list: as it was,$(head -1 <<< "$now") lines" || echo "the list: $(head -1 <<< "$list") lines before,$(head -1 <<< "$now") now"
if [ "$rc" = 0 ]; then
  sleep 60; site=$(sed -n 's/^SITE //p' "$OUT/pub.log"); "$io/fill" "$(ws 17691)" "$TREE/contracts/webapp.wasm" 500 "after $t" > /dev/null   # (others' contracts keep coming)
  bash "$here/../keep-site.sh" "http://127.0.0.1:17691/v1/contract/web/$site" list > "$OUT/after.ids"
  python3 -I "$here/full-node.py" there "http://127.0.0.1:17691/v1/contract/web" "$OUT/after.ids"
fi
