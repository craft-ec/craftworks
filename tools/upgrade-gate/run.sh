#!/usr/bin/env bash
# THE UPGRADE TEST (docs/RELEASE.md §0) on fx/fy: the LIVE tree published, two lived-in accounts made there (a space,
# a channel, a row, a DM); the CANDIDATE published over it; each account unlocks with its PIN and every read and write
# is checked, with the login's `build` moves (RETIRED: yes) and fx/fy's delegate failures.
#   OLD=<live release tree> NEW=<candidate tree> FX_LOG=<fx log dir> FY_LOG=<fy log dir> tools/upgrade-gate/run.sh
# THE THREE-HOP GATE (BIRTH=<an earlier release tree>, 12-09: on v465 a FRESH account's card is never written, so the
# two-hop gate's old phase cannot make the accounts the live build's users have — theirs were made on earlier builds):
# the accounts and the old-phase data made on BIRTH; OLD (= MID, the live build) published over it, both accounts log
# in there and every old-phase read is checked (their space, the row, the DM) — the population that lives on the live
# build; then NEW published and the new phase run as in the two-hop gate. BIRTH unset: the two-hop gate.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
BIRTH=${BIRTH:-}; OLD=${OLD:?the live release tree}; NEW=${NEW:?the candidate tree}; FX_LOG=${FX_LOG:?fx log dir}; FY_LOG=${FY_LOG:?fy log dir}
OUT=${OUT:-${TMPDIR:-/tmp}/craftworks-upgrade}; mkdir -p "$OUT"; export OUT
WS='ws://127.0.0.1:17691/v1/contract/command?encodingProtocol=native'
. "$here/../release-probes/platform.sh"
# A publish that FAILS stops the gate: a phase run on the site left from before tests nothing (10-19: a candidate too
# large to publish, and the gate passed on the old code).
# WHAT IS UP ALREADY (the live manifest, PUBLISHED_MANIFEST): its packages are not sent again — a PUT of a piece the node
# held already went unanswered (10-28, fx: 971 of 1516 pieces, every try — sent again with this, 2 of 144), and the publish failed.
SITE=${SITE:-EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ}
# (The live site WITH its entries — `previous-site.sh`: what is up is judged by its pieces' addresses, 10-31.)
pub() { bash "$here/../previous-site.sh" "http://127.0.0.1:17691/v1/contract/web/$SITE" "$OUT/live" > /dev/null 2>&1 || { mkdir -p "$OUT/live"; echo '{}' > "$OUT/live/manifest.json"; }; (cd "$1" && PUBLISHED_MANIFEST="$OUT/live/manifest.json" CRAFTWORKS_TOKEN=off locked 600 /tmp/craftworks-realnet.lock "$1/target/debug/publish-craftworks" "$WS" "$1" > "$2" 2>&1); local rc=$?; echo "publish $(basename "$1"): $rc $(grep -E '^site craftworks' "$2")"; [ "$rc" = 0 ] || { echo "GATE: publishing $(basename "$1") failed: $(tail -1 "$2")"; exit 1; }; }
# THE GATE's OWN COUNTERS (v466 check, 12-08: the newest hour file was counted WHOLE — fx cap=4 and fy cap=6 from two
# extras runs before the gate began, fy cap=13 in all, where the gate's own window held 7): only the lines logged SINCE
# THE GATE BEGAN (`GATE_START`, UTC, against each line's own timestamp), from every log file written since it began (an
# hour turning over mid-gate starts a new file); `cap` only for the CANDIDATE's identity delegate (`CAND_DELEGATE`, its key;
# computed from NEW's identity.wasm when not given).
[ -n "${GATE_MARK:-}" ] || { GATE_MARK=$OUT/.gate-start; touch "$GATE_MARK"; }; GATE_START=${GATE_START:-$(date -u +%Y-%m-%dT%H:%M:%S)}
CAND_DELEGATE=${CAND_DELEGATE:-$(cargo run -q --release --manifest-path "$here/../node-io/Cargo.toml" --example delegate_key -- "$NEW/packages/build/identity.wasm" 2>/dev/null | cut -d: -f1)}
[ -n "$CAND_DELEGATE" ] || { echo "GATE: the candidate's delegate key could not be computed"; exit 1; }
since() { find "$1" -maxdepth 1 -name 'freenet.*.log' ! -name '*error*' -newer "$GATE_MARK" | sort | xargs cat 2>/dev/null; }
fails() { for d in "$FX_LOG" "$FY_LOG"; do echo "$(basename "$(dirname "$d")") $(since "$d" | awk -v s="$GATE_START" -v k="$CAND_DELEGATE" '$1 >= s { if (/Delegate operation failed/) f++; if (/PARK_WORK_BUDGET/) p++; if (/MAX_NETWORK_CONTRACT_OPS_PER_PARK/ && index($0, k)) c++ } END { printf "failed=%d park=%d cap=%d", f, p, c }')"; done; }
# THE RUN's ID (its PINs: <F>a1, <F>a2): never one an earlier run took — the date and the second, not the clock's HH:MM
# (11-27, gate107-1: `u2300a1` was taken on fx's v459 build by a run two days before at 23:00, A's registration came
# back "PIN taken", the old phase failed, and the new phase unlocked the run before's accounts).
F=u$(date +%y%m%d%H%M%S); export UPGRADE_RUN=$F
# THE STATE BETWEEN THE PHASES: this run's (under OUT), cleared first — never the one another run (or agent) left.
export UPGRADE_STATE=$OUT/state.json; rm -f "$UPGRADE_STATE"
# THE BUILD THE ACCOUNTS ARE MADE ON: BIRTH in the three-hop gate, OLD in the two-hop one.
FIRST=${BIRTH:-$OLD}; FIRSTN=$([ -n "$BIRTH" ] && echo birth || echo old); [ -n "$BIRTH" ] && echo "three-hop gate: BIRTH $(basename "$BIRTH") → MID $(basename "$OLD") → NEW $(basename "$NEW")"
pub "$FIRST" "$OUT/pub-$FIRSTN.log"
# THE VERSION JUST PUBLISHED (its manifest's siteV): what the phase's pages must run before anything is made there.
site=$(grep -oE "OPEN: /v1/contract/web/[^/]+" "$OUT/pub-$FIRSTN.log" | head -1 | sed 's|.*/||')
vOf() { curl -sf -m 120 "http://127.0.0.1:17691/v1/contract/web/$site/manifest.json" | shasum -a 256 | cut -c1-12; }
# A login retires the build before only when the identity build moved (the same build: nothing to retire, not waited for).
retire() { cmp -s "$1/packages/build/identity.wasm" "$2/packages/build/identity.wasm" && echo 0 || echo 1; }
export WANT_V=$(vOf); echo "$FIRSTN version: $WANT_V"
UP_PHASE=old perl -e 'alarm 2400; exec @ARGV' node "$here/upgrade.mjs" "${F}a" > "$OUT/old.log" 2>&1
grep -E "^[0-9:]+ ([0-3][cdr]? |   dm|   A's|FAILED)" "$OUT/old.log" | cut -c1-300
# THE OLD PHASE FAILED: nothing to upgrade — the new phase is not run (it would test another run's accounts).
grep -q "FAILED" "$OUT/old.log" && { echo "GATE: the old phase failed: $(grep -m1 FAILED "$OUT/old.log" | cut -c1-200)"; exit 1; }
[ -s "$UPGRADE_STATE" ] || { echo "GATE: the old phase wrote no state"; exit 1; }
# B READS THE DM ON THE OLD BUILD (11-27): polled to a deadline by the phase — not readable there, the gate stops.
grep -q "^[0-9:]* 3d OLD BUILD, B reads the DM: a direct message on the old build (readable" "$OUT/old.log" || { echo "GATE: B did not read the DM on the old build"; exit 1; }
# THE MIDDLE HOP (three-hop gate): MID published over BIRTH as a release is (the identity builds the site before knows
# taken), both accounts log in there and every old-phase read must answer — else the gate stops here, by name.
if [ -n "$BIRTH" ]; then
  bash "$here/../previous-site.sh" "http://127.0.0.1:17691/v1/contract/web/$site" "$OUT/previous-birth" > /dev/null || { echo "GATE: the BIRTH site could not be read"; exit 1; }
  PREVIOUS_SITE="$OUT/previous-birth" pub "$OLD" "$OUT/pub-old.log"
  export WANT_V=$(vOf); echo "mid version: $WANT_V"
  UP_RETIRE=$(retire "$BIRTH" "$OLD") UP_PHASE=mid perl -e 'alarm 2400; exec @ARGV' node "$here/upgrade.mjs" "${F}m" > "$OUT/mid.log" 2>&1
  grep -E "^[0-9:]+ (m[0-9][a-z]? |FAILED)" "$OUT/mid.log" | cut -c1-400
  grep -q "FAILED" "$OUT/mid.log" && { echo "GATE: the mid phase failed: $(grep -m1 FAILED "$OUT/mid.log" | cut -c1-300)"; exit 1; }
  # A SPACE LOST ON MID (m6 — 12-09, gate-3 run 3: the live build's page forgot B's spaces): its reads excused here, the
  # new phase must find it restored (4r) — else the gate fails there.
  if grep -q "^[0-9:]* m6 LOST on MID" "$OUT/mid.log"; then
    MID_LOST=1; echo "mid phase: $(grep -m1 "m6 LOST on MID" "$OUT/mid.log" | cut -c1-300)"
  else
    # B's DM HELD BUT UNREAD ON MID (m7 — 12-12, gate107-3: v465's silent stop on a writer's catalog, 5ccbf79 in the
    # candidate): said here, the new phase must read it (8u READ on NEW) — else the gate fails there.
    if grep -q "^[0-9:]* m7 UNREAD on MID" "$OUT/mid.log"; then
      MID_UNREAD=1; echo "mid phase: $(grep -m1 "m7 UNREAD on MID" "$OUT/mid.log" | cut -c1-300)"
    else
      grep -q "^[0-9:]* m5d MID BUILD, B reads the DM: a direct message on the old build (readable" "$OUT/mid.log" || { echo "GATE: B did not read the DM on the MID build"; exit 1; }
    fi
    grep -q '"aBefore":"written on the old build","bBefore":"written on the old build"' "$OUT/mid.log" || { echo "GATE: a read failed on the MID build"; exit 1; }
  fi
  echo "after the mid phase: $(fails | tr '\n' ' ')"
