# Testing in a cloud session

The builds, unit groups, the four private test nodes and the browser probes run on a cloud box. Two steps stay
on the owner's Mac: **publishing live** (through B, under `/tmp/craftworks-realnet.lock`) and **reading the owner
node's log** (ssh). A cloud run never publishes live and never contacts the owner's node.

## 1. Toolchain

    tools/cloud/setup.sh && source ~/cw/env.sh

It sets `PLAYWRIGHT`, `CHROME`, `FREENET` and `CW_HOME`. The probes already read `PLAYWRIGHT` and `CHROME`.

## 2. The four test nodes (Mac layout to port)

Each node has its **own HOME** (freenet keeps its webapp cache under HOME; nodes sharing one clobber each other's
unpacked sites) and its own data/config/log dirs. fx is the gateway; fy, fz and fw list it in
`<config>/gateways.toml`:

| node | ws-api | network |
|---|---|---|
| fx (gateway) | 17691 | 37691 |
| fy | 17692 | 37692 |
| fz | 17693 | 37693 |
| fw | 17694 | 37694 |

    HOME=$N/home $FREENET network --ws-api-port 1769k --network-port 3769k \
      --public-network-address 127.0.0.1 --public-network-port 3769k --skip-load-from-network \
      --data-dir $N/data --config-dir $N/config --log-dir $N/log --disable-auto-update \
      --hosting-mem-share 1.0 --max-hosting-storage 4294967296 \
      [fx only: --is-gateway --transport-keypair $N/keys/gw_private_key.pem]

    # fy/fz/fw: $N/config/gateways.toml
    [[gateways]]
    address = { host_address = "127.0.0.1:37691" }
    public_key = "<fx>/keys/gw_public_key.pem"

The site key the scripts serve is `EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ`; a node is up when
`http://127.0.0.1:<ws>/v1/contract/web/<site>/` answers 200 after a publish to it.

## 3. Fixtures

- **OLD** (the live build, v466) = commit `230c9c6`, a worktree of its own, built.
- **MLS_OLD** (v446) = the v446 release (feature-progress: 4019e5b with d135a31 riding); find its commit there.
- `contracts/identity-history` is written by publish itself; fresh nodes start their own.

## 4. Mac-only commands in the scripts

`lockf -t N <lock> cmd` → `flock -w N <lock> cmd`; `sysctl -n vm.loadavg` → `/proc/loadavg`;
`stat -f%z` → `stat -c%s`; `sed -i ''` → `sed -i`; the Mac CHROME default under `~/Library/Caches`.

## 5. Runs

- Per change: `./build.sh`, the affected delegate groups (never `sim_tests`), one k68 run with the chain's earlier
  probes first, so A is loaded.
- Per release candidate: one two-hop upgrade gate (OLD → NEW), then the probe set once
  (`tools/release-probes/run.sh`). A failure stops the run; no reruns for a pass.
- The verdict goes back to the Mac session with the sha, the logs and every FAILED line. Only the Mac publishes.
