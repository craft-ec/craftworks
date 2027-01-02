// SIGNALS, a capability: what a person's INTERACTION with an item is — the one catalog every count, rank and check
// reads (as `kinds` is for what an item IS). A signal is kept as a REACTION where its giver's vote would be (the item's
// space's room, or their own profile pointed in the space's bag from outside): one implementation writes, counts,
// windows and seals them all, and a new signal is one line here.
// - `mark`: the reaction it is kept as (a vote: two, one per side).
// - `value`: "once" (one per person: a view, a save, a share), "updown" (+1 or −1: a vote), "many" (several values per
//   person, each counted: an emoji REACTION — any emoji not another signal's mark, its value the emoji; a tag someone
//   puts on another's item — its value the tag), "sum" (one running NUMBER per person, the latest replacing the last;
//   counted as the sum over people: the TIME spent on an item, the DATA its files took — owner 10-06: public as a view
//   count for now, a confidential roll-up later). `most`: the most one person can have added per second since the item
//   was made (a second; 100 Mbit) — a larger claim counts as that. A bound on a false claim, not a proof: these counts
//   are shown, never paid (REWARDS §4a).
// - `action`: the POLICY action it is checked against — inherited as every policy is (the item's own rule, else its
//   domain's in its space, else the space's). A signal with its OWN action names its parent (`inherits`): where no
//   rule is set for it, its parent's applies — save and share as who may READ, react and tag as who may VOTE; a view is
//   who may read. Every settings page and the composer list every interaction from here (`interactions`, comment included), so a
//   new one appears there by itself.
// - `counted`: shown as a count (on cards, an item's page) to whoever reads the item; `noun`: its words.
// - `tally`: on a PUBLIC item, told in its TALLY (`index.tallied`: one entry per person, by a mark that says nobody) and
//   nowhere else — never under the giver's name (owner 12-25: "keep out the who view because of privacy"). On an item only
//   its members read, a reaction in their room as every signal.
// - `point`: an outsider's points them in the space's bag (so the space finds it); `activity`: counts toward Hot and
//   Rising.
//
//   const signals = await ctx.require("signals");
//   signals.of("save")          // { id, mark, value, action, counted, noun, point, activity } or null
//   signals.byMark("👁")         // the signal a reaction is ({ id: "view", … }), or null
//   signals.all()               // every signal
//   signals.summary(item)       // " · 3 views · 1 save" — its counted signals, in one wording everywhere
export async function start() {
  const CATALOG = [
    // A COMMENT: kept as an item of its own (kind `comment`), not a reaction — here for its PERMISSION alone, so every
    // interaction's rule is declared in one place. `openWhereRead`: where anyone reads, anyone may (public participation).
    { id: "comment", mark: null, value: "item", action: "comment", label: "Who may comment", openWhereRead: true, counted: false, point: true, activity: false },
    { id: "vote", mark: ["▲", "▼"], value: "updown", action: "vote", label: "Who may vote", openWhereRead: true, counted: false, point: true, activity: true },
    { id: "view", mark: "👁", value: "once", action: "read", counted: true, noun: ["view", "views"], tally: true, point: false, activity: false },
    // TIME (`usage`: what played, else the time on its page): a person's running total. DATA (what its files brought) is
    // no longer told (12-25: a count needs it for nothing, and it says something of its viewer): rows from before are known.
    { id: "time", mark: "⏱", value: "sum", unit: "seconds", most: 1, action: "read", counted: true, tally: true, point: false, activity: false },
    { id: "data", mark: "⇣", value: "sum", unit: "bytes", most: 12.5e6, action: "read", counted: false, point: false, activity: false },
    { id: "save", mark: "★", value: "once", action: "save", inherits: "read", label: "Who may save", counted: true, noun: ["save", "saves"], point: true, activity: true },
    { id: "share", mark: "↗", value: "once", action: "share", inherits: "read", label: "Who may share", counted: true, noun: ["share", "shares"], point: true, activity: true },
    // A REACTION: an emoji (`counts.react`: emoji → how many) — Chat's messages and every kind alike. `choices`: the
    // ones offered (any other emoji kept as given).
    { id: "react", mark: "", value: "many", action: "react", inherits: "vote", label: "Who may react", counted: false, point: true, activity: true, choices: Object.freeze(["👍", "❤️", "😂", "🎉", "😮", "🙏"]) },
    // A TAG someone puts on an item (theirs or another's): each value counted (`counts.tag`: tag → how many).
    { id: "tag", mark: "#", value: "many", action: "tag", inherits: "vote", label: "Who may tag", counted: false, point: true, activity: true },
  ].map(s => Object.freeze(s));
  const byId = new Map(CATALOG.map(s => [s.id, s]));
  // Only what is kept as a REACTION has a mark (a comment is an item).
  const byMark = new Map(CATALOG.filter(s => s.mark).flatMap(s => [s.mark].flat().map(m => [m, s])));
  const REACT = CATALOG.find(s => s.id === "react");
  // `react`'s mark is "" (any emoji): kept out of the lookup by marks above, found by `isEmoji`.
  // A "many" signal's reaction carries its value after the mark (`#rust`); any other emoji is a REACTION.
  const markOf = e => (byMark.has(e) ? e : ([...byMark.keys()].find(m => ["many", "sum"].includes(byMark.get(m).value) && String(e).startsWith(m)) ?? null));
  const isEmoji = e => /\p{Extended_Pictographic}/u.test(String(e ?? ""));
  const signalOf = e => byMark.get(markOf(e)) ?? (isEmoji(e) ? REACT : null);
  // A SUM in words: "20 s spent", "3 min 10 s spent", "1 h 3 min spent", "12 MB fetched".
  const spent = n => {
    n = Math.round(n);
    if (n >= 3600) return `${Math.floor(n / 3600).toLocaleString()} h${Math.floor((n % 3600) / 60) ? ` ${Math.floor((n % 3600) / 60)} min` : ""}`;
    return n >= 60 ? `${Math.floor(n / 60)} min${n % 60 && n < 600 ? ` ${n % 60} s` : ""}` : `${n} s`;
  };
  const amount = (s, n) =>
    s.unit === "seconds"
      ? `${spent(n)} spent`
      : `${n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`} fetched`;
  return {
    all: () => CATALOG,
    of: id => byId.get(id) ?? null,
    // EVERY INTERACTION's permission — comment, vote, react, save, share, tag, and any added here — in its order, with
    // its words, its parent (unset: as it) and whether it is open where anyone reads: what every settings section, the
    // composer and `roles` list. `[{ action, label, inherits, openWhereRead }]`.
    interactions: () => CATALOG.filter(s => s.label).map(s => ({ action: s.action, label: s.label, inherits: s.inherits ?? null, openWhereRead: !!s.openWhereRead })),
    // An action's parent where no rule is set for it (or null).
    parentOf: action => CATALOG.find(s => s.inherits && s.action === action)?.inherits ?? null,
    byMark: e => signalOf(e),
    // Never written where anyone reads who gave it: a view, its time, its data.
    unnamed: e => ["view", "time", "data"].includes(signalOf(e)?.id),
    // The VALUE a reaction carries: a vote's +1/−1, a many-signal's text (a reaction: its emoji), else true.
    valueOf: e => {
      const s = signalOf(e);
      if (!s) return null;
      if (s.value === "updown") return e === s.mark[0] ? 1 : -1;
      if (s.value === "many") return String(e).slice(s.mark.length);
      if (s.value === "sum") return Number(String(e).slice(s.mark.length)) || 0;
      return true;
    },
    // The reaction a signal (and its value) is kept as.
    markFor: (id, value = true) => {
      const s = byId.get(id);
      if (!s) throw new Error(`no such signal: ${id}`);
      if (s.value === "updown") return value > 0 ? s.mark[0] : s.mark[1];
      if (s.id === "react") return String(value);
      if (s.value === "many") return `${s.mark}${String(value).replace(/\s+/g, "-").toLowerCase().slice(0, 40)}`;
      if (s.value === "sum") return `${s.mark}${Math.max(0, Math.round(Number(value) || 0))}`;
      return s.mark;
    },
    // A time in words, the one wording.
    spent,
    summary: it =>
      CATALOG.filter(s => s.counted && it?.counts?.[s.id])
        // (`countsMore`: a list read the first of its tally only — at least so many.)
        .map(s => ` · ${s.value === "sum" ? amount(s, it.counts[s.id]) : `${it.counts[s.id]}${s.tally && it.countsMore ? "+" : ""} ${s.noun[it.counts[s.id] === 1 ? 0 : 1]}`}`)
        .join(""),
  };
}
