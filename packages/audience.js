// AUDIENCE, a component: the ONE choice of who sees an item, for every app that makes one (Board, Videos, Audio,
// Notes, Drive). In YOUR space: everyone (public), your followers, your friends (each a CIRCLE: `circles`), or only
// you. In a SHARED space: its members, or everyone — public
// only while the space lets its app read in public (its policy is the ceiling: members-only = members post and read
// it, nobody makes it public). What it means for where the item is kept is `items`' (`submit({ audience })`).
//
//   const audience = await ctx.require("audience");
//   const a = await audience.picker({ space, kind, initial })   // space: null = yours; kind: what is made ("post",
//                                                               // "movie", "note" …); initial: the choice it starts on;
//                                                               // write: the rule one made already has (Studio; none: {})
//   theme.make({ …, who: a, go })   // a form: `a.seen` (the choice) beside its button, `a.more` (who can comment, who can vote and
//                              // react: one quiet line) above
//                              // — the same in every app; elsewhere the two are put so
//   audience.fixed("public")   // where there is nothing to choose: the same, said
//   a.value()      // "public" | "private" (yours) | "members" (a space's)
//   await audience.initialFor(kind, space)   // the ONE default (the picker starts on it; code making an item uses it)
//   a.isPublic()   // read by everyone (its files are put public)
//   a.level()      // "" (anyone who sees it) | "pro" | "vip": the LEVEL who may open it (rewards §5a) — offered only while
//                  // levels are (`kinds.LEVELS_OPEN`), or for what has one already (`picker({ level })`: a draft's), kept
// AN ITEM's META with another write rule (pure; tested: tools/write-rules.test.mjs). The one it had is kept beside it
// (`writeWas`: the last few, each until when), so a comment or a vote is judged by the rule it was written under
// (`roles.mayWrite`): comments turned off, those there already stay.
export function rewrite(meta, write, at = Date.now()) {
  const { write: old, ...rest } = meta ?? {};
  const now = write && Object.keys(write).length ? write : null;
  const same = [...new Set([...Object.keys(old ?? {}), ...Object.keys(now ?? {})])].every(k => old?.[k] === now?.[k]);
  return { ...rest, ...(now ? { write: now } : {}), ...(same ? {} : { writeWas: [...(Array.isArray(rest.writeWas) ? rest.writeWas : []), { until: at, write: old ?? null }].slice(-6) }) };
}
// THE ONE CONTROL, drawn from what is offered (`offer`): `seen` beside the button, `more` above. ALONE: it uses nothing but
// its arguments — an app whose frame gets no packages carries this very function (`apphost`). `people`: chosen from the
// space's, their [value, words] or null.
export function draw(h, { who, at, base, picks }, { people = null, above = null } = {}) {
  const select = (name, options, now) => {
    const s = h("select", { className: "field", name }, ...options.map(([value, textContent]) => h("option", { value, textContent })));
    // (Its start is the select's DEFAULT: a form reset, a composer closing, returns to it, never to the first.)
    for (const o of s.options) o.defaultSelected = o.value === now;
    s.value = now;
    let was = now;
    s.addEventListener("change", async e => {
      if (s.value !== "list:new") return void (was = s.value);
      e.stopImmediatePropagation();
      try {
        const got = await people?.();
        if (got) s.querySelector('option[value="list:new"]').before(h("option", { value: (was = got[0]), textContent: got[1] }));
      } finally {
        s.value = was;
        s.dispatchEvent(new Event("change", { bubbles: true })); // (set by itself: told as a press is)
      }
    });
    return s;
  };
  const sel = select("audience", who, at);
  const each = picks.map(p => ({ ...p, sel: select(p.name, p.options, p.now) }));
  // One quiet line saying what they are; opened, the choices.
  const words = h("summary", {});
  const fold = each.length ? h("details", {}, words, h("div", { className: "in" }, ...each.map(p => h("label", {}, p.label, p.sel)))) : null;
  const more = h("div", { className: "cw-aud" }, ...[above, fold].filter(Boolean));
  // (Seen by oneself alone: nobody to comment or vote.)
  const say = () => {
    // (The same for both: said once.)
    const now = each.map(p => p.sel.selectedOptions[0].textContent.replace(" (comments off)", ""));
    words.textContent = now.length > 1 && now[0] === now[1] ? `${each[0].short}${each[1].short.includes(" and ") ? "," : " and"} ${each[1].short.toLowerCase()}: ${now[0]}` : each.map((p, i) => `${p.short}: ${now[i]}`).join(" · ");
    if (fold) fold.hidden = sel.value === "private";
    more.hidden = !above && (!fold || fold.hidden);
  };
  for (const x of [sel, more]) x.addEventListener("change", say);
  // (Opened under the row that stays in view, on a phone: brought over it.)
  fold?.addEventListener("toggle", () => fold.open && fold.scrollIntoView({ block: "nearest" }));
  more.addEventListener("toggle", say, true); // (a form reset sets them back and says nothing)
  say();
  return {
    seen: h("label", { className: "cw-seen" }, "Who sees it", sel),
    more,
    sel,
    value: () => sel.value,
    isPublic: () => sel.value === "public",
    // The write rule ({ comment, vote, react, … }): as chosen, what was not touched as it is (null: nothing of its own).
    write: () => {
      const w = { ...base };
      for (const p of each) if (p.sel.value !== p.now) for (const a of p.of) p.sel.value ? (w[a] = p.sel.value) : delete w[a];
      return Object.keys(w).length ? w : null;
    },
  };
}
// What an item's META carries of a write rule (pure; the one place `items.submit` decides it): a rule with any choice.
export function withWrite(meta, write) {
  return write && Object.values(write).some(Boolean) ? { ...meta, write } : meta;
}

