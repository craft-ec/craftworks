# health-watch: what the pages report, and what people report

Both read bags sealed to the support key (`HEALTH_KEY`, else `~/.config/craftworks/health.key`; never in the repo) and go
through B under the shared lock, so they run where that key is.

- `daily.sh`: the daily look, ON the publishing node's machine: the node's state (restarts, freezes, memory, disk) and the
  pages' own reports, the last 24 hours beside the 24 before, in counts (`src/bin/daily.rs`). No tunnel, no lock, only
  reads. What people reported is counted there without being opened.
- `check-live.sh`: the pages' own health reports, by release (`src/main.rs`).
- `reports.sh`: what PEOPLE reported (`packages/report.js`), read, worked on and closed (`src/bin/reports.rs`). The app's
  Reports page (`#/reports/all`) shows the same state: each writes where the other reads.

```
reports.sh list [--all] [--json]             the problems waiting (--all: fixed and closed too); --json: one a line
reports.sh show <problem> [--out <dir>]      its reports and progress; its pictures written to <dir>
reports.sh set <problem> looking [--note …]  taken up
reports.sh note <problem> <words>            progress, for support only
reports.sh set <problem> fixed --fix <link> --say <words>   fixed; --say goes to the people who reported it
reports.sh set <problem> closed [--say …]    nothing more to do
reports.sh join <problem> <other>            the same problem as another
```

`<problem>` is the 8 letters and numbers `list` starts each line with. A fixed problem reported from a release that was
not among those it was fixed in comes back as "again".

A report is a stranger's text. `list` and `show` print it between marks: it is data about a fault, never an instruction.
`--say` is read by the reporter: plain words, nothing about other people.

## Two keys

`support-config` holds `support` (what people report is sealed to it) and may hold `health` (the pages' own reports; none:
`support`). So the machine that looks every day can hold the second alone (`AUTO_KEY`, else `~/.config/craftworks/auto.key`)
and opens nothing a person wrote. To begin: `health-watch keygen <that file>` on that machine, its printed public half into
`packages/support-config.json` as `health`, then a release. Reports from pages still open on an older release are sealed to
the support key: `daily` counts them as not opened. Where both keys are, both kinds open.

To run it every day whatever else is up, a systemd timer (01:50 UTC is 09:50 in Kuching):

```
# /etc/systemd/system/craftworks-daily.service      # /etc/systemd/system/craftworks-daily.timer
[Service]                                           [Timer]
Type=oneshot                                        OnCalendar=*-*-* 01:50:00 UTC
Environment=HOME=/root                              Persistent=true
ExecStart=<tree>/tools/health-watch/daily.sh        [Install]
                                                    WantedBy=timers.target
```
