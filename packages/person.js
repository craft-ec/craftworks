// PERSON, a component: what can be done with a person, from wherever their name is shown (a message, a member list, a
// conversation, a mail). PERSONAL — message them, friend, follow, their posts, hide (their items unseen here), block (hidden, and
// their welcomes, mail and requests refused) — and, in a SPACE where this person may, as its admin or moderator: their
// role, remove (back by an invite), ban (never back until unbanned). UI only: the links are `edge.people`'s, friend
// requests and direct conversations `conversation`'s, roles `roles`', removals and bans `moderation`'s.
//
//   const person = await ctx.require("person");
//   person.open(anchor, did, { space })   // a menu by `anchor` (the name clicked); `space`: the one it was clicked in
//   person.standing(did)                  // an element: who vouches for them (docs/REPUTATION.md §8)
//   person.openSpace(anchor, desc)        // a SPACE's card (its name clicked): about, members, apps, Join · Open
//   await person.mentionable("pa", { extra })  // PEOPLE TO MENTION ([{ did, shown }]): the space open's members, this
//                                            // account's conversations, friends and followed, and `extra` (a room's)
//   person.openMention(anchor, { did, typed })  // a MENTION clicked: their card (`typed`: an old `name#abc123`)
export async function start(ctx) {
  const [edge, conversation, directory, roles, moderation, space, vouch, reputation, theme] = await Promise.all(["edge", "conversation", "directory", "roles", "moderation", "space", "vouch", "reputation", "theme"].map(n => ctx.require(n)));
  const style = document.createElement("style");
  style.textContent = `@layer components {

    /* Above every panel and menu (the spaces panel is 70): a card opened from one shows over it. */
    .cw-person { position: fixed; z-index: 90; width: 280px; background: var(--cw-surface); color: var(--cw-fg); border: 1px solid var(--cw-line);
      border-radius: var(--cw-radius); box-shadow: var(--cw-shadow-lg); padding: var(--cw-space-3); display: grid; gap: var(--cw-space-2); font-size: var(--cw-text-sm); }
    .cw-person h3 { margin: 0; font-size: 1rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-person .id { color: var(--cw-muted); font-size: var(--cw-text-xs); word-break: break-all; cursor: copy; }
    .cw-person .head { color: var(--cw-muted); font-size: var(--cw-text-xs); letter-spacing: .08em; text-transform: uppercase; margin-top: var(--cw-space-1); }
    .cw-person .grid { display: flex; flex-wrap: wrap; gap: 6px; }
    .cw-person button, .cw-person select { font: inherit; border: 1px solid var(--cw-line); background: none; color: var(--cw-fg); border-radius: var(--cw-radius-sm);
      padding: 3px var(--cw-space-2); cursor: pointer; }
    .cw-person button:hover { background: var(--cw-hover); }
    .cw-person button.main { background: var(--cw-accent); color: var(--cw-accent-fg); border-color: transparent; }
    .cw-person button.on { background: var(--cw-pressed); }
    .cw-person button.danger { color: var(--cw-danger); }
    .cw-standing { display: grid; gap: 2px; font-size: var(--cw-text-xs); color: var(--cw-muted); }
    .cw-standing p { margin: 0; }
    .cw-standing .say { color: var(--cw-fg); font-size: var(--cw-text-sm); }
    .cw-standing .say .cw-vouched { margin-left: 0; }
    .cw-standing .voucher { color: var(--cw-accent); cursor: pointer; }
    .cw-person .said { color: var(--cw-danger); font-size: var(--cw-text-xs); min-height: 1em; margin: 0; }
}`;
  document.head.append(style);
  const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids.filter(k => k != null && k !== false));
    return e;
  };
  let openBox = null;
  const close = () => {
    openBox?.remove();
    openBox = null;
  };
  addEventListener("keydown", e => e.key === "Escape" && close());
  addEventListener("mousedown", e => openBox && !openBox.contains(e.target) && close(), true);
  addEventListener("hashchange", close);

  // WHERE A PERSON STANDS (docs/REPUTATION.md §8), an element filled in as it is read: their level in words, who vouches
  // for them (each opening their card) — those this person knows first — and, with `note`, the spaces both are in
  // (worked out here, told to nobody).
  const SHOWN = 6; // vouchers named; the rest counted
  const COMMON = 20; // of this person's spaces, looked through at most
  // (A VIEW: drawn again when a vouch arrives, never left as it stood when the card was opened.)
  function standing(did, { note = false } = {}) {
    const box = el("div", { className: "cw-standing" });
    const names = dids =>
      dids.flatMap((d, i) => [i ? ", " : "", directory.nameEl(d, "span", { role: "button", className: "voucher", onclick: e => open(e.currentTarget, d) })]);
    let shared = null; // the spaces both are in: worked out once a card
    const common = async spaces => {
      const both = [];
      for (const s of spaces.filter(s => s.kind === "server").slice(0, COMMON)) if ((await conversation.members(s)).includes(did)) both.push(space.shown(s));
      return both;
    };
    ctx.view(box, {
      read: async () => {
        const [r, me, people, spaces] = await Promise.all([reputation.of(did), space.me.strict(), edge.people(), space.mine()]);
        const self = did === me;
        const known = new Set([...people.list("friend"), ...people.list("follow"), ...spaces.filter(s => s.kind === "direct").map(s => s.with)]);
        const by = r.by.map(b => b.did);
        return {
          say: (self && !r.by.length && !r.start && !r.unread ? "Nobody has vouched for you yet" : reputation.say(r)) + (by.includes(me) ? ", you among them" : ""),
          level: r.level,
          yours: by.filter(d => known.has(d)),
          others: by.filter(d => !known.has(d) && d !== me),
          among: by.includes(me),
          both: note && !self ? await (shared ??= common(spaces)) : [],
          state: { s: r.unread ? "unknown" : "present" }, // (not everyone read: read again by itself)
        };
      },
      draw: ({ say, level, yours, others, among, both }) => {
        const some = (label, dids) => (dids.length ? [el("p", {}, label, ...names(dids.slice(0, SHOWN)), dids.length > SHOWN ? ` and ${dids.length - SHOWN} more` : "")] : []);
        box.replaceChildren(
          el("p", { className: "say" }, ...(level ? [el("span", { className: `cw-vouched${level === "wide" ? " wide" : ""}` }, theme.icon(level === "wide" ? "vouchedwide" : "vouched")), " "] : []), say),
          ...some("People you know: ", yours),
          ...some(yours.length || among ? "Others: " : "By ", others),
          ...(both.length ? [el("p", { textContent: `In ${both.length} space${both.length === 1 ? "" : "s"} with you: ${both.slice(0, 3).join(", ")}${both.length > 3 ? " and more" : ""}` })] : []),
        );
      },
      looks: { loading: () => el("p", { className: "say", textContent: "Reading who vouches for them…" }), failed: "Could not read who vouches for them" },
    });
    return box;
  }

  async function open(anchor, did, { space: sp = null } = {}) {
    close();
    const me = await space.account.strict();
    if (!me) return;
    const box = el("div", { className: "cw-person", role: "dialog" });
    openBox = box;
    const at = anchor.getBoundingClientRect();
    document.body.append(box);
    // (Whole on the page, a phone's too, and again as it fills: who vouches is read after it is drawn.)
    const place = () => {
      box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - box.offsetWidth - 8))}px`;
      box.style.top = `${Math.max(8, Math.min(at.bottom + 6, innerHeight - box.offsetHeight - 8))}px`;
    };
    place();
    new ResizeObserver(place).observe(box);
    const said = el("p", { className: "said" });
    // Roles, removal and bans only in a SHARED space (a server): a conversation is between equals.
    const shared = sp && (sp.parent ?? sp).kind === "server" ? sp.parent ?? sp : null;
    const [people, r, handle] = await Promise.all([edge.people(), shared ? roles.of.strict(shared) : null, directory.handle.strict(did)]);
    const mod = shared ? await moderation.of(shared) : null;
    // A button that does something, then redraws; `confirm`: a lasting act asks again on the button itself.
    const act = (label, run, cls = "", confirm = null) => {
      let armed = false;
      const b = el("button", { type: "button", className: cls, textContent: label });
      b.onclick = async () => {
        if (confirm && !armed) {
          armed = true;
          b.textContent = `Confirm: ${confirm}`;
          return;
        }
        b.disabled = true;
        said.textContent = "";
        try {
          await run();
          if (openBox === box) draw();
        } catch (e) {
          said.textContent = `${label}: ${ctx.say(e)}`;
          b.disabled = false;
        }
      };
      return b;
    };
    const toggle = (rel, on, off) => act(people.is(rel, did) ? off : on, () => people.set(rel, did, !people.is(rel, did)), people.is(rel, did) ? "on" : "");

    // FLAG, as everywhere (`moderation.lists`: your public list).
    const flagToggle = async (kind, ref, label) => {
      const lists = await moderation.lists();
      const on = lists.isFlagged(kind, ref);
      return act(on ? "Flagged · unflag" : label, () => lists.setFlagged(kind, ref, !on), on ? "on" : "");
    };
    async function draw() {
      const self = did === me.id;
      // OPEN: their HOME (their personal space: its apps), never one app of it.
      const posts = act("Open", () => {
        close();
        location.hash = self ? "#/" : `#/u/${did}`;
      }, "main");
      const personal = self
        ? [el("p", { className: "id", textContent: "This is you." }), el("div", { className: "grid" }, posts)]
        : [
            el(
              "div",
              { className: "grid" },
              act(
                "Message",
                async () => {
                  const c = await conversation.direct(did);
                  close();
                  location.hash = `#/chat/${c.id}`;
                },
              ),
              people.is("friend", did)
                ? act("Friends ✓", () => conversation.unfriend(did), "on", "unfriend")
                : people.is("asked", did)
                  ? el("button", { type: "button", textContent: "Friend request sent", disabled: true })
                  : act("Add friend", () => conversation.befriend(did)),
              toggle("follow", "Follow", "Following ✓"),
              // VOUCH (docs/REPUTATION.md §8): public, at most 10, taken back here too.
              vouch.has(did)
                ? act("Vouched ✓ · withdraw", () => vouch.set(did, false), "on")
                : act("Vouch", () => vouch.set(did, true), "", `vouch for someone you know? Everyone can see it. ${vouch.BUDGET} people at most`),
              act("Mail", () => (close(), (location.hash = `#/mail/to/${encodeURIComponent(did)}`))),
              posts,
              toggle("modlist", "Use their moderation list", "Their list applies ✓"),
            ),
            el(
              "div",
              { className: "grid" },
              // HIDE (private, everywhere) and FLAG (public: your list, Discover) — as on an item and a space.
              toggle("hide", "Hide everything they post", "Hidden · show again"),
              await flagToggle("person", did, "Flag author"),
              people.is("block", did) ? act("Blocked · unblock", () => people.set("block", did, false), "on") : act("Block", () => people.set("block", did, true), "danger", "block them"),
            ),
          ];
      const server = [];
      if (r && !self) {
        const mine = r.role(me.id);
        const theirs = r.role(did);
        const rows = [];
        if (mine === "owner" && theirs && theirs !== "owner") {
          const sel = el("select", {}, ...["member", "admin"].map(v => el("option", { value: v, textContent: `role: ${v}`, selected: v === theirs })));
          sel.onchange = () => r.grant(did, sel.value).then(() => r.refresh()).then(draw, e => (said.textContent = ctx.say(e)));
          rows.push(sel);
        } else if (theirs) rows.push(el("span", { textContent: `role: ${theirs}` }));
        if (r.mayTakeOut(me.id, did)) {
          if (theirs) rows.push(act("Remove", () => mod.remove(did), "danger", "remove"));
          rows.push(r.banned(did) ? act("Banned · unban", () => mod.unban(did), "on") : act("Ban", () => mod.ban(did), "danger", "ban"));
        }
        if (rows.length) server.push(el("div", { className: "head", textContent: `In ${(sp.parent ?? sp).name}` }), el("div", { className: "grid" }, ...rows));
      }
      // REPUTATION (docs/REPUTATION.md): computed from everyone's vouches — filled in when the crawl answers.
      const rep = standing(did, { note: true });
      box.replaceChildren(
        el("h3", { textContent: directory.shown(did, handle) }),
        el("div", { className: "id", textContent: did, title: "Copy the id", onclick: () => theme.copy(did) }),
        rep,
        ...personal,
        ...server,
        said,
      );
    }
    draw();
  }

  // A SPACE's CARD (the same card, for a space): its name, what it says it is (its `about`), its members and apps, and
  // Join · Requested · Open (`join-button`) — Open: its HOME (its apps), never one app of it.
  async function openSpace(anchor, desc) {
    close();
    const box = el("div", { className: "cw-person", role: "dialog" });
    openBox = box;
    const at = anchor.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - 296))}px`;
    box.style.top = `${Math.min(at.bottom + 6, innerHeight - 320)}px`;
    document.body.append(box);
    box.replaceChildren(el("h3", { textContent: space.shown(desc) }), el("p", { className: "id", textContent: "Reading it…" }));
    const mine = (await space.mine.strict()).some(s => s.id === desc.id);
    const pr = mine ? await roles.of.strict((await space.mine.strict()).find(s => s.id === desc.id)) : await roles.ofPublic.strict(desc);
    await pr.settled;
    const about = pr.config?.("space", "about", "") ?? "";
    const apps = ctx.apps.filter(a => (a.views ?? []).includes("shared") && !a.always && pr.apps().includes(a.route.slice(1)));
    const n = pr.members().length;
    const join = await (await ctx.require("join-button")).control(desc, { open: `#/s/${desc.id}`, policy: pr.policy("", "join") });
    // Its MAIL, where its owner turned it on: written to from here, member or not.
    const mailable = await ctx.optional("person: conversation.mail.accepts", conversation.mail.accepts(desc.id), () => false);
    // HIDE (private, everywhere) and FLAG (public: your list, Discover) the whole space — as a post and an author.
    const lists = await moderation.lists();
    const hideFlag = () =>
      el(
        "div",
        { className: "grid" },
        act0(lists.isHidden({ space: desc.id }) ? "Hidden · show again" : "Hide space", async e => (await lists.setHidden({ space: desc.id }, !lists.isHidden({ space: desc.id })), e.target.closest(".grid").replaceWith(hideFlag()))),
        act0(lists.isFlagged("space", desc.id) ? "Flagged · unflag" : "Flag space", async e => (await lists.setFlagged("space", desc.id, !lists.isFlagged("space", desc.id)), e.target.closest(".grid").replaceWith(hideFlag()))),
      );
    if (openBox !== box) return;
    box.replaceChildren(
      el("h3", { textContent: space.shown(desc) }),
      about ? el("p", { textContent: String(about).slice(0, 400) }) : el("p", { className: "id", textContent: "A space." }),
      el("p", { className: "id", textContent: `${n} member${n === 1 ? "" : "s"} · ${apps.map(a => `${a.icon ?? ""} ${a.name}`).join("  ") || "no apps yet"}` }),
      el("div", { className: "grid" }, act0("Open", () => (close(), (location.hash = `#/s/${desc.id}`)), "main"), mailable ? act0("Mail", () => (close(), (location.hash = `#/mail/to/${encodeURIComponent(`space:${desc.id}`)}`))) : null),
      join,
      mine ? null : hideFlag(),
    );
  }
  const act0 = (label, run, cls = "") => el("button", { type: "button", className: cls, textContent: label, onclick: run });

  // MENTIONS — one way everywhere (a message, a post, a comment, a note, a mail): written `[@name#abc123](person:DID)`
  // by every composer (`md-editor`), drawn by `markdown` as a link that opens their card here.
  async function mentionable(q = "", { extra = [] } = {}) {
    const me = await space.me.strict();
    const dids = new Set(extra);
    const mine = await space.mine();
    for (const s of mine) if (s.kind === "direct" && s.with) dids.add(s.with);
    const here = mine.find(s => s.id === ctx.space && s.kind === "server");
    if (here) for (const d of await conversation.members(here)) dids.add(d);
    const people = await ctx.optional("person: edge.people", edge.people(), () => null);
    for (const rel of ["friend", "follow"]) for (const d of people?.list(rel) ?? []) if (String(d).startsWith("did:craftec:")) dids.add(d);
    dids.delete(me);
    const all = await Promise.all([...dids].map(async did => ({ did, shown: directory.shown(did, await directory.handle(did)) })));
    q = String(q).toLowerCase();
    return all.filter(p => p.shown.toLowerCase().includes(q)).sort((a, b) => a.shown.toLowerCase().startsWith(q) === b.shown.toLowerCase().startsWith(q) ? a.shown.localeCompare(b.shown) : a.shown.toLowerCase().startsWith(q) ? -1 : 1);
  }
  async function openMention(anchor, { did = null, typed = null } = {}) {
    // An old `name#abc123`: among the people this account knows (`conversation.person`), else everyone mentionable
    // here and this person themselves, by the id's start.
    const short = String(typed ?? "").split("#")[1] ?? "";
    const byStart = async () => {
      const me = await space.me.strict();
      const all = [...(await ctx.optional("person: mentionable", mentionable(""), () => [])).map(p => p.did), me].filter(d => d && d.replace(/^did:craftec:/, "").startsWith(short));
      return all.length === 1 ? all[0] : null;
    };
    const who = did ?? (await conversation.person(typed)) ?? (short ? await byStart() : null);
    if (!who) return;
    const sp = (await space.mine()).find(s => s.id === ctx.space) ?? null;
    return open(anchor, who, { space: sp });
  }
  return { open, openSpace, standing, close, mentionable: ctx.total("person.mentionable", () => [], mentionable), openMention };
}
