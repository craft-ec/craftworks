// ACTIONS, a capability: what a person can DO with an item — the same in every app, on every kind: vote (▲ score ▼),
// react (an emoji, counted — as Chat's), its comments (how many; opening its page), share (one menu: its link, a
// message, people), save (yours, any kind; counted), label (your private tags, any kind: `label-menu`), and ⋯ —
// HIDE (yours, private, everywhere) or FLAG (your public list: Discover) the post, its author or its space, the same
// six as on a person's card and a space's (`moderation.lists`) — edit, remove. Every interaction is a SIGNAL (`signals`). Each shown only where this person
// may, by THE ONE CHECK (`items.mayWriteOn`: a space's member, from outside by its public policy, a personal item's own
// rule with its credential) — never an app's own.
//
//   const actions = await ctx.require("actions");
//   el.append(actions.votes(item, { outside, row, post, may }))   // post: where its votes are kept (a comment's post)
//   el.append(actions.bar(item, { outside, open, edit, removed, changed, discover }))
//     // .again(n): on an item's page, as its comments are drawn (n of them): that count, and its votes and reactions
//     // read again, put in the row that stands
//     // open: its page (Comments); edit: fn (its editor); removed / changed: after a removal, a hide, a flag;
//     // short: its tools by their icons and counts alone (a tile);
//     // extra: the app's own buttons, first; after: some after Save; menu: its own entries in the ⋯
//   actions.save(item)      // Save alone (☆/★: a card's tool)
//   actions.saved()         // the refs this person saved, the latest saved first (any kind) — read by every app's Saved (`items.feed` { saved })
// WRITES ON THEIR WAY: `sent(promise)` gives it back; `sent.any()`: some are not through yet (what is read meanwhile may be
// from before them, and is not shown in place of what this person just pressed).
function inFlight() {
  let n = 0;
  const sent = async p => ((n += 1), Promise.resolve(p).finally(() => (n -= 1)));
  return Object.assign(sent, { any: () => n > 0 });
}
// OF AN ITEM's VOTES, those of people one follows (`near`, `items`): beside the number, never in place of it.
function nearVotes(h, icon, { near: { ups = 0, downs = 0 } = {} }) {
  if (!(ups + downs)) return [];
  const told = `${[ups && `${ups} up`, downs && `${downs} down`].filter(Boolean).join(", ")} from people you follow`;
  return [h("span", { className: "near", title: told, ariaLabel: told, role: "img" }, icon("people"), String(ups - downs))];
}// …and again, after the number's last button, as the item is read again.
const nearAgain = (last, h, icon, it) => (last.parentNode.querySelector(".near")?.remove(), last.after(...nearVotes(h, icon, it)));

// THE ROW OF AN ITEM'S PAGE (`el`), as its comments are drawn, `n` of them: that count, and what else is counted in it
// (`parts`: its votes, its reactions) from the item read again.
const again = (ctx, items, it, { el, outside, parts }) => n => {
  it.comments = n;
  const b = el.querySelector("button.count");
  if (b) (b.querySelector("span").textContent = String(n)), (b.querySelector(".w").textContent = ` Comment${n === 1 ? "" : "s"}`);
  ctx.background("actions: counted again", items.get(it.ref, { outside }).then(fresh => fresh && parts.forEach(x => x?.counted(fresh))));
};

// THE SHARE BUTTON and its menu (`bar`): what each entry does is given.
function shareMenu(h, icon, fit, { label, copy, copied, send, people, fail }) {
  const main = h("button", { type: "button", title: "Share", ariaLabel: "Share", ariaHasPopup: "menu" }, ...label());
  const menu = h("span", { className: "pick more-menu", hidden: true });
  const entry = (words, run) => h("button", { type: "button", textContent: words, onclick: e => (e.stopPropagation(), e.preventDefault(), (menu.hidden = true), run().catch(fail)) });
  const again = () => main.replaceChildren(...label());
  menu.append(
    entry("Copy link", async () => {
      await copy();
      copied();
      main.replaceChildren(icon("link"), "Link copied");
      setTimeout(again, 2500);
    }),
    entry("Send in a message…", async () => (await send(), again())),
    ...(people ? [people] : []),
  );
  people?.addEventListener("click", () => (menu.hidden = true));
  main.onclick = e => {
    e.stopPropagation();
    e.preventDefault();
    menu.hidden = !menu.hidden;
    if (!menu.hidden) fit(menu, main);
  };
  return h("span", { className: "cw-reacts sharing" }, main, menu);
}

