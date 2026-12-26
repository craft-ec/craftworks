# Testing in a cloud session

The builds, unit groups, the four private test nodes and the browser probes run on a cloud box. Two steps stay
on the owner's Mac: **publishing live** (through B, under `/tmp/craftworks-realnet.lock`) and **reading the owner
node's log** (ssh). A cloud run never publishes live and never contacts the owner's node.

## 1. Toolchain

    tools/cloud/setup.sh && source ~/cw/env.sh

It sets `PLAYWRIGHT`, `CHROME`, `FREENET` and `CW_HOME`. The probes already read `PLAYWRIGHT` and `CHROME`.

## 2. The four test nodes

    tools/cloud/nodes.sh start | stop | status | wipe

Each node has its **own HOME** (freenet keeps its webapp cache under HOME; nodes sharing one clobber each other's
unpacked sites) and its own data/config/log dirs, under `$PRIVATE_NODES/<node>`. fx is the gateway; fy, fz and fw list
it in `<config>/gateways.toml`. Stopped by PID (`<node>/pid`), only while that PID is still the node:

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

Beside the Mac's flags: `--ws-api-address` and `--network-address` 127.0.0.1 (freenet's defaults are IPv6 sockets; a
cloud box may have no IPv6), and telemetry off.

**The gateway's keypair is made beforehand** (freenet 0.2.146, `config/secret.rs`): `--transport-keypair <path>` READS
the file, a missing one is an error. Without the flag the node makes its own but writes no public key file for the
others to list. Both files hold 64 hex digits, the raw X25519 bytes, whatever their `.pem` names say. `nodes.sh` makes
them with openssl.

**The site.** The scripts open `$SITE`, by default the Mac nodes' `EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ`. An
address comes from the key that signs it, and that key's seed is not in the repository, so a box's nodes have their own
(`$PRIVATE_NODES/site-seed`, made by `nodes.sh start`). A fresh node is provisioned by its first publish:

    export PUBLISH_KEY_SEED=$(cat $PRIVATE_NODES/site-seed)
    tools/release-probes/publish-to.sh "$PWD" 17691      # prints "SITE <address>"
    export SITE=<address>
    tools/release-probes/publish-to.sh "$PWD" 17692
    unset PUBLISH_KEY_SEED                               # the nodes' signers hold the key now
    node tools/cloud/allow-background.mjs                # "allowed" for each of the four

The last step presses Allow on freenet's one prompt per node, "run in the background". It is asked for 60 s at the first
page load; unanswered, the node's delegate never wakes up (its trace stays at `w0`) and the probes fail. Run it before
any page or probe opens the site on a fresh node; `NOT ASKED` on a node whose trace stays at `w0` means wipe it.

A node is up when `http://127.0.0.1:<ws>/v1/contract/web/$SITE/` answers 200 after a publish to it.

## 3. Fixtures

- **OLD** (the live build, v466) = commit `230c9c6`, a worktree of its own, built.
- **MLS_OLD** (v446) = commit `4019e5b` (d135a31 is its ancestor), the same way.
- **k124-words-old-lists** needs its OLD from before v447 too: v441 = `956fae8b`, the same way.
- Built = `./build.sh && cargo build -p craftworks-publish`, in a worktree with its own `target/`.
- `contracts/identity-history` is written by publish itself; fresh nodes start their own.

## 4. What differs from the Mac

`tools/release-probes/platform.sh`, sourced by the probe and gate scripts, holds it once: the lock (`lockf` or
`flock`) and where playwright keeps its browsers. `setup.sh` uses the headless shell the image brings, if there is one.

## 5. Runs

- **A freenet version, before the app runs on it** (each in a namespace of its own, two nodes): `tools/cloud/freenet-check.sh
  <binary>` (does a delegate's or a client's write reach the other node; 0.2.146 fails the delegate part by #6409,
  0.2.165 worse, by the same), then `tools/cloud/publish-check.sh <binary> <old tree> <new tree>` (two whole releases, every
  piece served by both). On an idle box: from 0.2.173 a node drops what it hosts by the TIME its contracts took to run
  (12-24: 405 of 1361 fresh pieces dropped with builds beside it, none without). The upgrade gate's `BEFORE_NEW`
  restarts the nodes on another binary between the two builds.
  `tools/cloud/publish-empty.sh <binary> <tree> [times]` (12-25): one release to an EMPTY node, that many times over,
  every piece taken; with `STALL=75`, while the other nodes stand still that long.

- Per change: `./build.sh`, the affected delegate groups (never `sim_tests`), then the probes the change touches, at the
  same time: `tools/cloud/side-by-side.sh k88-join-kick k87-rot k68-erase` (joining and removing a person; adding and
  removing a device; a newcomer let in with every other page closed). Each has its own copy of the four nodes. After a
  fix, only the probe that failed.
- Per release candidate: one two-hop upgrade gate (OLD → NEW), then the probe set once
  (`tools/release-probes/run.sh`). A failure stops the run; no reruns for a pass.
- The verdict goes back to the Mac session with the sha, the logs and every FAILED line. Only the Mac publishes.