fi
# The candidate takes every identity build the site before it knows, as a release does (PREVIOUS_SITE; 10-20: v409's
# build missing from a copied history, and every v409 member's PIN read as wrong).
bash "$here/../previous-site.sh" "http://127.0.0.1:17691/v1/contract/web/$site" "$OUT/previous" > /dev/null || { echo "GATE: the site before could not be read"; exit 1; }
# THE NODES THEMSELVES UPGRADED between the builds (BEFORE_NEW, a command: say, the test nodes restarted on another freenet).
[ -z "${BEFORE_NEW:-}" ] || { bash -c "$BEFORE_NEW" || { echo "GATE: BEFORE_NEW failed"; exit 1; }; }
PREVIOUS_SITE="$OUT/previous" pub "$NEW" "$OUT/pub-new.log"
export WANT_V=$(vOf); echo "new version: $WANT_V"
grep -E "^identity: every build" "$OUT/pub-new.log"
echo "before the new phase: $(fails | tr '\n' ' ')"
UP_RETIRE=$(retire "$OLD" "$NEW") UP_PHASE=new perl -e 'alarm 2400; exec @ARGV' node "$here/upgrade.mjs" "${F}b" > "$OUT/new.log" 2>&1
grep -E "^[0-9:]+ ([4-9]d? |   [AB] rec|FAILED|RESULT)" -A12 "$OUT/new.log" | grep -vE "^\s+\[|journal" | cut -c1-400 | head -80
echo "after the new phase: $(fails | tr '\n' ' ')"
grep -q "FAILED" "$OUT/new.log" && exit 1
# What MID lost, back on NEW (the new phase fails by name otherwise — this its line, said).
[ -z "${MID_LOST:-}" ] || { grep -E "^[0-9:]+ 4r " "$OUT/new.log" | cut -c1-300; grep -q "^[0-9:]* 4r .* RESTORED" "$OUT/new.log" || { echo "GATE: a space lost on MID was not restored"; exit 1; }; }
[ -z "${MID_UNREAD:-}" ] || { grep -E "^[0-9:]+ 8u " "$OUT/new.log" | cut -c1-300; grep -q "^[0-9:]* 8u B's DM unread on MID READ on NEW" "$OUT/new.log" || { echo "GATE: the DM unread on MID was not read on NEW"; exit 1; }; }
# A NEW identity build: each login must retire the old one (the same build: nothing to retire).
if ! cmp -s "$OLD/packages/build/identity.wasm" "$NEW/packages/build/identity.wasm"; then
  [ "$(grep -c 'RETIRED: yes' "$OUT/new.log")" -ge 2 ] || { echo "GATE: an account did not retire the old build"; exit 1; }
fi
# Every read: the before row, the DM (polled to its deadline: 8d) and the after row read on the new build.
grep -q '"aBefore":"written on the old build"' "$OUT/new.log" && grep -q "^[0-9:]* 8d B reads the DM: a direct message on the old build (readable" "$OUT/new.log" && grep -q "B reads after: written on the new build" "$OUT/new.log" || { echo "GATE: a read failed"; exit 1; }
# A newcomer to the space made on the old build reads it: C with the members' pages open, D with every page closed.
for n in c:C d:D; do grep -E "^[0-9:]+ 10${n%:*} " "$OUT/new.log" | cut -c1-500; grep -q "^[0-9:]* 10${n%:*} ${n#*:} READS " "$OUT/new.log" || { echo "GATE: newcomer ${n#*:} did not read the space made on the old build"; exit 1; }; done
# Every app DRAWS on the candidate (a read answering is not a screen: 10-25, every app frame drew nothing for a day).
perl -e 'alarm 900; exec @ARGV' node "$here/frames.mjs" "${F}c" > "$OUT/frames.log" 2>&1; cat "$OUT/frames.log"
grep -q "^FRAMES: PASS" "$OUT/frames.log" || { echo "GATE: an app did not draw"; exit 1; }
echo "GATE: PASS"
