# Moving the two live Freenet nodes from 0.2.146 to 0.2.180

For the thread that works from the Mac. Every command runs on the Hetzner server unless it says "Mac". Do the two
nodes back to back: 0.2.146 and 0.2.180 refuse to connect to each other, so between step 4 and step 5 they are apart.

Live Craftworks (v467) stays as it is. Nothing is published in these steps.

**May this run before the new build is ready? Yes.** The person approved the move without waiting for it. All steps
can run: the last test, going back with only v467 on the nodes, passed at 11:25 UTC. Before step 4, step 1 must have been done
again with the official download, and the two files of step 3 must have the `StartLimit` lines.

What was tested on private nodes, 24 December:

- v467 on 0.2.146, moved to 0.2.180: both old accounts logged in and read their old data, two newcomers read the old
  space, and the moved node published v467 again. No failed delegate runs.
- The same accounts on the official download: moved to 0.2.180, they logged in and read their old data, and two newcomers
  joined. Then back on 0.2.146 with the moved data and only `config.toml` from the copy: both accounts logged in, read
  everything, wrote, and two more newcomers joined (one waited 2 minutes to read, on a busy test machine).
- The two units' own flags, on the official download too, with the added ones below: both nodes started, `allowed-host` and `allowed-source-cidrs`
  were kept, and a full publish took between 82 and 128 s, about the same as on 0.2.146. Going back to the
  copies worked.
- Not tested: folders of 8 GB, months-old accounts, the real network, or how much memory 0.2.180 needs there.

## 1. Put the new program beside the old one (RUN NOW, again: the program changed)

Use the official download, not my build. It is the static build everyone else runs, and the 0.2.146 there now is one too.

    cd /root/freenet-0.2.146-copy
    curl -fLO https://github.com/freenet/freenet-core/releases/download/v0.2.180/freenet-x86_64-unknown-linux-musl.tar.gz
    sha256sum freenet-x86_64-unknown-linux-musl.tar.gz    # 1f92bd583957976c3ae598aa08d4d039bf413c366c1d55bbd9566b10ba504820
    mkdir new && tar -xzf freenet-x86_64-unknown-linux-musl.tar.gz -C new
    sha256sum new/freenet                                 # e570ba9e8cd5c8199d01d5a64da838c1295453f4c7167aa11f4d9bdcc16edbba
    install -m 755 new/freenet /usr/local/bin/freenet-0.2.180
    /usr/local/bin/freenet-0.2.180 --version              # 0.2.180 (78fe524639dd)

The first hash is the one in the release's own SHA256SUMS.txt. This replaces the file installed earlier under the same
name; no service uses it yet. Leave `/usr/local/bin/freenet` alone: it is the way back.

## 2. First copies, with both nodes running (RUN NOW)

The copies hold the nodes' secret keys, so they stay on the server, readable by root only.

    install -d -m 700 /root/freenet-0.2.146-copy
    rsync -a /var/lib/freenet-blob/  /root/freenet-0.2.146-copy/freenet-blob/
    rsync -a /var/lib/freenet-owner/ /root/freenet-0.2.146-copy/freenet-owner/
    mkdir -p /root/freenet-0.2.146-copy/units
    systemctl cat freenet-blob  > /root/freenet-0.2.146-copy/units/freenet-blob.txt
    systemctl cat freenet-owner > /root/freenet-0.2.146-copy/units/freenet-owner.txt

About 17 GB of the 89 GB free. These first copies only shorten the stop. A copy made while a node runs is not one to
go back to. The one that counts is finished in steps 4 and 5, with the node stopped.

Write down, for comparing afterwards: the number of connected peers of each node, and the version that
`/v1/contract/web/<site>/manifest.json` answers on 7509 and on 7510 (`shasum -a 256` of it).

## 3. Write the new settings, not yet in use (RUN NOW: nothing under /etc changes)

For each node, a drop-in that sorts last. Take the ExecStart line from `systemctl cat`, change the program to
`/usr/local/bin/freenet-0.2.180`, keep every argument, and add the ones below. Write the files as
`/root/freenet-0.2.146-copy/units/blob-0.2.180.conf` and `owner-0.2.180.conf` first.

    [Unit]
    StartLimitIntervalSec=900
    StartLimitBurst=3

    [Service]
    ExecStart=
    ExecStart=/usr/local/bin/freenet-0.2.180 <the same arguments as now> <the added ones>
    Environment=FREENET_MODULE_CACHE_BUDGET_BYTES=2147483648