export async function start(ctx) {
  const [items, space, node] = await Promise.all(["items", "space", "node"].map(n => ctx.require(n)));
  const theme = await ctx.require("theme");
  const h = theme.h;

  // THE ONE DEFAULT of who sees a new item (10-21: each app chose its own): in a SPACE, as its setting reads that kind —
  // anyone where it reads it in public, else its members; in its maker's OWN space, as the kind is (`kinds.yoursStartsAs`).
  async function initialFor(kind, sp = null) {
    if (sp && sp.kind !== "account") return (await ctx.optional("audience: publicIn", items.publicIn(sp, kind), () => false)) ? "public" : "members";
    return (await ctx.require("kinds")).yoursStartsAs(kind);
  }
  // WHAT IS OFFERED for one, plain (`draw` draws it — here, or in the frame of an app that gets no packages: `apphost`).
  async function offer({ space: sp = null, kind = "post", initial = null, write = null } = {}) {
    initial ??= await initialFor(kind, sp);
    // The choices here: yours, or what the space's policy allows for this kind.
    // A space's: everyone (where it may), its members — or fewer: a role's holders, the admins, the owner (sealed to
    // them alone: its audience's group).
    const r = sp ? await ctx.optional("audience: of", (await ctx.require("roles")).of(sp), () => null) : null;
    const me = await space.me.strict();
    const directory = await ctx.require("directory");
    const listName = l => l.people.map(d => directory.shown(d)).join(", ");
    // A space's: its roles, admins — and NAMED PEOPLE: this person's lists, or a new one chosen from its members.
    const fewer = sp
      ? [
          ["admins", "Admins only"],
          // (A space's roles read with `await`: the same here and in an app's frame, where they cross the bridge.)
          ...((await r?.roles()) ?? []).map(ro => [`role:${ro.id}`, `${ro.name} only`]),
          ...Object.entries((await r?.lists?.()) ?? {}).filter(([, l]) => l.by === me).map(([id, l]) => [`list:${id}`, listName(l).slice(0, 60)]),
          ["list:new", "Chosen people…"],
        ]
      : [];
    const choices = sp
      ? [
          ...((await items.publicIn(sp, kind))
            ? [["public", "Everyone (public)"], ["members", "This space's members"]]
            : [["members", "This space's members (it keeps this app to them)"]]),
          ...fewer,
          // ONLY YOU: yours alone in the space until shared (`share`: with whom, as the space's setting allows).
          ["private", "Only you"],
        ]
      : [["public", "Everyone (public)"], ["followers", "Your followers"], ["friends", "Your friends"], ["private", "Only you"]];
    // WHO CAN COMMENT, and WHO CAN VOTE AND REACT (saves, shares and tags with it) — apart from who sees it, each one choice
    // (`roles.mayWrite`, the one check; owner 12-29: one for each action was too much, and "Nobody" was missing). They start
    // as this person's Settings say ("Permissions": anyone who sees it, unless narrowed there). In a space, as it allows or
    // NARROWER, never wider (`mayWrite` holds an item's rule within its space's). A FORM's comment is an answer to it, a
    // POLL's vote its vote: "Nobody" is no choice there. What shows no comments or votes (a document): not offered.
    // The same people to choose from as in who sees it, a space's own roles too (owner 12-29).
    const kinds = await ctx.require("kinds");
    const acts = (await ctx.require("signals")).interactions().map(a => a.action);
    const parts = kinds.parts(kind);
    const [form, poll, page] = [kind === "form", kind === "poll", !kinds.coedited(kind) && kind !== "wiki"];
    let base = write ?? {};
    let mine = {};
    if (!sp && acts.some(a => !base[a])) {
      const roles = await ctx.require("roles");
      const domain = kinds.policyDomain(kind);
      mine = Object.fromEntries(await Promise.all(acts.map(async a => [a, (await ctx.optional("audience: personalPolicy", roles.personalPolicy(me, domain, a), () => null))?.who ?? "anyone"])));
      if (!write) base = mine;
    }
    const WHO = { "": "Everyone this space allows", anyone: "Anyone who sees it", members: "This space's members", ...Object.fromEntries(fewer), owner: "Its owner only", followers: "Your followers", friends: "Your friends", author: "Only you", nobody: "Nobody" };
    // One choice over `of` (actions). Set apart now (in Settings, or on the item), or to what is not offered: that is kept,
    // and shown as such, until another is chosen — nothing is widened unseen.
    const choice = (name, short, label, of, { nobody = "Nobody" } = {}) => {
      const each = of.map(a => base[a] ?? mine[a] ?? "").map(v => (sp && v === "anyone" ? "" : v)); // (in a space, anyone: whom it allows)
      const now = each.every(v => v === each[0]) ? each[0] : "apart";
      const may = [...(sp ? ["", "members", ...fewer.map(([v]) => v).filter(v => v !== "list:new"), "list:new"] : ["anyone", "followers", "friends"]), ...(nobody ? ["nobody"] : [])];
      if (!may.includes(now)) may.push(now);
      return { name, short, label, of, now, options: may.map(v => [v, v === "nobody" ? nobody : (WHO[v] ?? (write ? "As it is now" : "As in your Settings"))]) };
    };
    const picks = [
      form ? choice("comment", "Answers", "Who can answer", ["comment"], { nobody: null }) : parts.comments && page ? choice("comment", "Comments", "Who can comment", ["comment"], { nobody: "Nobody (comments off)" }) : null,
      poll ? choice("vote", "Votes", "Who can vote", acts.filter(a => a !== "comment"), { nobody: null }) : parts.votes && page ? choice("vote", "Votes and reactions", "Who can vote and react", acts.filter(a => a !== "comment")) : null,
    ].filter(Boolean);
    // (A start not offered here — a draft's, made for another place: the place's own, never the widest.)
    const offered = v => choices.some(([x]) => x === v);
    return { who: choices, at: offered(initial) ? initial : await initialFor(kind, sp), base, picks };
  }
  // CHOSEN PEOPLE of a space: its members ticked, a list made of them (`list` act): its [value, words], or null.
  async function people(sp) {
    const r = await (await ctx.require("roles")).of(sp);
    const picked = await choosePeople(sp, r, await space.me.strict());
    if (!picked?.length) return null;
    const id = await node.newHex(6);
    await r.act({ act: "list", list: id, people: picked });
    const directory = await ctx.require("directory");
    return [`list:${id}`, picked.map(d => directory.shown(d)).join(", ").slice(0, 60)];
  }
  async function picker({ level = "", ...of } = {}) {
    const kinds = await ctx.require("kinds");
    // WHO CAN OPEN IT: a contribution LEVEL (rewards §5a), on top of who sees it.
    // (While levels are not offered: only the one it has already, or none — never dropped unseen, never a new one.)
    const { LEVELS_OPEN } = kinds;
    const levels = [["", "Anyone who sees it"], ["pro", "PRO and VIP"], ["vip", "VIP only"]].filter(([v]) => LEVELS_OPEN || !v || v === level);
    const lsel = h("select", { className: "field", name: "level" }, ...levels.map(([value, textContent]) => h("option", { value, textContent, defaultSelected: value === level })));
    const leveled = levels.length > 1;
    const lnote = h("small", { textContent: "Everyone else sees a public teaser." });
    const lrow = leveled ? h("label", {}, "Who can open it", lsel, lnote) : null;
    lnote.hidden = !lsel.value;
    lsel.addEventListener("change", () => (lnote.hidden = !lsel.value));
    return { ...draw(h, await offer(of), { people: () => people(of.space), above: lrow }), level: () => lsel.value };
  }
  // PICK PEOPLE among a space's members (not this person): a small dialog, ticks; the DIDs chosen, or null.
  function choosePeople(sp, r, me) {
    return new Promise(resolve => {
      const d = h("dialog", { className: "cw-pick" });
      const list = h("div", { style: "display:grid;gap:4px;max-height:50vh;overflow:auto" });
      const directory = ctx.require("directory");
      Promise.all([directory, r.members()]).then(([dir, members]) => list.append(...members.filter(m => m.did !== me).map(m => h("label", { style: "display:flex;gap:8px;align-items:center" }, h("input", { type: "checkbox", value: m.did }), dir.nameEl(m.did)))));
      const ok = h("button", { type: "button", textContent: "Share with these" });
      const no = h("button", { type: "button", textContent: "Cancel" });
      let out = null;
      ok.onclick = () => ((out = [...list.querySelectorAll("input:checked")].map(i => i.value)), d.close());
      no.onclick = () => d.close();
      d.append(h("h3", { textContent: `Who in ${space.shown(sp)}` }), list, h("div", { style: "display:flex;gap:8px;justify-content:flex-end;margin-top:8px" }, no, ok));
      d.onclose = () => (d.remove(), resolve(out?.length ? out : null));
      document.body.append(d);
      d.showModal();
    });
  }
  // NOTHING TO CHOOSE (a space's wiki reads as the space says, a request is everyone's): said in the same place.
  const fixed = value => ({ seen: theme.seen({ public: "Everyone (public)", members: "This space's members" }[value] ?? value), more: null, sel: null, value: () => value, isPublic: () => value === "public", level: () => "", write: () => null });
  return { draw, offer, people, picker, fixed, initialFor, rewrite, withWrite };
}
