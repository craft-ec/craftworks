// AUDIENCE, a component: the ONE choice of who sees an item, for every app that makes one (Board, Videos, Audio,
// Notes, Drive). In YOUR space: everyone (public), your followers, your friends (each a CIRCLE: `circles`), or only
// you. In a SHARED space: its members, or everyone — public
// only while the space lets its app read in public (its policy is the ceiling: members-only = members post and read
// it, nobody makes it public). What it means for where the item is kept is `items`' (`submit({ audience })`).
//
//   const audience = await ctx.require("audience");
//   const a = await audience.picker({ space, kind, initial })   // space: null = yours; kind: what is made ("post",
//                                                               // "movie", "note" …); initial: the choice it starts on;
//                                                               // write: the rule one made already has (Studio)
//   form.append(a.el)
//   a.value()      // "public" | "private" (yours) | "members" (a space's)
//   await audience.initialFor(kind, space)   // the ONE default (the picker starts on it; code making an item uses it)
//   a.isPublic()   // read by everyone (its files are put public)
//   a.level()      // "" (anyone who sees it) | "pro" | "vip": the LEVEL who may open it (rewards §5a) — offered only while
//                  // levels are (`kinds.LEVELS_OPEN`), or for what has one already (`picker({ level })`: a draft's), kept
// THE WRITE RULE an item stores from this control's choices (pure; tested: tools/write-rules.test.mjs): each
// action's own choice ("" = as the one choice), else the one choice — EVERY choice kept, "anyone" too (10-11, measured
// on fx: "anyone" left unwritten as "the default" made the item follow its author's own policy — `author` there —
// while this control showed "Anyone who sees it"). What is shown is what is stored.
export function writeRule(actions, one, each = {}) {
  const w = Object.fromEntries(actions.map(a => [a, each[a] || one]).filter(([, v]) => v));
  return Object.keys(w).length ? w : null;
}
// What an item's META carries of a write rule (pure; the one place `items.submit` decides it): a rule with any choice.
export function withWrite(meta, write) {
  return write && Object.values(write).some(Boolean) ? { ...meta, write } : meta;
}

