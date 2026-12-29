// COMMENTS, a component: the ONE comment thread under anything posted — a Board post, a video, an audio. Reddit-style:
// each comment with its replies, a rail to fold it, ▲ score ▼, Reply opening the editor under it, Edit and Delete for
// one's own (Remove where a moderator may). Written with the one editor (`md-editor`: rich text or Markdown, images,
// videos and audio inline), shown as Markdown (`markdown`). The comments are `items`' (`thread`, `comment`).
// WHERE its files are kept: the item's space (public as the item is), or the profile (public unless only its author's).
// WHO may comment and vote: the one check (`items.mayWriteOn`) — from outside a space too, where its policy says anyone.
//
//   const cm = await ctx.require("comments");
//   const t = await cm.create({ item, outside, app: "board" })   // item: from items.get
//   host.append(t.el)          // the box to comment, then the thread
//   await t.refresh()          // read again

// THE THREADS OF A LIST, APART: those someone near wrote in (`near(comment)`: this person's, or of one they follow, who made the item,
// a member of its space), whole, before those only strangers did. Each part keeps its order. [near, strangers]
export function apart(cs, near) {
  const has = c => near(c) || (c.replies ?? []).some(has);
  const parts = Map.groupBy(cs, c => !has(c));
  return [parts.get(false) ?? [], parts.get(true) ?? []];
}

// STRANGERS' THREADS (`apart`), under a line of their own that folds them: how many there are, replies included.
function strangers(h, threads, n, { folded, onfold }) {
  const box = h("div", { className: "tree", hidden: folded }, ...threads);
  const words = () => `From people you don't follow · ${n}${box.hidden ? " · show" : ""}`;
  const line = h("button", { type: "button", className: "far", textContent: words(), ariaExpanded: String(!folded) });
  line.onclick = () => ((box.hidden = !box.hidden), (line.textContent = words()), (line.ariaExpanded = String(!box.hidden)), onfold(box.hidden));
  return [line, box];
}

// THOSE OF THIS PERSON'S NOT SAVED YET on `ref` (`outbox`), as `one(m)` draws them: `under(re)`, where those that answer `re`
// stand (one whose comment is not shown: with those on the item itself). `read(comments)`: which are here now. `saved(m)`: saved,
// and shown as it is until the thread is read again (not while something is being written in it). `within(el)`: el is of this thread.
function notSaved({ h, outbox, key, ref, one, within, drawn }) {
  const box = outbox.of(key);
  const places = new Map();
  let here = new Set(), saved = [];
  const draw = () => {
    const now = [...saved, ...box.list().filter(m => !saved.includes(m))].filter(m => !here.has(m.id));
    drawn(now.length);
    const by = Map.groupBy(now, m => (places.has(m.re) && within(places.get(m.re)) ? m.re : ref));
    for (const [re, el] of places) within(el) || re === ref ? (el.hidden = !by.get(re), el.replaceChildren(...(by.get(re) ?? []).map(m => one(m, saved.includes(m))))) : places.delete(re);
  };
  box.onChange(draw);
  return {
    box,
    draw,
    saved: m => (saved = [...saved, m]),
    under: re => places.set(re, h("div", { className: "tree", hidden: true })).get(re),
    read(comments) {
      here = new Set(comments.map(c => String(c.ref).split("/").pop()));
      saved = saved.filter(m => !here.has(m.id));
      for (const m of box.list()) if (m.state === "failed" && here.has(m.id)) queueMicrotask(() => box.arrived(m));
    },
  };
}

