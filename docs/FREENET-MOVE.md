# Getting the two live Freenet nodes back on the network with 0.2.160

> SUPERSEDED, kept as a record. These are the steps of December 2026, from 0.2.146 to 0.2.160. Nodes now move to 1.0.0 or
> later, where anything that must stay has to be followed: don't run these steps.

STATUS THEN: GO, 24 December 12:12 UTC.

This replaces `server-steps.md`, whose target, 0.2.180, is wrong for these nodes: since 0.2.175 a node keeps at most 8,192
items nobody subscribes to, with no setting for it. 0.2.160 was then the newest release that had all of these:

- the network accepts it (current nodes refuse anything older than 0.2.157), and it still connects to 0.2.146 too;
- it has the same storage rules and the same defaults as 0.2.146;
- it serves what the login writes with no app open (0.2.161 to 0.2.180 don't).

Every command runs on the Hetzner server. Live Craftworks (v467) stays as it is. Nothing is published in these steps.

## What was tested

PASSED, on private nodes with the official 0.2.160, 24 December:

- **Large store.** A node with 101,640 stored items ran 0.2.160 for 16 minutes with two 0.2.180 nodes among its peers. Not
  one item was deleted, counted in its database before and after. The same store on 0.2.180, at the same time, began
  deleting after 8 minutes and lost 12,130 items in 11 minutes, 88 of the 1,640 real ones among them. So the test shows
  the fault, and 0.2.160 doesn't have it.
- **A folder 0.2.180 had already opened** also runs on 0.2.160, without losing more.
- **Live Craftworks (v467).** Accounts made on 0.2.146 logged in, read their old data and wrote. Two newcomers joined and
  read. v467 was published again from a 0.2.160 node, and all four nodes, two on 0.2.180, then served that version.
- **The two units' own flags.** Both nodes started, kept `allowed-host` and `allowed-source-cidrs`, published and served
  the site next to a 0.2.180 gateway.
- **The real network** accepted an empty 0.2.160 node on the server: 27 peers, and the live site's manifest read from it.

Not tested: items of the real size (about 90 KB each; mine were 2 KB) and the memory that takes, and longer than 16 minutes.

## 1. The program

    mkdir -p /root/freenet-0.2.160 && cd /root/freenet-0.2.160
    curl -fLO https://github.com/freenet/freenet-core/releases/download/v0.2.160/freenet-x86_64-unknown-linux-musl.tar.gz
    sha256sum freenet-x86_64-unknown-linux-musl.tar.gz    # 086502b40ee8722a036d4bc02fd1512fc475bf7c5bd12d54d1ff9f786c6506bf
    tar -xzf freenet-x86_64-unknown-linux-musl.tar.gz
    sha256sum freenet                                     # 373fab53cbf4788400c1357200f2e53ec1ef9918bd487ecf58ff89c3af28f48b
    install -m 755 freenet /usr/local/bin/freenet-0.2.160
    /usr/local/bin/freenet-0.2.160 --version              # 0.2.160 (a63921d9b9df)

## 2. Does the real network accept it? An empty node first

My tests can't reach the real network. This takes three minutes and touches neither live node: a new, empty node with its
own folder and ports.

    mkdir -p /root/f160-try/{home,data,config,log}
    HOME=/root/f160-try/home timeout 180 /usr/local/bin/freenet-0.2.160 network --disable-auto-update \
      --data-dir /root/f160-try/data --config-dir /root/f160-try/config --log-dir /root/f160-try/log \
      --ws-api-address 127.0.0.1 --ws-api-port 7599 --network-port 31399 > /root/f160-try/out.log 2>&1 &
    sleep 120; curl -s http://127.0.0.1:7599/ | sed 's/<[^>]*>/ /g' | tr -s ' \n' ' ' | grep -oE 'Connected to [0-9]+ peers?|[0-9,]+ Ring peers'

Go on only if it has at least one peer. If it has none, stop here and send me `/root/f160-try/log`.

## 3. The data: start from a duplicate of the copies

Start both nodes from the checked copies made before the move. They hold every item, 0.2.146 wrote them last, and
0.2.160 stores data in the same way. The folders in `/var/lib` lack about 5,600 and 200 items. What the live folders got
after the copies were made (background work of a few minutes) stays in them, set aside, and is not used.

The copies themselves stay untouched. For each node, `<unit>` being freenet-blob or freenet-owner:

    cp -a /root/freenet-0.2.146-copy/<unit> /var/lib/<unit>.new      # both units can stay as they are while this runs

Check the space first (`df -h /var/lib`): the two duplicates need about 18 GB.

## 4. The settings

Take the ExecStart line from `systemctl cat <unit>` as it is today, change only the program to
`/usr/local/bin/freenet-0.2.160`, and keep every argument. Don't take over the arguments that were added for 0.2.180.

    # /etc/systemd/system/<unit>.service.d/zzz-freenet-0.2.160.conf
    [Unit]
    StartLimitIntervalSec=900
    StartLimitBurst=3

    [Service]
    ExecStart=
    ExecStart=/usr/local/bin/freenet-0.2.160 <the same arguments as now>
    MemoryMax=6G          # freenet-blob only

MemoryMax: freenet-blob was at its 4 GB limit on 0.2.146 already, and a node that catches up with the network after being
cut off does more work than usual. The server has 31 GB. My node with 101,640 small items peaked under 1 GB, but its items
were 2 KB each and it had 3 peers, so that doesn't show what yours needs.

`--disable-auto-update` must be in both lines, or the node asks to be updated to a release with the limit. Make sure no
`zzz-freenet-0.2.180.conf` is left.

## 5. Switch, one node after the other

    systemctl stop <unit>; systemctl is-active <unit>; pgrep -af <unit>     # stopped, nothing left on the folder
    mv /var/lib/<unit> /var/lib/<unit>.after-0.2.180
    mv /var/lib/<unit>.new /var/lib/<unit>
    systemctl daemon-reload && systemctl start <unit>

freenet-blob first, then freenet-owner straight after.

## 6. Checks

The number of stored items, every minute for 20 minutes on both (7509 and 7510):

    curl -s http://127.0.0.1:<port>/ | sed 's/<[^>]*>/ /g' | tr -s ' \n' ' ' | grep -oE '[0-9,]+ Hosted contracts|Connected to [0-9]+ peers?'

- It starts at about 56,407 (7509) and 96,414 (7510) and must not keep falling. Stop the node if it has lost more than 200.
- Each node has peers other than its neighbour within 30 minutes.
- `NRestarts` stays 0, and no out-of-memory kill.
- The live site's manifest on both is the one from before, and all its pieces load on both nodes.
- `allowed-host` and `allowed-source-cidrs` in the owner's `config.toml` are still the two values from before.
- Then the person can be told it's back: they log in with their PIN and look at their spaces.

## 7. If it fails

- **0.2.160 itself fails (crashes, or no peers although step 2 had some):** the same steps with 0.2.157, the oldest
  release the network accepts. Archive `439ee24b0b448f9e1aef91133c87f6f4500a9f4d90a32bd4acda170c1ed6f8ee`, program
  `5274a26a2a894dce57f51d7f58b455d737eccd468d10f32e2e259c711a34912c`. It has the same storage rules, and most of my
  mixed-version checks ran on it.
- **0.2.146 is no longer a way back to service:** it starts, but the network refuses it.
- The untouched copies in `/root/freenet-0.2.146-copy` stay until this has run well for a week.