| Added argument | blob | owner | Why |
| --- | --- | --- | --- |
| `--total-bandwidth-limit 0` | yes | yes | 0.2.180 otherwise limits all sending to 1 MB/s |
| `--max-hosting-disk 34359738368` | yes | yes | The default fell from 32 GB to 5 GB. Each node holds more than 8 GB, and 0.2.180 drops what is over |
| `--max-number-of-connections 200` | yes | no, its 20 stays | The saved 200 is ignored since 0.2.168, and 64 used |
| `MemoryMax=6G` (a line of its own) | yes | no | It is at its 4 GB limit today |

The `FREENET_MODULE_CACHE_BUDGET_BYTES` line matters: 0.2.180 ignores the saved value and keeps 64 MB of compiled code,
which would make it compile the login code over and over.

`StartLimitBurst` makes systemd give up after three failed starts in 15 minutes, instead of restarting for ever.

## 4. The publishing node, freenet-blob

Just before stopping, with the node still running, bring the copy up to date. This shortens the stop:

    rsync -a --delete /var/lib/freenet-blob/ /root/freenet-0.2.146-copy/freenet-blob/

Then:

    systemctl stop freenet-blob
    systemctl is-active freenet-blob; pgrep -af freenet-blob      # stopped, and no process left on this folder
    rsync -a --delete /var/lib/freenet-blob/ /root/freenet-0.2.146-copy/freenet-blob/
    rsync -a --delete --checksum --dry-run --itemize-changes /var/lib/freenet-blob/ /root/freenet-0.2.146-copy/freenet-blob/

The last command must print nothing: the copy is then the same, byte for byte. If it prints a line, run it
without `--dry-run`, then again with it. It reads both folders whole and takes several minutes with the node offline. Accept that: a check by size and
time alone can miss a change in the database file, and this copy is what protects the person's account.

Only then:

    cp /root/freenet-0.2.146-copy/units/blob-0.2.180.conf /etc/systemd/system/freenet-blob.service.d/zzz-freenet-0.2.180.conf
    systemctl daemon-reload && systemctl start freenet-blob

Check, within 10 minutes:

- it stays up, with no restart by systemd and no out-of-memory kill;
- the log says 0.2.180, and `systemctl show -p NRestarts` stays at 0. Stop the unit if it restarts;
- the live site's manifest on 7509 is the same as in step 2, and a package from it loads.

## 5. The person's node, freenet-owner, straight after

The same with `freenet-owner`, its drop-in folder `/etc/systemd/system/freenet-owner.service.d/` (make it if it is
missing) and the whole of `/var/lib/freenet-owner`: its settings in use are in `home/.config/freenet/config.toml`.

Check the same things on 7510, and also:

- port 7510 answers (`node.craft.ec` already gave 404 before the move, so it tells nothing). 0.2.180
  rewrites `config.toml` when it starts: compare `allowed-host` and `allowed-source-cidrs` with the copy;
- peers, judged only now that both have moved: each node counts the other, and within 30 minutes each has at least as
  many as before (5 and 4);
- the person opens Craftworks and logs in with their PIN. Their spaces and messages are there.

## 6. Going back (only if a check fails)

Go back if a node doesn't stay up, has no peers other than its neighbour 30 minutes after both moved, doesn't serve the live site, or the person can't log
in or misses data that was there before.

    systemctl stop <unit>
    rm /etc/systemd/system/<unit>.service.d/zzz-freenet-0.2.180.conf
    # the settings from before the move; the data stays as it is
    # blob:  config/config.toml      owner: home/.config/freenet/config.toml
    cp -p /root/freenet-0.2.146-copy/<unit>/<that file> /var/lib/<unit>/<that file>
    systemctl daemon-reload && systemctl start <unit>

This keeps what was written after the move. Only if it fails, stop the node, rename its folder in `/var/lib`, put the
copy in its place and start it. What was written after the move is then lost, unless another node has it.

Going back cuts the node off from up-to-date nodes again. If one node goes back, the two no longer connect, so take both
back unless the cause is found quickly.

Keep the copies until the new Craftworks has been live for a week.

## 7. Old login builds on the publishing node

Leave them for the move. Freenet gives each build its own 10 ms a second, and all builds together 100 ms a second. Two
old builds that use all of theirs leave the current one its full share. Their wake-ups stop when their accounts log in on
a newer Craftworks.