export async function start(ctx) {
  const [items, space, node] = await Promise.all(["items", "space", "node"].map(n => ctx.require(n)));
  const h = (await ctx.require("theme")).h;
  const css = document.createElement("style");
  css.textContent = `@layer components {
      .cw-aud, .cw-aud .in { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); }
      .cw-aud label { display: grid; gap: 6px; font-size: var(--cw-text-sm); font-weight: 600; }
      .cw-aud select { width: 100%; box-sizing: border-box; padding: 9px 12px; font-weight: 400; font-size: .9375rem; }
      .cw-aud summary { cursor: pointer; font-size: var(--cw-text-sm); color: var(--cw-muted); }
      .cw-aud summary:hover { color: var(--cw-fg); }
      .cw-aud .in { padding-top: var(--cw-space-3); }
      .cw-aud small { color: var(--cw-muted); font-size: var(--cw-text-sm); }
  }`;
  document.head.append(css);

  // THE ONE DEFAULT of who sees a new item (10-21: each app chose its own): in a SPACE, as its setting reads that kind —
  // anyone where it reads it in public, else its members; in its maker's OWN space, as the kind is (`kinds.yoursStartsAs`).
  async function initialFor(kind, sp = null) {
    if (sp && sp.kind !== "account") return (await ctx.optional("audience: publicIn", items.publicIn(sp, kind), () => false)) ? "public" : "members";
    return (await ctx.require("kinds")).yoursStartsAs(kind);
  }
  async function picker({ space: sp = null, kind = "post", initial = null, level = "", write = null } = {}) {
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
          // (A space's roles read with `await`: the same here and in an app's frame, where they cross the bridge.)
          ...((await r?.roles()) ?? []).map(ro => [`role:${ro.id}`, `${ro.name} only`]),
          ["admins", "Admins only"],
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
    const sel = h("select", { className: "field", name: "audience" }, ...choices.map(([value, textContent]) => h("option", { value, textContent })));
    // CHOSEN PEOPLE: the space's members ticked; a list made of them (`list` act) and chosen.
    let was = initial ?? sel.value;
    sel.onchange = async () => {
      if (sel.value !== "list:new") return void (was = sel.value);
      const picked = await choosePeople(sp, r, me);
      // (Set by itself, not by a press: told as a change is, for who shows the choice elsewhere — `publisher`.)
      const told = () => sel.dispatchEvent(new Event("change", { bubbles: true }));
      if (!picked?.length) return (sel.value = was), told();
      const id = await node.newHex(6);
      await r.act({ act: "list", list: id, people: picked });
      const o = h("option", { value: `list:${id}`, textContent: picked.map(d => directory.shown(d)).join(", ").slice(0, 60) });
      sel.querySelector('option[value="list:new"]').before(o);
      sel.value = was = `list:${id}`;
      told();
    };
    // Its starting choice is the select's DEFAULT: a form reset (a composer closing) returns to it, never to the first.
    for (const o of sel.options) o.defaultSelected = o.value === initial;
    if (initial && choices.some(([v]) => v === initial)) sel.value = initial;
    // WHO MAY COMMENT AND VOTE — its own rule (`roles.mayWrite`, the one check), apart from who sees it, as a
    // database's read and write: in your space anyone · your followers · your friends · only you; in a space its
    // members (as its policy allows) · only you.
    // A SPACE's post: as the space allows (its own rule none), or NARROWER — its members, admins, owner, only you (a
    // public post with members-only comments). Never wider: `roles.mayWrite` holds a post's rule within the space's.
    const writes = sp
      ? [["", "Who the space allows"], ["members", "Its members"], ["admins", "Its admins"], ["owner", "Its owner"], ["author", "Only you"]]
      : [["anyone", "Anyone who sees it"], ["followers", "Your followers"], ["friends", "Your friends"], ["author", "Only you"]];
    // ONE choice for every interaction (comment, vote, and each signal's own: react, save, share, tag — `signals`);
    // CUSTOMIZE sets one apart ("" : as the one choice).
    const S = await ctx.require("signals");
    const ACTS = S.interactions().map(a => [a.action, a.label]);
    const wsel = h("select", { className: "field", name: "write" }, ...writes.map(([value, textContent]) => h("option", { value, textContent })));
    const each = Object.fromEntries(ACTS.map(([a]) => [a, h("select", { className: "field", name: `write.${a}` }, h("option", { value: "", textContent: "As above" }), ...writes.map(([value, textContent]) => h("option", { value, textContent })))]));
    const start = (s, v) => { for (const o of s.options) o.defaultSelected = o.value === v; s.value = v; };
    // YOURS starts as your Settings say for this kind ("Permissions"), each action's own beside the one choice.
    if (!sp) {
      const domain = (await ctx.require("kinds")).policyDomain(kind);
      const roles = await ctx.require("roles");
      const mine = await Promise.all(ACTS.map(([a]) => ctx.optional("audience: personalPolicy", roles.personalPolicy(me, domain, a), () => null).then(x => x?.who ?? "anyone")));
      start(wsel, mine[0]);
      ACTS.forEach(([a], i) => start(each[a], mine[i] === mine[0] ? "" : mine[i]));
      // (The one choice made here is for every action: one still as the Settings set it apart follows it — "Only you"
      // chosen, and votes left at the Settings' "Anyone" in a fold, would not be what was asked.)
      wsel.addEventListener("change", () => { for (const s of Object.values(each)) if (s.selectedOptions[0]?.defaultSelected) s.value = ""; });
    }
    // ONE MADE ALREADY: as its own rule says.
    if (write) {
      const its = ACTS.map(([a]) => (writes.some(([v]) => v === write[a]) ? write[a] : ""));
      start(wsel, its[0]);
      ACTS.forEach(([a], i) => start(each[a], its[i] === its[0] ? "" : its[i]));
    }
    const custom = h("details", {}, h("summary", { textContent: "Set each one apart" }), h("div", { className: "in" }, ...ACTS.map(([a, label]) => h("label", {}, label, each[a]))));
    // WHO CAN OPEN IT: a contribution LEVEL (rewards §5a), on top of who sees it.
    // (While levels are not offered: only the one it has already, or none — never dropped unseen, never a new one.)
    const { LEVELS_OPEN } = await ctx.require("kinds");
    const levels = [["", "Anyone who sees it"], ["pro", "PRO and VIP"], ["vip", "VIP only"]].filter(([v]) => LEVELS_OPEN || !v || v === level);
    const lsel = h("select", { className: "field", name: "level" }, ...levels.map(([value, textContent]) => h("option", { value, textContent, defaultSelected: value === level })));
    const leveled = levels.length > 1;
    const lnote = h("small", { textContent: "Everyone else sees a public teaser." });
    // WHO SEES IT is always shown; the rarer two are folded away, the line saying what they are set to.
    const words = h("summary", {});
    const said = x => x.selectedOptions[0].textContent;
    const say = () => {
      const plain = !lsel.value && !wsel.selectedIndex && !Object.values(each).some(x => x.value);
      words.textContent = plain ? "More choices" : `${leveled ? `Opened by: ${said(lsel)} · ` : ""}Comments and votes: ${said(wsel)}${Object.values(each).some(x => x.value) ? ", some set apart" : ""}`;
      lnote.hidden = !lsel.value;
    };
    const more = h("details", {}, words, h("div", { className: "in" }, ...(leveled ? [h("label", {}, "Who can open it", lsel), lnote] : []), h("label", {}, "Who may comment, vote and share", wsel), custom));
    more.addEventListener("change", say);
    more.addEventListener("toggle", say); // (a form reset sets them back and says nothing)
    say();
    const el = h("div", { className: "cw-aud" }, h("label", {}, "Who sees it", sel), more);
    return {
      el,
      // (For a form that puts the choice beside its button, and the rest elsewhere: the two apart.)
      sel,
      more,
      value: () => sel.value,
      isPublic: () => sel.value === "public",
      level: () => lsel.value,
      // The write rule ({ comment, vote, react, … }): each action's own choice, else the one choice — only what differs
      // from the space's own (nothing to set on the item: null).
      write: () => {
        return writeRule(ACTS.map(([a]) => a), wsel.value, Object.fromEntries(ACTS.map(([a]) => [a, each[a].value])));
      },
    };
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
  return { picker, initialFor, writeRule, withWrite };
}
