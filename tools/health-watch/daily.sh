#!/usr/bin/env bash
# THE DAILY LOOK, on the machine the publishing node runs on: the node's own state, then the pages' reports, the last 24
# hours beside the 24 before. It only reads. No tunnel and no shared lock: it asks its own machine's node.
#   tools/health-watch/daily.sh [out dir]      (NODE_UNIT, NODE_WS, NODE_LOGS, HOLD_DIR, STATE, HEALTH_KEY: below)
# Written to <out dir>/<date>.txt (default $STATE/daily) and printed; READER=<group>: that group may read it (never the key). Each part says so when it could not look: a part
# that is silent is a fault, never good news. Build first: cargo build --release (here).
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
UNIT=${NODE_UNIT:-freenet-blob} WS=${NODE_WS:-127.0.0.1:7509} LOGS=${NODE_LOGS:-$HOME/.local/state/freenet} HOLD=${HOLD_DIR:-/root/hold}
BIN=${BIN:-$here/target/release}   # (where the two programs are)
STATE=${STATE:-$HOME/.local/state/craftworks-daily}
out=${1:-$STATE/daily}; umask 077; mkdir -p "$STATE" "$out"
prop() { systemctl show -p "$1" --value "$UNIT" 2> /dev/null; }
look() {
  echo "DAILY LOOK $(date -u '+%F %H:%M UTC')"
  echo "THE PUBLISHING NODE"
  if [ "$(prop LoadState)" != loaded ]; then echo "NOT READ: no service $UNIT here"; else
    echo "service: $(prop ActiveState), since $(prop ActiveEnterTimestamp), restarted by itself $(prop NRestarts) time(s) since it was loaded"
    if j=$(journalctl -u "$UNIT" --since '24 hours ago' -o cat 2> /dev/null); then echo "starts in 24 h: $(grep -cE '^Started ' <<< "$j"); killed for memory: $(grep -ciE 'oom-kill|out of memory' <<< "$j")"; else echo "NOT READ: its journal"; fi
    pid=$(prop MainPID); [ "${pid:-0}" != 0 ] && awk '/^Vm(RSS|HWM|Swap)/ { printf "%s %.1f GB  ", $1, $2 / 1048576 } END { print "" }' "/proc/$pid/status"
  fi
  t=$(curl -s -o /dev/null -m 20 --noproxy 127.0.0.1,localhost -w '%{time_total}' "http://$WS/") && echo "answers: in $t s" || echo "FAULT: no answer in 20 s"
  python3 -I - "$LOGS" "$STATE/quiet" <<'PY'
# QUIET SPELLS: 2 s or more without a line in the node's whole log. It writes several a second, so most are the node
# standing still; a node with less to say has some too, so the lines an hour are said beside them.
# (12-30: it keeps about 28 hours of log, so "the day before" was a few hours of it. By the hour now, each with the hours
# it covers, and the day before as this look remembered it.)
import glob, os, sys, time, datetime as d
now = time.time(); a = now - 86400
last = first = None; n = lines = 0; total = worst = 0.0
for f in sorted(glob.glob(sys.argv[1] + "/freenet.2*"), key=os.path.getmtime):
    if os.path.getmtime(f) < a: continue
    for l in open(f, errors="replace"):
        try: t = d.datetime.fromisoformat(l[:26]).replace(tzinfo=d.timezone.utc).timestamp()
        except ValueError: continue
        if not a <= t < now: continue
        lines += 1; first = first or t
        if last is not None and t - last >= 2: n += 1; total += t - last; worst = max(worst, t - last)
        last = t
if not lines: print("NOT READ: no lines in its log for 24 hours"); sys.exit()
hours = max((last - first) / 3600, .1)
said = f"{n / hours:.0f} an hour, {total / hours / 36:.0f}% of the time, longest {worst:.0f} s, {lines / hours:.0f} log lines an hour ({hours:.0f} hours of log)"
try: kept = [l.rstrip("\n").split("\t") for l in open(sys.argv[2])]
except OSError: kept = []
was = [w for t, w in kept if 18 * 3600 < now - float(t) < 30 * 3600]
print(f"quiet spells in its log (2 s or more): {said} | the day before: {was[-1] if was else 'not remembered'}")
with open(sys.argv[2], "w") as f: f.writelines(f"{t}\t{w}\n" for t, w in kept[-29:] + [[f"{now:.0f}", said]])
PY
  [ $? = 0 ] || echo "NOT READ: its log"
  free -h | awk '/^Mem/ { print "memory: " $7 " available of " $2 } /^Swap/ { print "swap: " $3 " used of " $2 }'
  df -h / | awk 'NR == 2 { print "disk: " $4 " free of " $2 ", " $5 " used" }'
  if [ -d "$HOLD" ]; then [ -e "$HOLD/ALERT" ] && { echo "FAULT: following had stopped:"; tail -3 "$HOLD/ALERT"; } || echo "following what must be kept: no alert"; else echo "NOT READ: no $HOLD"; fi
  ws="ws://$WS/v1/contract/command?encodingProtocol=native" bag=${BAG_WASM:-$here/../../contracts/bag.wasm}
  "$BIN/daily" "$ws" "$bag" --known "$STATE/reports-known" 2>&1 || echo "NOT READ: the reports"
  "$BIN/reports" "$ws" "$bag" list 2>&1 || echo "NOT READ: the problems waiting"
}
f=$out/$(date -u +%F).txt
look | tee "$f.new"
if [ -n "${READER:-}" ]; then chgrp "$READER" "$out" "$f.new" && chmod 750 "$out" && chmod 640 "$f.new"; fi
mv "$f.new" "$f"   # (whole, or not there: never half a look)