export async function start(ctx) {
  const [items, directory, person, theme, space, roles, attachments, markdown, mdEditor, outbox] = await Promise.all(
    ["items", "directory", "person", "theme", "space", "roles", "attachments", "markdown", "md-editor", "outbox"].map(n => ctx.require(n)),
  );
  const actionsCap = await ctx.require("actions");
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-cm { display: grid; gap: var(--cw-space-4); }
    .cw-cm button { font: inherit; cursor: pointer; }
    .cw-cm .go { border: 0; border-radius: var(--cw-radius-sm); padding: 7px var(--cw-space-4); background: var(--cw-accent); color: var(--cw-accent-fg); font-weight: 600; }
    .cw-cm .ghost { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); padding: 7px var(--cw-space-4); background: none; color: var(--cw-fg); font-weight: 600; }
    .cw-cm .reply { display: grid; gap: var(--cw-space-2); }
    .cw-cm .reply .row { display: flex; justify-content: flex-end; align-items: center; gap: var(--cw-space-2); }
    .cw-cm .cm-top { display: grid; gap: var(--cw-space-2); }
    .cw-cm .turn { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2); }
    .cw-cm .turn .ghost { padding: 5px var(--cw-space-3); font-size: var(--cw-text-sm); font-weight: 500; }
    .cw-cm .tree { display: grid; gap: var(--cw-space-4); }
    .cw-cm .meta { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-cm .meta .by { color: var(--cw-fg); font-weight: 600; }
    .cw-cm .meta .by:hover { text-decoration: underline; cursor: pointer; }
    .cw-cm .acts { display: flex; flex-wrap: wrap; gap: 2px; align-items: center; margin-left: -4px; }
    .cw-cm .c { display: grid; grid-template-columns: 30px minmax(0, 1fr); column-gap: 10px; }
    .cw-cm .c > .rail { display: grid; grid-template-rows: auto minmax(0, 1fr); justify-items: center; gap: 6px; cursor: pointer; }
    .cw-cm .c > .rail::after { content: ""; width: 2px; background: var(--cw-line); border-radius: 1px; }
    .cw-cm .c > .rail:hover::after { background: var(--cw-accent); }
    .cw-cm .c > .body { display: grid; gap: 4px; min-width: 0; }
    .cw-cm .c > .body.sought { outline: 2px solid var(--cw-accent); outline-offset: 6px; border-radius: var(--cw-radius-sm); }
    .cw-cm .c .text { overflow-wrap: anywhere; line-height: 1.55; margin: 0; }
    .cw-cm .c .text p { margin: 0 0 6px; }
    .cw-cm .c .kids { display: grid; gap: var(--cw-space-3); margin-top: var(--cw-space-2); }
    .cw-cm .c .kids:empty { display: none; }
    .cw-cm .c.folded .text, .cw-cm .c.folded .acts, .cw-cm .c.folded .kids, .cw-cm .c.folded form { display: none; }
    .cw-cm .c .fold { border: 0; background: none; color: var(--cw-muted); font-size: var(--cw-text-xs); padding: 0; }
    .cw-cm .far { display: flex; align-items: center; gap: var(--cw-space-3); width: 100%; border: 0; background: none; padding: 6px 0; color: var(--cw-muted); font-size: var(--cw-text-sm); font-weight: 600; text-align: left; }
    .cw-cm .far::after { content: ""; flex: 1; height: 1px; background: var(--cw-line); }
    .cw-cm .far:hover { color: var(--cw-fg); }
    @media (pointer: coarse) { .cw-cm .far { min-height: 44px; } }
    .cw-cm .none { color: var(--cw-muted); text-align: center; padding: var(--cw-space-4); margin: 0; }
    .cw-cm .said { color: var(--cw-danger); font-size: var(--cw-text-sm); margin: 0; }
}`;
  document.head.append(style);
  const h = (await ctx.require("theme")).h;
  const ago = theme.when;
  const errorTo = said => e => ((said.textContent = ctx.say(e)), (said.hidden = false));

  async function create({ item, outside = null, app = "board" }) {
    const ref = item.ref;
    const me = await space.me.strict();
    // Where it is: its space (from outside: none here); its comments' files kept where the item is, public exactly when
    // it is (`items.placeOf`: the one answer — never a test here).
    const sp = !outside && item.board ? await items.boardOf.strict(item.board.id) : null;
    const at = outside ? null : await ctx.optional("comments: placeOf", items.placeOf(item), () => null);
    const pub = at ? at.public : false;
    const r = sp ? await roles.of(sp) : null;
    // THE ONE CHECK (`roles.mayWrite`, through `items`): the item's own rule, else its space's policy — the same for a
    // personal item (its author's friends or followers, by the credential this person holds).
    // From outside (not in its space): as its public policy says (`items.mayWriteOn`: anyone may, or nobody outside).
    let [mayComment, mayVote] = await Promise.all(["comment", "vote"].map(a => items.mayWriteOn(item, a, { outside })));
    // The rule that closed it, to say (a personal item: its own, else its author's policy for what it is).
    const domain = (await ctx.require("kinds")).policyDomain(item.kind);
    // (`above`: what holds where the item says nothing.)
    const above = sp ? await r.policyIn(domain, "comment") : !outside && !String(ref).startsWith("space:") ? (await roles.personalPolicy(item.by, domain, "comment")).who : null;
    let closedBy = item.meta?.write?.comment ?? above;
    // COMMENTS OFF ("Nobody"): no box, for its maker either.
    const off = () => closedBy === "nobody";

    const who = did => {
      const n = directory.nameEl(did, "span", { className: "by", onclick: e => (e.stopPropagation(), person.open(e.currentTarget, did, sp ? { space: sp } : {})) });
      return n;
    };
    // What someone wrote, as Markdown: its media where it was written, its other files below it.
    const bodyOf = c =>
      h("div", { className: "text" }, c.body ? markdown.render(c.body, c.files, { item: c.ref }) : null, attachments.show((c.files ?? []).filter(f => !markdown.inlined(c.body).has(markdown.keyOf(f)))));
    const editorFor = ({ value = "", files = [], placeholder = "", label = "" } = {}) => {
      const pick = attachments.picker({ space: at && !at.outside ? at.place : sp, from: { app }, public: () => pub, media: true, publish: true });
      pick.preset(files);
      return mdEditor.create({ value, pick, placeholder, label, compact: true });
    };

    // EDIT one's own comment in place: saved as a new version (shown "(edited)").
    function editIn(host, c) {
      const ed = editorFor({ value: c.body ?? "", files: c.files ?? [], label: "Edit" });
      const said = h("p", { className: "said", hidden: true });
      const save = h("button", { type: "button", className: "go", textContent: "Save" });
      save.onclick = async () => {
        if (ed.busy()) return errorTo(said)(new Error("Still sending the files: a moment…"));
        save.disabled = true;
        await items.editItem(c.ref, ed.value().trim(), { files: ed.files() }).then(refresh, errorTo(said));
        save.disabled = false;
      };
      host.replaceChildren(h("div", { className: "reply" }, ed.el, h("div", { className: "row" }, said, h("button", { type: "button", className: "ghost", textContent: "Cancel", onclick: refresh }), save)));
      ed.focus();
    }

    // THE BOX to comment (on the item) or reply (to a comment).
    function replyForm(re, label, cancel = null) {
      const said = h("p", { className: "said", hidden: true });
      const ed = editorFor({ placeholder: re === ref ? "What are your thoughts?" : "Write a reply", label });
      const f = h("form", { className: "reply" }, ed.el, h("div", { className: "row" }, said, cancel ? h("button", { type: "button", className: "ghost", textContent: "Cancel", onclick: cancel }) : null, h("button", { className: "go", textContent: label })));
      f.onsubmit = e => {
        e.preventDefault();
        said.hidden = true;
        if (ed.busy()) return errorTo(said)(new Error("Still sending the files: a moment…"));
        const what = { body: ed.value(), files: ed.files(), re };
        if (!what.body && !what.files.length) return errorTo(said)(new Error("Write something first."));
        // The box is empty at once; the comment stands in the thread from here, "Sending…" (`outbox`).
        ed.clear();
        cancel?.();
        unsent.box.send(what, async m => {
          await items.comment(ref, m.re, m.body, { files: m.files, outside, id: m.id });
          unsent.saved(m);
          if (!writing()) await ctx.optional("comments: read again", refresh(), () => null);
        });
      };
      return f;
    }

    // THOSE NOT SAVED YET (`outbox`), each under what it answers.
    const unsent = notSaved({ h, outbox, key: `${me}|${ref}`, ref, within: x => el.contains(x), drawn: n => none && (none.hidden = n > 0), one: (m, saved) => h("div", { className: "c" }, h("div", { className: "rail" }, directory.faceEl(me, 28)), h("div", { className: "body" }, h("div", { className: "meta" }, who(me)), bodyOf(m), saved ? null : outbox.line(m))) });

    // A COMMENT and its replies.
    function commentTree(c) {
      const said = h("p", { className: "said", hidden: true });
      const box = h("div", { className: "c" });
      const kids = h("div", { className: "kids" }, ...(c.replies ?? []).map(commentTree));
      const fold = () => (box.querySelector(".fold").textContent = box.classList.toggle("folded") ? "· show" : count ? `· fold ${count + 1}` : "· fold");
      const count = (function all(x) {
        return (x.replies ?? []).reduce((n, r) => n + 1 + all(r), 0);
      })(c);
      const replyAt = h("div", {});
      const text = h("div", {}, bodyOf(c));
      // Its actions (`actions`: the same as every item's — vote, share, save, hide, edit, remove), Reply first.
      const acts = h(
        "div",
        { className: "acts" },
        actionsCap.bar(c, {
          outside,
          vote: { post: ref, may: mayVote },
          comments: false,
          edit: () => editIn(text, c),
          removed: refresh,
          changed: refresh,
          extra: mayComment && !off()
            ? [h("button", { type: "button", textContent: "Reply", onclick: () => !me ? void space.loginNeeded() : (replyAt.firstChild ? replyAt.replaceChildren() : replyAt.replaceChildren(replyForm(c.ref, "Reply", () => replyAt.replaceChildren()))) })]
            : [],
        }),
      );
      box.append(
        h("div", { className: "rail", title: "Fold", onclick: fold }, directory.faceEl(c.by, 28)),
        h(
          "div",
          { className: "body" },
          h("div", { className: "meta" }, who(c.by), h("time", { textContent: ago(c.at), title: new Date(c.at).toLocaleString() }), c.edited ? h("span", { textContent: "(edited)" }) : null, h("button", { type: "button", className: "fold", textContent: count ? `· fold ${count + 1}` : "· fold", onclick: fold })),
          text,
          acts,
          said,
          replyAt,
          unsent.under(c.ref),
          kids,
        ),
      );
      if (c.sought) soughtBox = box;
      return box;
    }
    // THE ONE LOOKED FOR (marked by `items`: a mention or a notification opened at it): gone to, and kept in view as the
    // thread and the post above it go on arriving, until the person moves.
    let soughtBox = null, held = null, moved = false;
    const letGo = () => ((moved = true), clearTimeout(held), soughtBox?.querySelector(".body").classList.remove("sought"));
    function goToSought() {
      if (!soughtBox || moved) return;
      if (!held) {
        for (const e of ["wheel", "touchmove", "pointerdown", "keydown"]) addEventListener(e, letGo, { once: true, passive: true });
        held = setTimeout(letGo, 15000);
        // (Drawn before it is put on its page: that is a change of size too, and from then on its page's.)
        const sized = new ResizeObserver(() => {
          if (moved) return sized.disconnect();
          const page = el.closest(".cw-page");
          if (page) sized.observe(page);
          goToSought();
        });
        sized.observe(el);
      }
      const at = soughtBox.querySelector(".body");
      at.classList.add("sought");
      at.scrollIntoView({ block: "center" });
    }

    const writing = () => !!tree.querySelector(".reply"); // (a reply or an edit open in it)
    let none = null;
    const tree = h("div", { className: "tree" }, theme.loading("Reading the comments…"));
    // HOW MANY: every comment drawn, replies included (`onCount`: the page's heading shows it).
    const counted = [];
    let lastCount = null, farFolded = false;
    async function refresh() {
      const [cs, now] = await Promise.all([items.thread(ref, { outside }), ctx.optional("comments: its rule", items.get(ref, outside ? { outside } : {}), () => null)]);
      // (Its rule changed since — comments turned off or on by its maker, elsewhere: as it is now.)
      if (now && JSON.stringify(now.meta?.write) !== JSON.stringify(item.meta?.write)) await ruled(now.meta);
      soughtBox = null;
      unsent.read(all_(cs));
      const [near, far] = apart(cs, c => c.followed || c.by === me || c.by === item.by || !!r?.role(c.by));
      // (Nobody one knows wrote here but oneself and the item's maker: one list, as for a visitor.)
      const split = me && far.length && all_(near).some(c => c.followed || (c.by !== me && !!r?.role(c.by)));
      const first = (split ? near : cs).map(commentTree);
      const last = split ? far.map(commentTree) : [];
      if (soughtBox && last.some(x => x.contains(soughtBox))) farFolded = false;
      tree.replaceChildren(...first, ...(split ? strangers(h, last, all_(far).length, { folded: farFolded, onfold: on => (farFolded = on) }) : []), ...(cs.length || off() ? [] : [(none = theme.state("No comments yet."))]));
      unsent.draw();
      requestAnimationFrame(goToSought);
      lastCount = all_(cs).length;
      counted.forEach(f => f(lastCount));
    }
    const all_ = xs => (xs ?? []).flatMap(c => [c, ...all_(c.replies)]);
    // ITS MAKER turns them off and on again here. Off, those there already stay (`audience.rewrite`); on again: as it was before.
    const turn = () => {
      if (!me || item.by !== me || outside || item.private || item.kind === "form" || (sp && above === "nobody")) return null;
      const said = h("p", { className: "said", hidden: true });
      const b = h("button", { type: "button", className: "ghost", textContent: off() ? "Turn comments on" : "Turn comments off" });
      const run = theme.action(b, async () => {
        const it = await items.get.strict(ref);
        if (!it) throw new Error("It is not here: removed, or not found yet.");
        const { comment: _now, ...write } = it.meta?.write ?? {};
        const before = (it.meta?.writeWas ?? []).map(x => x.write?.comment).findLast(w => w !== "nobody");
        const next = !off() ? "nobody" : (before ?? (above === "nobody" ? "anyone" : null));
        const meta = (await ctx.require("audience")).rewrite(it.meta, { ...write, ...(next ? { comment: next } : {}) });
        await items.editItem(ref, it.body ?? "", { meta });
        await ruled(meta);
        await refresh();
      }, { busy: "Saving…", done: "Saved ✓" });
      b.onclick = () => run().catch(errorTo(said));
      return h("div", { className: "turn" }, b, said);
    };
    async function ruled(meta) {
      item = { ...item, meta };
      closedBy = meta?.write?.comment ?? above;
      [mayComment, mayVote] = await Promise.all(["comment", "vote"].map(a => items.mayWriteOn(item, a, { outside })));
      drawTop();
    }
    const drawTop = () => top.replaceChildren(...[box(), turn()].filter(Boolean));
    const box = () =>
      // (A VISITOR writes nothing first to lose at the login: the button asks.)
      off() ? h("p", { className: "none", textContent: "Comments are off." }) : mayComment && !me ? h("div", {}, h("button", { type: "button", className: "cw-btn", textContent: "Log in to comment", onclick: () => void space.loginNeeded() })) : mayComment ? replyForm(ref, "Comment") : outside ? h("p", { className: "none", textContent: "Only the space's members comment here." }) : h("p", { className: "none", textContent: ({ friends: `Only ${directory.shown(item.by)}'s friends comment here.`, followers: `Only ${directory.shown(item.by)}'s followers comment here.`, author: "Only its author comments here." })[closedBy] ?? "Comments are closed to you here." });
    const top = h("div", { className: "cm-top" });
    drawTop();
    const el = h("div", { className: "cw-cm" }, top, unsent.under(ref), tree);
    ctx.background("comments: refresh", refresh());
    // Read again as what it is read from ARRIVES (each profile's read is bounded: shown within a wait, the rest merged
    // later) — a comment read late shows then. Never under a reply or an edit being written (drawn once it is done).
    let again = null;
    items.onChange(() => {
      if (!el.isConnected || again) return;
      again = setTimeout(() => ((again = null), writing() ? null : ctx.background("comments: refresh", refresh())), 300);
    });
    return { el, refresh, onCount: f => (counted.push(f), lastCount !== null && f(lastCount)) };
  }
  return { create };
}
