// VOTES AND OTHER SIGNALS COUNTED, and the orders made from them (hot, best, rising, top, new), a part of `items`
// (packages/items.js).
export const start = async ctx => our => {
  const { signals, newer, timeOf } = our;

  // SIGNALS COUNTED, from reactions — within a WINDOW when one is given (`since`, ms: a list's counts match its window,
  // as Grid's did). VOTES: ref → (did → 1 | -1) (both at once — a change half-made — counts as neither); every other
  // signal beside them (`votes.counts`: ref → signal → (did → its values)).
  // (`votes.days`: an item → the day (since 1970, UTC) → how many viewed it first on it.)
  const firstOn = (votes, key, day) => {
    votes.days ??= new Map();
    const of = votes.days.get(key) ?? {};
    of[day] = (of[day] ?? 0) + 1;
    votes.days.set(key, of);
  };
  function tally(reactions, votes = new Map(), since = 0) {
    votes.counts ??= new Map();
    for (const x of reactions) {
      const s = signals.byMark(x.emoji);
      if (!s || (since && (x.at ?? Infinity) < since)) continue;
      if (s.value === "updown") {
        const on = votes.get(x.item) ?? new Map();
        on.set(x.by, on.has(x.by) ? 0 : signals.valueOf(x.emoji));
        votes.set(x.item, on);
        continue;
      }
      const of = votes.counts.get(x.item) ?? new Map();
      const by = of.get(s.id) ?? new Map();
      if (s.id === "view" && x.at && !by.has(x.by)) firstOn(votes, x.item, Math.floor(x.at / 86400000));
      by.set(x.by, (by.get(x.by) ?? new Set()).add(signals.valueOf(x.emoji)));
      of.set(s.id, by);
      votes.counts.set(x.item, of);
    }
    return votes;
  }
  // …and from an item's TALLY (`index.about`: an entry per person, by a mark that says nobody — REWARDS §3a). Its author's
  // own view is never told, nor a person's who is counted by a reaction from before (`tell`).
  function tallyIn(votes, key, { tally: entries = [], more = false } = {}, { since = 0 }) {
    votes.counts ??= new Map();
    if (more) (votes.more ??= new Set()).add(key);
    const of = votes.counts.get(key) ?? new Map();
    for (const e of entries) {
      if (e.day * 86400000 < since) continue;
      firstOn(votes, key, e.day);
      for (const [id, v] of [["view", true], ["time", e.s]]) {
        if (!v) continue;
        const people = of.get(id) ?? new Map();
        people.set(e.viewer, new Set([v]));
        of.set(id, people);
      }
    }
    if (of.size) votes.counts.set(key, of);
  }
  // An item's counts: its votes (`score`, `ups`, `downs`, `mine`), and `counts` — per signal, how many people gave it
  // (a many-signal: per value) — and `signaled`: this person's own (a save's state, the tags they put). `near`: of the
  // votes, those of the people they follow (`known`: their `circle`), where there are any.
  const scored = (key, votes, self, known = null) => {
    const on = votes.get(key);
    const vs = on ? [...on.values()] : [];
    const theirs = known?.size && on ? [...on].filter(([by, v]) => v && by !== self && known.has(by)).map(x => x[1]) : [];
    const near = theirs.length ? { near: { ups: theirs.filter(v => v > 0).length, downs: theirs.filter(v => v < 0).length } } : {};
    const counts = {};
    const signaled = {};
    for (const [id, by] of votes.counts?.get(key) ?? []) {
      const many = signals.of(id)?.value === "many";
      // A SUM: each person's latest (their largest: a replacement half-made counts once), added up.
      if (signals.of(id)?.value === "sum") {
        // (Each is its giver's own word: never more than could have been since the item was made — `signals`' `most`.)
        const made = timeOf(String(key).split(/[/~]/).pop());
        const most = made ? (Math.max(0, Date.now() - made) / 1000 + 60) * signals.of(id).most : Infinity;
        const latest = values => Math.min(Math.floor(most), Math.max(0, ...[...values].map(Number)));
        counts[id] = [...by.values()].reduce((n, v) => n + latest(v), 0);
        if (by.has(self)) signaled[id] = latest(by.get(self));
        continue;
      }
      if (many) {
        const t = {};
        for (const values of by.values()) for (const v of values) t[v] = (t[v] ?? 0) + 1;
        counts[id] = t;
      } else counts[id] = by.size;
      if (by.has(self)) signaled[id] = many ? [...by.get(self)] : true;
    }
    return { score: vs.reduce((n, v) => n + v, 0), ups: vs.filter(v => v > 0).length, downs: vs.filter(v => v < 0).length, mine: on?.get(self) ?? 0, ...near, counts, signaled, ...(votes.days?.has(key) ? { viewDays: votes.days.get(key) } : {}), ...(votes.more?.has(key) ? { countsMore: true } : {}) };
  };
  // Who may give a signal, by its policy action: a READ one (a view, a save, a share) whoever reads it — they read it.
  const signalPasses = (emoji, check) => {
    const s = signals.byMark(emoji);
    return !!s && (s.action === "read" || check(s.action));
  };
  const postOf = c => c.in; // a comment's post
  const shape = (it, ref, board) => {
    return { ref, id: it.id, kind: it.kind, in: it.in ?? null, by: it.by, editor: it.editor ?? null, aud: it.aud ?? null, title: it.title ?? "", body: it.body, board, at: it.at, edited: it.edited, private: !!it.private, files: it.files ?? [], meta: it.meta ?? {} };
  };

  // THE RANKS (Grid's), each over its window's counts: HOT — activity (every vote, up or down, and comments); BEST —
  // quality (net votes and comments); RISING — interactions per hour of age; TOP — net votes (or, `by: "comments"`,
  // comments); NEW — newest (`kinds.newer`). Ties go to the newer.
  // ACTIVITY: every vote, comment and signal the catalog counts as activity (`signals`: a save, a share, a tag).
  const activity = p =>
    (p.ups ?? 0) + (p.downs ?? 0) + (p.comments ?? 0) + signals.all().filter(s => s.activity && s.value !== "updown").reduce((n, s) => n + (typeof p.counts?.[s.id] === "object" ? Object.values(p.counts[s.id]).reduce((a, b) => a + b, 0) : (p.counts?.[s.id] ?? 0)), 0);
  const RANK = {
    hot: activity,
    best: p => (p.score ?? 0) + (p.comments ?? 0),
    rising: p => activity(p) / Math.max(1, (Date.now() - p.at) / 3600e3),
    // POPULAR: how many people viewed it (over the window).
    popular: p => p.counts?.view ?? 0,
    top: p => p.score ?? 0,
    comments: p => p.comments ?? 0,
  };
  const sorter = (sort, by) => (sort === "new" ? newer : (a, b) => RANK[sort === "top" && by === "comments" ? "comments" : sort in RANK ? sort : "hot"](b) - RANK[sort === "top" && by === "comments" ? "comments" : sort in RANK ? sort : "hot"](a) || newer(a, b));

  Object.assign(our, { tally, tallyIn, scored, signalPasses, postOf, shape, sorter });
};
