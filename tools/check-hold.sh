#!/usr/bin/env bash
# IS EVERYTHING STILL FOLLOWED? One connection for each 450 ids must be open from `hold` to the node. Run every minute by a timer.
#   check-hold.sh <port> <ids file> [the program's name, default hold-linux-x64]
# Silent and 0 when well. Else it says what is wrong (journal), writes it to ALERT beside the ids file, and exits 1. ALERT stays until
# someone has dealt with it and removes it.
set -euo pipefail
port=$1 ids=$2 name=${3:-hold-linux-x64}
# (Ten fewer: the site's addresses are in the file in two spellings.)
want=$(( ($(sort -u "$ids" | grep -c .) - 10 + 449) / 450 ))
have=$(python3 -I - "$port" "$name" <<'PY'
import glob, os, sys
port, name = int(sys.argv[1]), sys.argv[2][:15]
own = set()
for d in glob.glob("/proc/[0-9]*"):
    try:
        if open(d + "/comm").read().strip() == name: own |= {os.readlink(f) for f in glob.glob(d + "/fd/*")}
    except OSError: pass
n = 0
for t in ("/proc/net/tcp", "/proc/net/tcp6"):
    try: rows = open(t).read().splitlines()[1:]
    except OSError: continue
    for r in (x.split() for x in rows):
        n += r[3] == "01" and int(r[2].split(":")[1], 16) == port and "socket:[" + r[9] + "]" in own
print(n)
PY
)
[ "$have" -ge "$want" ] && exit 0
said="$(date -u +%FT%TZ) hold: $have connections to port $port, $want needed: what it followed is being let go of. Start it: systemctl restart freenet-hold; then ask for everything again (the steps, 'If the following stops')"
echo "$said" | tee -a "$(dirname "$ids")/ALERT" >&2
exit 1