export async function start(ctx) {
  const [items, edge, space, signals, labelUI, history] = await Promise.all(["items", "edge", "space", "signals", "label-menu", "history"].map(n => ctx.require(n)));
  // A menu placed in the window by its button (`attachments.fitMenu`: never clipped by the card it is in).
  const fit = (menu, anchor) => ctx.background("actions: ctx.require", ctx.require("attachments").then(a => a.fitMenu(menu, anchor)));
  const me = async () => space.me.strict();
  // A VISITOR who votes, reacts, saves, tags: asked to log in, with nothing shown as done.
  const visitor = async () => ((await me()) ? false : (await space.loginNeeded(), true));
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-votes { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 32px; }
    /* THE one spacing, wherever the row is (a post, a tile, a comment, a page): nothing else styles its parts. */
    .cw-votes.row { flex-direction: row; gap: 0; min-width: 0; background: var(--cw-hover); border-radius: var(--cw-radius-pill); margin-right: 6px; }
    .cw-votes button { border: 0; background: none; cursor: pointer; color: var(--cw-muted); font-size: .95rem; line-height: 1; padding: 7px 9px; border-radius: var(--cw-radius-pill); }
    .cw-votes button .cw-i { margin: 0; stroke-width: 2.1; }
    .cw-votes button:hover { background: var(--cw-hover); }
    .cw-votes button[aria-pressed="true"].up { color: var(--cw-accent); }
    .cw-votes button[aria-pressed="true"].down { color: var(--cw-danger); }
    .cw-votes button:disabled { opacity: .4; cursor: default; }
    .cw-votes .n { font-weight: 700; font-size: var(--cw-text-sm); padding: 0; min-width: 1ch; text-align: center; color: var(--cw-fg); }
    .cw-votes .near { display: inline-flex; align-items: center; gap: 3px; font-size: var(--cw-text-xs); font-weight: 650; color: var(--cw-accent); white-space: nowrap; }
    .cw-votes.row .near { padding: 0 10px 0 2px; }
    .cw-votes .near .cw-i { margin: 0; width: 1.2em; height: 1.2em; }
    .cw-save[aria-pressed="true"] { color: var(--cw-accent); }
    .cw-save[aria-pressed="true"] .cw-i { fill: currentColor; }
    .cw-acts { display: flex; flex-wrap: wrap; gap: 2px; align-items: center; }
    .cw-acts button { border: 0; background: none; cursor: pointer; color: var(--cw-muted); font: inherit; font-size: var(--cw-text-sm); font-weight: 600;
      padding: 4px 8px; border-radius: var(--cw-radius-sm); }
    .cw-acts button:hover { background: var(--cw-hover); color: var(--cw-fg); }
    .cw-acts button.on { color: var(--cw-accent); }
    .cw-acts button.on .cw-i { fill: currentColor; }
    .cw-acts button .cw-i { width: 1.15em; height: 1.15em; margin-right: 5px; }
    @media (max-width: 480px) { .cw-acts button .w { display: none; } .cw-acts button { padding: 4px 6px; }
      /* THE ⋯ ON THE FIRST LINE, at its end, however much stands before it. The views: by the date already. */
      .cw-acts:not(.tight) { position: relative; padding-right: 40px; } .cw-acts:not(.tight) > .views { display: none; }
        .cw-acts:not(.tight) > .cw-more { position: absolute; top: 0; right: 0; } .cw-votes.row { margin-right: 0; } .cw-votes.row .near { padding: 0 8px 0 0; } }
    @media (pointer: coarse) { .cw-acts button, .cw-votes button, .cw-reacts button { min-height: 44px; min-width: 40px; } }
    @media (pointer: coarse) and (max-width: 480px) { .cw-acts button, .cw-acts .cw-votes button, .cw-acts .cw-reacts button { min-width: 32px; padding-inline: 4px; } }
    .cw-acts.short button .w { display: none; }
    .cw-acts.tight { flex-wrap: nowrap; }
    .cw-acts.tight > button, .cw-acts.tight > .sharing > button { background: var(--cw-accent-soft); color: var(--cw-accent); padding: 7px 14px; white-space: nowrap; }
    .cw-acts button.dots .cw-i { margin: 0; width: 1.35em; height: 1.35em; stroke-width: 2.75; }
    .cw-acts .more-menu hr { border: 0; border-top: 1px solid var(--cw-line); margin: 4px 0; width: 100%; }
    .cw-acts .more-menu button { color: var(--cw-fg); font-weight: 500; padding: 7px 12px; width: 100%; }
    .cw-acts .more-menu button.danger { color: var(--cw-danger); }
    .cw-acts .said { color: var(--cw-danger); font-size: var(--cw-text-sm); }
    .cw-acts .n { color: var(--cw-muted); font-size: var(--cw-text-sm); font-weight: 600; padding: 4px 8px; }
    .cw-reacts { display: inline-flex; flex-wrap: wrap; gap: 4px; align-items: center; position: relative; }
    .cw-reacts .chip { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); padding: 1px 8px; background: none; cursor: pointer; font: inherit; font-size: var(--cw-text-sm); }
    .cw-reacts .chip[title="React"] { border-color: transparent; padding: 4px 8px; }
    .cw-reacts .chip[title="React"] .cw-i { margin: 0; }
    .cw-reacts .chip.mine { border-color: var(--cw-accent); background: var(--cw-hover); }
    .cw-reacts .pick { position: absolute; bottom: 100%; left: 0; z-index: 20; display: flex; gap: 2px; background: var(--cw-surface); border: 1px solid var(--cw-line);
      border-radius: var(--cw-radius-pill); padding: 2px 6px; box-shadow: var(--cw-shadow-lg); }
    .cw-reacts .pick[hidden] { display: none; }
    .cw-reacts .pick button { border: 0; background: none; cursor: pointer; font-size: var(--cw-text-lg); padding: 2px 4px; }
    .cw-reacts .more-menu { flex-direction: column; border-radius: var(--cw-radius); padding: 4px; right: 0; left: auto; }
    .cw-reacts .more-menu button { font-size: var(--cw-text-sm); text-align: left; white-space: nowrap; padding: 4px 10px; }
}`;
  document.head.append(style);
  const { h, icon, ask } = await ctx.require("theme");
  // A ⋯ menu closes on a click anywhere outside it.
  document.addEventListener("pointerdown", e => document.querySelectorAll(".cw-reacts .more-menu:not([hidden])").forEach(m => m.parentElement.contains(e.target) || (m.hidden = true)));

  // `outside`: the public description of the space it is in, when this person is not (a value, or a function that
  // finds it).
  const outsideOf = o => ctx.optional("actions: Promise.resolve", Promise.resolve(typeof o === "function" ? o() : o), () => null);
  // VOTES: ▲ score ▼ — changed here at once, then written; disabled where this person may not vote.
  // `post`: where its votes are kept (a comment's: its post's); `may`: already known (a thread's), else asked.
  function votes(it, { outside = null, row = false, post = it.ref, may = null } = {}) {
    const n = h("span", { className: "n", textContent: String(it.score ?? 0) });
    const up = h("button", { type: "button", className: "up", title: "Upvote", ariaLabel: "Upvote", ariaPressed: String(it.mine === 1) }, icon("arrowup"));
    const down = h("button", { type: "button", className: "down", title: "Downvote", ariaLabel: "Downvote", ariaPressed: String(it.mine === -1) }, icon("arrowdown"));
    ctx.background("actions: mayWriteOn", may != null ? Promise.resolve(may) : outsideOf(outside).then(o => items.mayWriteOn.strict(it, "vote", { outside: o })).then(ok => !ok && ((up.disabled = down.disabled = true), (up.title = down.title = "Not yours to vote on"))));
    const sent = inFlight();
    const cast = v => async e => {
      e.stopPropagation();
      e.preventDefault();
      if (up.disabled || (await visitor())) return;
      const next = (it.mine ?? 0) === v ? 0 : v;
      show((it.score ?? 0) + next - (it.mine ?? 0), next);
      await sent(ctx.background("actions: items.vote", outsideOf(outside).then(o => items.vote(it.ref, next, post, { outside: o }))));
    };
    const show = (score, mine) => ((it.score = score), (it.mine = mine), (n.textContent = String(score)), (up.ariaPressed = String(mine === 1)), (down.ariaPressed = String(mine === -1)));
    up.onclick = cast(1);
    down.onclick = cast(-1);
    return Object.assign(h("div", { className: `cw-votes${row ? " row" : ""}` }, up, n, down, ...nearVotes(h, icon, it)), { counted: fresh => sent.any() || (show(fresh.score ?? 0, fresh.mine ?? 0), nearAgain(down, h, icon, Object.assign(it, { near: fresh.near }))) });
  }

  // REACTIONS (the react signal: `signals`): each emoji with how many gave it — this person's own marked, a click
  // taking it back — and React (the catalog's choices). The same on every kind as on Chat's messages.
  function reacts(it, { outside = null } = {}) {
    const counts = () => it.counts?.react ?? {};
    const mine = () => new Set(it.signaled?.react ?? []);
    const el = h("span", { className: "cw-reacts", onclick: e => e.stopPropagation() });
    const sent = inFlight();
    const put = (react, own) => ((it.counts = { ...(it.counts ?? {}), react }), (it.signaled = { ...(it.signaled ?? {}), react: own }), draw());
    el.counted = fresh => sent.any() || put(fresh.counts?.react ?? {}, fresh.signaled?.react ?? []);
    const toggle = async emoji => {
      if (await visitor()) return;
      const on = !mine().has(emoji);
      const c = { ...counts(), [emoji]: Math.max(0, (counts()[emoji] ?? 0) + (on ? 1 : -1)) };
      if (!c[emoji]) delete c[emoji];
      put(c, on ? [...mine(), emoji] : [...mine()].filter(x => x !== emoji));
      await sent(outsideOf(outside).then(o => items.signal(it.ref, "react", emoji, { on, outside: o }))).catch(e => ctx.failed("actions", e, `not reacted: ${e.message ?? e}`));
    };
    const pick = h("span", { className: "pick", hidden: true }, ...signals.of("react").choices.map(emoji => h("button", { type: "button", textContent: emoji, onclick: e => (e.preventDefault(), (pick.hidden = true), toggle(emoji)) })));
    let shut = false; // (drawn again as counts arrive: still none)
    const draw = () =>
      el.replaceChildren(
        ...Object.entries(counts()).map(([emoji, n]) => h("button", { type: "button", className: `chip${mine().has(emoji) ? " mine" : ""}`, textContent: `${emoji} ${short(n)}`, onclick: e => (e.preventDefault(), toggle(emoji)) })),
        h("button", { type: "button", className: "chip", hidden: shut, title: "React", ariaLabel: "React", onclick: e => (e.preventDefault(), (pick.hidden = !pick.hidden), pick.hidden || fit(pick, e.currentTarget)) }, icon("smile")),
        pick,
      );
    draw();
    // Not yours to react on (its rule, `signals`' react action — inherited from vote where unset): no React.
    ctx.background("actions: outsideOf", outsideOf(outside)
      .then(o => items.mayWriteOn.strict(it, "react", { outside: o })).then(ok => !ok && ((shut = true), draw())));
    return el;
  }

  // TAG IT: a word typed, put on the item as everyone's tag (taken back by tagging it the same again).
  function tagButton(it) {
    const b = h("button", { type: "button", textContent: "Tag…", title: "Tag it, for everyone (your private sorting is Label)" });
    b.onclick = async e => {
      e.preventDefault();
      e.stopPropagation();
      if (await visitor()) return;
      const input = h("input", { placeholder: "a tag", style: "width:8em;font:inherit", onclick: x => x.stopPropagation() });
      const done = () => input.replaceWith(b);
      input.onkeydown = async k => {
        if (k.key === "Escape") return done();
        if (k.key !== "Enter") return;
        k.preventDefault();
        const t = items.normalTags(input.value)[0];
        done();
        if (!t) return;
        const mine = (it.signaled?.tag ?? []).includes(t);
        const c = { ...(it.counts?.tag ?? {}) };
        c[t] = Math.max(0, (c[t] ?? 0) + (mine ? -1 : 1));
        if (!c[t]) delete c[t];
        it.counts = { ...(it.counts ?? {}), tag: c };
        it.signaled = { ...(it.signaled ?? {}), tag: mine ? (it.signaled.tag ?? []).filter(x => x !== t) : [...(it.signaled?.tag ?? []), t] };
        await items.signal(it.ref, "tag", t, { on: !mine }).catch(err => ctx.failed("actions", err, `not tagged: ${err.message ?? err}`));
      };
      b.replaceWith(input);
      input.focus();
    };
    return b;
  }

  // THE ⋯ MENU: what is done to an item now and then — `mine` (elements: Who sees it, Tag, Label, Edit, History), then for
  // someone else's: Hide post · author · space, Flag post · author · space, Report, each on or off as on a person's card and a
  // space's; what removes it last. What is done to every item — votes, reactions, comments, Share, Save — stays in the row.
  function more(it, { changed, fail, given = [], last = [], others = false }) {
    const flags = h("span", { style: "display:contents" });
    const menu = h("span", { className: "pick more-menu", hidden: true }, ...given, flags, ...(last.length ? [h("hr", {}), ...last] : []));
    const show = e => {
      e.preventDefault();
      e.stopPropagation();
      menu.hidden = !menu.hidden;
      if (menu.hidden) return;
      const at = e.currentTarget;
      (others ? draw() : Promise.resolve()).then(() => fit(menu, at), fail);
    };
    const wrap = h("span", { className: "cw-reacts cw-more" }, h("button", { type: "button", className: "dots", title: "More", ariaLabel: "More", onclick: show }, icon("more")), menu);
    const post = { by: it.by, id: it.id ?? String(it.ref).split("/").pop() };
    const sid = it.board?.id ?? null;
    const draw = async () => {
      const l = await (await ctx.require("moderation")).lists();
      const report = await ctx.require("report-item");
      const reportable = await report.may(it.ref, it.kind);
      const opt = (label, on, run) => h("button", { type: "button", textContent: on ? `✓ ${label}` : label, onclick: e => (e.preventDefault(), e.stopPropagation(), Promise.resolve(run(!on)).then(() => ((menu.hidden = true), changed?.()), fail)) });
      flags.replaceChildren(
        ...[
          given.length ? h("hr", {}) : null,
          opt("Hide post", l.isHidden(post), on => l.setHidden(post, on)),
          opt("Hide author", l.isHidden({ person: it.by }), on => l.setHidden({ person: it.by }, on)),
          sid ? opt("Hide space", l.isHidden({ space: sid }), on => l.setHidden({ space: sid }, on)) : null,
          opt("Flag post", l.isFlagged("post", it.ref), on => l.setFlagged("post", it.ref, on)),
          opt("Flag author", l.isFlagged("person", it.by), on => l.setFlagged("person", it.by, on)),
          sid ? opt("Flag space", l.isFlagged("space", sid), on => l.setFlagged("space", sid, on)) : null,
          // REPORT, to the moderators (`report-item`): what is public, where this site has any.
          reportable ? h("hr", {}) : null,
          reportable ? h("button", { type: "button", textContent: "Report…", onclick: e => (e.preventDefault(), e.stopPropagation(), (menu.hidden = true), report.open(it.ref).catch(fail)) }) : null,
        ].filter(Boolean),
      );
    };
    // (Where Label and History open: by the ⋯, their own entry gone with the menu.)
    return Object.assign(wrap, { dots: wrap.firstChild, close: () => (menu.hidden = true) });
  }

  // SAVED: any item, one key (`saved:<ref>`).
  const SAVED = ref => `saved:${ref}`;
  // (Read with `await`: the same in the page and in an app's frame.)
  const isSaved = async ref => !!(await (await edge.pins()).has(SAVED(ref)));
  const saved = async () => (await (await edge.pins()).refs("saved:", { newest: true })).map(k => k.slice(6));
  // A SAVE is two things, written together: this person's own list of what they saved (`pins`: every app's Saved,
  // across every place) and the item's save SIGNAL (`items.signal`: counted where it is). The signal is best effort.
  const setSaved = async (ref, on) => {
    await (await edge.pins()).set(SAVED(ref), on);
    items.signal(ref, "save", on).catch(e => ctx.failed("actions", e, `save not counted: ${e.message ?? e}`));
  };

  // A COUNT on its button, as TikTok's (`signals`' counted ones: how many people saved, shared): 999, 1.2K, 3.4M.
  const short = n => (n < 1000 ? String(n) : n < 1e6 ? `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, "")}K` : `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`);
  const countOf = (it, id) => it.counts?.[id] ?? 0;
  // Its count moved at once with this person's own signal (written after).
  const bump = (it, id, on) => {
    it.counts = { ...(it.counts ?? {}), [id]: Math.max(0, countOf(it, id) + (on ? 1 : -1)) };
    it.signaled = { ...(it.signaled ?? {}), [id]: on || undefined };
  };

  // SAVE, one way everywhere (onlyabrak, 12-28): pressed, it is saved at once, and "Add to…" opens beside it (`save-panel`:
  // folders, and playlists for what plays), to be used or left. Pressed again, the same panel: its ticks, and Remove.
  async function saving(it, at, was, show) {
    if (!was) {
      show(true);
      await setSaved(it.ref, true).catch(e => (show(false), Promise.reject(e)));
    }
    if (!(await (await ctx.require("save-panel")).open(it, at))) show(false);
  }
  // SAVE alone (a card's: a note, a file, a track): ☆ / ★ and how many saved it.
  function save(it) {
    let saved = false;
    const b = h("button", { type: "button", className: "cw-save", title: "Save: kept in Bookmarks", ariaLabel: "Save" });
    const draw = (on = saved) => ((b.ariaPressed = String(on)), b.replaceChildren(icon("star"), ...(countOf(it, "save") ? [` ${short(countOf(it, "save"))}`] : [])));
    draw();
    isSaved(it.ref).then(on => ((saved = on), draw()));
    b.onclick = async e => {
      e.stopPropagation();
      e.preventDefault();
      if (await visitor()) return;
      await ctx.background("actions: setSaved", saving(it, b, saved, on => ((saved = on), bump(it, "save", on), draw(on))));
    };
    return b;
  }

  // THE BAR: Comments · Share · Save, and ⋯ for the rest — each where it applies.
  // `tight`: a toolbar's (an open document's): Share and ⋯ alone.
  // `extra`: the app's own, first (a comment's Reply).
  // `vote`: its VOTES first in the row (true, or `votes`' options: a comment's `post` and `may`) — the ONE row, votes
  // included, on every page: a list, an item's page, a comment, a tile.
  function bar(it, { outside = null, open = null, edit = null, removed = null, changed = null, discover = false, comments = true, extra = [], after = [], vote = false, link = null, tight = false, short: iconic = false, menu: own = [] } = {}) {
    const voteEl = vote ? votes(it, { outside, row: true, ...(vote === true ? {} : vote) }) : null;
    const reactEl = tight ? null : reacts(it, { outside });
    const said = h("span", { className: "said", hidden: true });
    const fail = e => ((said.textContent = ctx.say(e)), (said.hidden = false));
    const btn = (textContent, run, extra = {}) => h("button", { type: "button", textContent, ...extra, onclick: e => (e.stopPropagation(), e.preventDefault(), run(e)) });
    const stats = () => ctx.background("actions: statistics", Promise.all([ctx.require("item-stats"), outsideOf(outside)]).then(([s, o]) => s.open(it, { outside: o })));
    const el = h("div", { className: `cw-acts${tight ? " tight" : ""}${iconic ? " short" : ""}` });

    // SHARING (`share`: the one sharing piece): one's own personal item, or an item shared with chosen people.
    // (Yours — in your space or in a shared one, where its setting says with whom —, or one shared with you.)
    const shareOf = ctx.optional("actions: share", ctx.require("share").then(async s => (it.by === (await me()) || (await s.isShared(it.ref)) ? x => s.button(x) : null)), () => null);
    Promise.all([me(), isSaved(it.ref), shareOf]).then(([self, wasSaved, share]) => {
      const mine = it.by === self;
      const n = id => (countOf(it, id) ? ` ${short(countOf(it, id))}` : "");
      let isOn = wasSaved;
      const saveLabel = (on = isOn) => [...(tight ? [] : [icon("star")]), h("span", { className: tight ? "" : "w", textContent: on ? "Saved" : "Save" }), n("save")];
      const save = btn("", async () => {
        if (await visitor()) return;
        const show = on => {
          isOn = on;
          bump(it, "save", on);
          save.replaceChildren(...saveLabel(on));
          save.className = on ? "on" : "";
        };
        await saving(it, save, isOn, show).catch(fail);
      }, { className: isOn ? "on" : "", ariaLabel: "Save", title: "Save" });
      save.append(...saveLabel());
      // SHARE, ONE BUTTON with a menu, the same in every app (onlyabrak, 12-29): COPY LINK (`items.linkOf`: opens it in a
      // browser with a node; pasted in the app, opens it here, or embeds it through Insert); SEND IN A MESSAGE (`send-panel`:
      // to a person, a conversation or a space's channel); SHARE WITH PEOPLE (`share`: who has it, as owner, editor or
      // viewer) — for what people work on together: media goes to someone in a message. Either counted as the share signal.
      // (`link`: the lens it is read in shares ITS page — Blog an article, not the post's Board page; owner 10-11.)
      const people = share ? share(it) : null;
      const sharing = shareMenu(h, icon, fit, {
        label: () => [icon("shared"), h("span", { className: "w", textContent: "Share" }), n("share")],
        copy: () => Promise.resolve(ctx.copy(link?.() ?? items.linkOf(it.ref, it.kind))),
        copied: () => it.signaled?.share || (bump(it, "share", true), ctx.background("actions: items.signal", items.signal(it.ref, "share", true))),
        send: async () => !(await visitor()) && (await (await ctx.require("send-panel")).open(it.ref)) && !it.signaled?.share && bump(it, "share", true),
        people: people?.media ? null : people,
        fail,
      });
      // NOW AND THEN, in the ⋯ menu.
      const menu = more(it, {
        changed,
        fail,
        others: !mine,
        given: [
          // (A toolbar's row, `tight`: only Share beside the ⋯, the rest in it.)
          ...(tight ? [save] : []),
          // (Media's, one's own: WHO SEES IT, and whoever has it already.)
          people?.media ? people : null,
          ...own,
          // TAG: a public tag on it (the tag signal: counted, everyone sees it — its author's own are set in the composer).
          tagButton(it),
          // ITS NUMBERS (`item-stats`): whoever reads it sees them.
          it.kind === "comment" ? null : btn("Statistics", () => (menu.close(), stats())),
          // LABEL: this person's private tags on it (any kind, as Notes' — `label-menu`).
          btn("Label…", () => (menu.close(), labelUI.menu(menu.dots, labelUI.key(it.ref), { title: "Label" }))),
          // EDIT one's own, wherever it is shown (Discover, a space this person is not in: their own copy is edited).
          mine && edit ? btn("Edit", e => (menu.close(), edit(e))) : null,
          // HISTORY of an item that was CHANGED (`history`): who changed it and when — Restore only for whoever may edit it.
          // (Another person's public post, not a space's: its earlier versions are its author's to see, `content`'s `history`.)
          it.edited && (mine || String(it.ref).startsWith("space:")) ? btn("History…", () => (menu.close(), history.open(menu.dots, it.ref, { current: it, mayRestore: mine || !!it.mayEdit, restored: () => changed?.() }))) : null,
        ].filter(Boolean),
        last: it.mayRemove
          ? [btn(mine ? "Delete" : "Remove", async e => {
              menu.close();
              if (!(await ask(menu.dots, { text: mine ? "Delete it? Its page and what was said on it go too." : "Remove it from this space, for everyone?", ok: mine ? "Delete" : "Remove" }))) return;
              await items.remove(it.ref).then(() => removed?.(), fail);
            }, { className: "danger" })]
          : [],
      });
      el.replaceChildren(
        ...[
          voteEl,
          ...extra,
          reactEl,
          comments && open ? h("button", { type: "button", className: "count", title: "Comments", onclick: e => (e.stopPropagation(), e.preventDefault(), open(e)) }, icon("comment"), h("span", { textContent: String(it.comments ?? 0) }), h("span", { className: "w", textContent: ` Comment${it.comments === 1 ? "" : "s"}` })) : null,
          sharing,
          // VIEWS: how many people opened it (counted, never pressed).
          !iconic && countOf(it, "view") ? h("button", { type: "button", className: "n views", title: "People who opened it: its statistics", onclick: e => (e.stopPropagation(), e.preventDefault(), stats()), textContent: `${short(countOf(it, "view"))} view${countOf(it, "view") === 1 ? "" : "s"}` }) : null,
          tight ? null : save,
          ...after,
          menu,
          said,
        ].filter(Boolean),
      );
    });
    return Object.assign(el, { again: again(ctx, items, it, { el, outside, parts: [voteEl, reactEl] }) });
  }

  return { votes, reacts, bar, save, saved, isSaved, setSaved };
}
