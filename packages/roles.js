// ROLES, a capability: who holds what authority IN A SPACE (a server, a direct conversation — any space; a channel is
// its parent's). Roles are per space: holding one never crosses spaces. Built in, for now:
//   owner   everything; first the one who made the space (its id proves it: `space.owner`), then whom they hand it to
//   admin   invite (by id or code), make and delete channels, hide others' items, remove members, add and remove apps
//   member  post, invite (by id or code)
// Authority changes by ACTS in the space's table `acts` (each member's own feed). An act counts only if its signer's
// role allowed it at that point: every reader replays the acts in one order (when made, then id) from the owner — the
// same answer on every node. The acts are a DAG (`Gov::stamp`): each names the acts its writer had seen and is
// timed after them, so the order is causal whoever's clock is behind, and a reader knows when it lacks one. The signer of an act, or of any row, is the WRITER of the feed it is in (a feed's rows
// carry their writer, which nobody else can write as); a writer is a node, and the space's group says whose.
//
//   const r = await roles.of(sp)
//   r.role(did)              // "owner" | "admin" | "member" | null (not a member, or removed)
//   r.can(did, "moderate")   // may that person do it: post | invite | channels | moderate | remove | apps | roles |
//                            // grant — by their base role and every COMPOSED role they hold
//   r.roles()                // the roles composed here: [{ id, name, perms }] (a `role` act: { role, name, perms };
//                            // { role, on: false } deletes it) — by who may `roles`, carrying only what they may
//   r.held(did)              // the composed roles a person holds (an `assign` act: { did, role, on })
//   r.passes(who, did)       // does that person pass a rule's who ("role:<id>": its holders, the owner and admins)
//   r.author(row)            // the DID that wrote a row (from its version id), or null for a node not known here
//   r.members()              // [{ did, role }], this space's people as its group has them now
//   r.left                   // this node was removed from the space
//   r.acts("hide")           // the acts of a kind that COUNTED, in order (`r.acts()`: all of them — the space's log)
//   r.missing()              // acts other acts name that this reader does not have (its view of the space is short)
//   r.owner                  // who owns it now (a `transfer` act hands it on)
//   r.invites()              // the invite codes in force: [{ code, by, at, expires, uses, admitted }]
//   r.enabled()              // the CAPABILITIES its owner enabled (ARCHITECTURE §1, "The desktop"): its domains
//                            // (text, video, chat, wiki, vote …) and features (comments, reactions, mail) — the one
//                            // list the space keeps; `r.enable(cap, on)` changes it (an `app` act naming the capability)
//   r.apps()                 // the APPS that show it: each whose manifest `needs` it enables (none: Home and settings)
//   ACCESS, like row-level security: POLICIES `{ path, action, who }` (a `policy` act, by who may `apps`; `read` by
//   the owner only), INHERITED along the path — an item (`board/p/<id>`), a container (`chat/<channel>`), an app
//   (`board`), the space (""): the most specific wins, else its parent's, else the default. Actions: read, post,
//   comment, vote, edit, join, invite. Who: anyone | members | admins | owner | nobody. Defaults: every action `members`
//   (join `members`: by an invite from one). Time-aware: an item is judged by the policy in force when it was made.
//   r.policy(path, action, at?)   // the effective `who`
//   r.allows(action, did, path, at?)   // may that person do it there (then)
//   r.config(app, key, dflt) // an APP's content setting (a `config` act; e.g. Board's rules) — not access
//                            // Chat `post`, Board `post` and `rules`, Notes `edit`
//   r.allows(app, did, key, at) // may that person do it in that app here — as the setting was at `at` (an item's time:
//                            // a change never hides what came before it): "everyone" (a member) or "admins"
//   await r.act({ act: "grant", did, role })   // an act, as this person (refused here if it would not count)
//   await r.grant(did, role)  r.onChange(fn)  r.settled
//   r.isPublic()             // an app of the space reads in public (`config` read: "public"): its acts are public too
//   (A PUBLIC space's counted acts copied into its public acts — `pub-acts`, what a reader outside needs to know whose
//   posts count — are its owner's NODE's: `acts::published`, G2c 4a.)
//   await roles.ofPublic(desc)  // a space seen from OUTSIDE (`desc`: { id, name, governance }): its public acts only —
//                            // its writers found from its owner (the id proves them) and the roster, each DID's devices
//                            // from its card; the same `r` to read by (role, author, config, allows, members, acts)
// ACTS NEVER MADE PUBLIC, whatever the space: an invite's code is a bearer secret.
const SECRET_ACTS = new Set(["invite", "revoke-invite"]);
export async function start(ctx) {
  const [space, storage, node, directory, K, S] = await Promise.all(["space", "storage", "node", "directory", "kinds", "signals"].map(n => ctx.require(n)));
  const { Fault } = await ctx.require("fault");

  // THE REPLAY and its rules are the core's (`Governance`, the one implementation: the identity delegate reads a
  // space by it too). What is gathered here: the acts' rows, the group's members, each member's devices.
  const G = node.glue.Governance;
  const ACTIONS = G.actions();
  // WHICH POLICY GOVERNS a domain (THE ONE resolver, for every app and every action): its domain's own (`kinds`:
  // text, video, audio, note, caption, file …), else the space's. `DOMAINS`: every domain a policy can name.
  const DOMAINS = ["text", "video", "audio", "image", "book", "caption", "note", "file", "chat", "form", "wiki", "vote", "bundle", "doc", "sheet", "slides", "link"];
  // A space's CAPABILITIES: what its owner enables — its domains and the features on them. Apps compose from these:
  // an app shows the space when the space enables what the app `needs` (its manifest entry), and draws only what is on.
  const FEATURES = ["comments", "reactions", "mail", "contact"];
  const CAPABILITIES = [...DOMAINS, ...FEATURES];
  // BASE (owner 10-13): what every space has from its first member and never turns off — its people (contact: the
  // members), chat and mail (the basic ways to reach it; Form's answers go by its mail).
  const BASE = ["chat", "mail", "contact"];
  // The apps a list of enabled names opens: each app whose `needs` are all on (and, until the reset, an app turned on
  // by its own name by an older act).
  // An OLDER act that turned on an APP by its name (before capabilities): what that app needs counts as enabled.
  const legacyCaps = on => (ctx.apps ?? []).filter(a => on.includes(a.route.slice(1)) && !CAPABILITIES.includes(a.route.slice(1))).flatMap(a => a.needs ?? []);
  const appsFor = on => {
    const caps = new Set(on);
    return (ctx.apps ?? [])
      .filter(a => ((a.needs ?? []).length && a.needs.every(n => caps.has(n))) || caps.has(a.route.slice(1)))
      .map(a => a.route.slice(1))
      .sort();
  };
  // A member's credential (hex): `CWMB ‖ did ‖ signer ‖ writer ‖ MLS key ‖ signature` (the identity's format; MLS
  // checked the signature when it admitted it).
  const newId = () => node.newHex(8);

  const spaces = new Map();
  const outside = new Map();
  // (A view that failed to open is not kept: R4.)
  const ofPublic = desc => ctx.cache(outside, desc.id, () => open(desc, { outside: true }));
  // (A PUBLIC SPACE this account owns LISTED in Discover is its owner's NODE's — `acts::listing`, G2c 4a: on a whole
  // picture of its acts, whichever device made it public.)
  function of(sp) {
    // (NO SPACE given: said, with its caller — 10-30, a person's Drive: "can't access property \"outside\", sp is null".)
    if (!sp) {
      const e = Object.assign(new Error("roles.of: no space given"), { kind: "refused" });
      ctx.log("roles", { what: `roles.of: no space given — called from ${String(e.stack).split("\n").slice(1, 6).join(" | ")}` });
      throw e;
    }
    // A space READ FROM OUTSIDE (`where`'s, `outside: true`: its public description): its public acts only.
    if (sp.outside) return ofPublic(sp);
    sp = sp.parent ?? sp;
    return ctx.cache(spaces, sp.id, () => open(sp));
  }

  // A SPACE REFUSED TO SOMEONE OUTSIDE (`openLater`, from `where`): what they read of its rules was read once, and a space
  // being opened to all has its acts written one after another. (12-30, k179: Notes opened in the second a space was made
  // public said "for its members" until a reload.) So its public acts are followed from then on, and the page is shown again
  // (`craftworks:reopen`) once they open the app, while it is still that space's.
  function lookOn(id, { opens, onChange, follow }) {
    const wanted = new Map(); // app → domain
    let followed = null, shows = false;
    const shownAgain = async () => {
      const fault = await ctx.require("fault");
      const look = () => {
        if (![...wanted].some(([app, domain]) => opens(app, domain))) return false;
        // (Not under someone logging in: their dialog first.)
        if (document.querySelector(".auth-dialog, dialog[open]")) throw new fault.Fault("not-yet", "a dialog is open");
        wanted.clear();
        return location.hash.includes(id);
      };
      if (await fault.attempt("roles", "a space opened to all", look, { policy: { "not-yet": { tries: 200, wait: () => 3000, report: "never" } } })) dispatchEvent(new CustomEvent("craftworks:reopen"));
    };
    const followedNow = () => (followed ??= ctx.background("roles: a space looked at again", follow()));
    const check = () => wanted.size && ctx.background("roles: a space opened to all", shownAgain());
    return {
      look: (app, domain) => {
        wanted.set(app, domain);
        if (!shows) onChange(check);
        shows = true;
        return void followedNow().then(check);
      },
      followedNow,
    };
  }

  // WHO WROTE THE PUBLIC ACTS of a space seen FROM OUTSIDE: its members are the roster; each one's devices are writers,
  // whose public acts are read — until no new member turns up (`widen`).
  function fromOutside({ sp, out, pubName, pubActs, pubDeparted, actWriters, roster, learnt, replay }) {
    const known = new Set();
    let mapped = new Map(); // (who wrote, as `authors` last read it)
    let departedAsked = false;
    async function widen() {
      if (!out) return;
      for (;;) {
        const fresh = [...roster()].filter(d => !known.has(d));
        // (ITS DEPARTED RECORD is made only once somebody left or a device was dropped, and says something only of a writer
        // who is nobody's device now (`account::writers`: a current one is never capped). So it is asked for when one of
        // the acts' writers is such, never to find out. 01-02, live v531: 26 of 26 asked for in one page were not
        // answered in 30 s, and each space's rules waited a moment for its own.)
        const unknown = !fresh.length && !departedAsked && actWriters.some(w => !mapped.has(w));
        if (!fresh.length && !unknown) return;
        fresh.forEach(d => known.add(d));
        // (LISTED writers only — the space's public acts bag: who wrote a public act. A member's device that never
        // wrote one has no such feed, and is never looked up: 10-25, owner — "it either is there or not".)
        if (unknown) (departedAsked = true), await pubDeparted.add(actWriters);
        await authors();
      }
    }
    // WHO WROTE: the one map (`storage.writersOf`) — the roster's devices, and its departed writers capped where they
    // stood; the public acts read from exactly those (a writer the map does not know authors nothing). Again whenever
    // the departed record changes (it may arrive after the acts).
    async function authors() {
      const w = await storage.writersOf(sp, { roster: [...known], departedRows: [...pubDeparted.rows(), ...pubDeparted.each()] });
      mapped = w.byNode;
      learnt(w);
      const caps = new Map([...w.byNode].filter(([, x]) => x.caps).map(([n, x]) => [n, x.caps[pubName]]).filter(([, c]) => typeof c === "number"));
      await pubActs.add([...w.byNode.keys()].filter(n => actWriters.includes(n)), caps);
      replay();
    }
    return { widen, authors };
  }

  async function open(sp, { outside: out = false } = {}) {
    // THE ACTS: the sealed ones, then the PUBLIC ones, EACH WRITER's OWN rows (`each`): an act is its writer's word, and
    // another's row under its key is another act (the same act in both — a copy — counts once: the replay's rule, the
    // node's too). From outside, only the public ones, read from the writers found so far.
    const pubName = space.tableOf(sp, "pub-acts");
    const index = await ctx.require("index");
    const [first, me, sealedActs, pubActs] = await Promise.all([
      space.owner.strict(sp),
      space.account.strict(),
      out ? null : storage.table(space.tableOf(sp, "acts"), sp),
      out ? storage.readOnly(pubName, []) : storage.table(pubName, sp),
    ]);
    const t = {
      rows: () => [...(sealedActs?.each() ?? []), ...pubActs.each()],
      onChange: f => (sealedActs?.onChange(f), pubActs.onChange(f)),
      settled: Promise.all([sealedActs?.settled, pubActs.settled]),
      // Read or not (R5): the narrowest of its tables' states — "unknown" while any is, never "none" for unread.
      get state() {
        const ss = [sealedActs, pubActs].filter(Boolean).map(x => x.state ?? { s: "present" });
        return ss.find(x => x.s === "unknown") ?? ss.find(x => x.s === "unreadable") ?? { s: "present" };
      },
      decided: async () => (await Promise.all([sealedActs?.decided?.(), pubActs.decided?.()]), t.state),
    };
    // THE ACTS' DAG — what a new act names and when it is timed, which named acts are not here — is the replay's
    // (`Gov::stamp` / `Gov::missing`: the node writes acts by the same stamp).
    // (WHERE THE ACTS STOOD of one a role is taken from (`stood`): said only from a list read whole — an act of theirs not
    // read here would be taken for one written later.)
    const stamp = a => {
      const v = JSON.parse(gv.stamp(JSON.stringify(a), Date.now()));
      if (!listWhole) delete v.stood;
      return v;
    };
    const missingOf = have => JSON.parse(gv.missing(JSON.stringify([...have])));
    // MEMBERS: each member of the group (one per DID), where its credential is really that DID's: signed by the data
    // key its key log names (a credential names any DID it likes; the key log says whose it is). WRITERS: each of their
    // devices → the DID. Members who left stay known (what they wrote is still theirs): learned from the group as it
    // was when seen, and from the removals that name them.
    const writers = new Map();
    // (Told when the map GROWS — a writer learned: what judged their rows before judges again, `onWriters`.)
    const onWriters = [];
    // (`known`: from the one map, `writersOf` — it corrects what only an act named, `learned`.)
    const learnWriter = (n, did, known = false) => (known ? writers.get(n) !== did : !writers.has(n)) && (writers.set(n, did), true);
    const told = grew => grew && onWriters.forEach(f => f());
    let devicesUnread = [];
    let group = [];
    let left = false;
    // The group READ at least once (owner 10-08: a space showed "0 members" while its keys were still arriving).
    let groupRead = false;
    // MEMBERS and WRITERS: the one map (`storage.writersOf` — members whose credential is really theirs, their devices,
    // and the space's DEPARTED writers, a dropped device's rows its author's up to where it stood; owner 10-16).
    // THE REPLAY's state (below): the list as its acts say it — read by `learn` too.
    let gv = null;
    let counted = [];
    let owner = first;
    let roster = new Set(first ? [first] : []);
    let bans = new Set();
    let gone = new Set();
    // Whether the list was read WHOLE at the last replay (no act named and not here; the acts decided — I6).
    let listWhole = false;
    const learn = async () => {
      // THE LIST tells the storage whose devices write (`storage.setRoster`): their feeds gathered, the list widened.
      storage.setRoster(sp.id, [...roster]);
      // (Who wrote each act — the acts' writers: a self-joiner's device, named in the writers bag, authors its own `join`.)
      const w = await storage.writersOf(sp, { name: space.tableOf(sp, "acts") });
      group = [...roster].map(did => ({ did }));
      groupRead = t.state?.s === "present" || t.state?.s === "absent";
      told([...w.byNode].map(([n, x]) => learnWriter(n, x.did, true)).some(Boolean));
      // Members whose DEVICES did not read (`account::devices_step`'s why): their acts not looked for — the list short.
      devicesUnread = [...new Set(group.map(m => m.did))].map(d => [d, directory.devicesWhy(d)]).filter(([, why]) => why).map(([d, why]) => `${d}: ${why}`);
      (await ctx.require("lifecycle")).logOnce("roles", sp.id, `${sp.name ?? sp.id.slice(0, 8)}: its list — ${group.length} listed, ${w.byNode.size} writer device(s)${left ? " (this node removed)" : ""}`);
    };
    if (!out) await learn();
    const author = row => (row?.id ? (writers.get(row.id.slice(0, 64)) ?? null) : null);

    // THE REPLAY: the acts in order, each kept only if its signer could (the core's `Governance`).
    function replay() {
      const rows = t.rows().map(r => [r.key, r.value, r.id ? r.id.slice(0, 64) : null]);
      const next = G.replay(JSON.stringify(rows), JSON.stringify(Object.fromEntries(writers)), first ?? undefined, Date.now());
      gv?.free();
      gv = next;
      counted = JSON.parse(gv.counted());
      // A removed member's nodes, named by the removal: their rows stay theirs — by a removal that COUNTED, no other.
      const named = new Set(counted.filter(a => ["remove", "ban", "leave"].includes(a.act) && Array.isArray(a.nodes)).flatMap(a => a.nodes.map(n => `${n}|${a.did}`)));
      told(JSON.parse(gv.learned()).filter(([n, d]) => named.has(`${n}|${d}`)).map(([n, d]) => learnWriter(n, d)).some(Boolean));
      owner = gv.owner() ?? null;
      roster = new Set(gv.roster());
      // REMOVED (K8.2): the list's out-acts name this account and it is not listed again — the list decides, the keys
      // follow it (never the MLS group's word).
      left = !!(me && !roster.has(me.id) && JSON.parse(gv.out_acts()).some(a => (a.did ?? a.by) === me.id));
      bans = new Set(gv.bans());
      gone = new Set(gv.gone());
      // SHORT: an act names one this reader has not got (a feed not read yet, or lost) — said when it changes. From
      // outside, public acts may name sealed ones: not counted.
      if (!out) {
        const miss = missingOf(rows.map(([k]) => k));
        const causal = rows.filter(([, v]) => /"deps":\[/.test(v ?? "")).length;
        const said = `acts ${rows.length} (${causal} naming what they saw), ${counted.length} counted; ${miss.length ? `${miss.length} named by others NOT HERE yet (${miss.slice(0, 3).join(", ")})` : "none missing"}`;
        if (said !== missSaid) ctx.log("roles", { what: `${sp.name ?? sp.id.slice(0, 8)}: ${said}` });
        missSaid = said;
        // THE ONE RULE (`guards::list_whole`, the node's too): no act named and not here, no listed member's devices
        // unread, the list's own tables read.
        // (ANSWERED ABSENT is read: no acts yet — the list is its owner alone, read whole. 10-29: counted as unread, a
        // new space's first act waited on a tree that waited on the list — none could go first.)
        const feeds = t.state?.s === "present" || t.state?.s === "absent" ? [] : [[space.tableOf(sp, "acts"), `not read whole (${t.state?.s})`]];
        listWhole = !node.glue.guard_list_whole(JSON.stringify(devicesUnread), JSON.stringify(feeds), miss.length);
      }
    }
    let missSaid = null;
    replay();
    // ITS PUBLIC ACTS' WRITERS (`index`: the space's public acts bag — whoever wrote a public act, the owner and admins,
    // listed once): read from outside instead of every member's public acts.
    const ACTS = `acts ${sp.id}`;
    // (A bag NOT READ is not EMPTY — R2: a failed read taken as "no writers" read the space as not public, 11-01 audit.
    // Not decided: these roles are still arriving — asked again, they are made again (`ctx.cache`).)
    const writersOf = ps => [...new Set(ps.map(p => p?.w).filter(w => typeof w === "string"))];
    const actsRead = out ? await index.pointers(ACTS) : [];
    if (out && actsRead.state && actsRead.state.s !== "present" && actsRead.state.s !== "absent") throw new Fault("not-yet", "still arriving", { message: `${sp.id.slice(0, 8)}: its public acts' writers not read yet` });
    const actWriters = writersOf(actsRead);
    // Its DEPARTED writers, as outsiders read them (`pub-departed`, the public copy of `departed`).
    const pubDeparted = out ? storage.readOnly(space.tableOf(sp, "pub-departed"), []) : null;
    const { widen, authors } = fromOutside({ sp, out, pubName, pubActs, pubDeparted, actWriters, roster: () => roster, learnt: w => told([...w.byNode].map(([n, x]) => learnWriter(n, x.did, true)).some(Boolean)), replay });
    if (out) pubDeparted.onChange(() => ctx.background("roles: authors", authors()));
    if (out) {
      await widen();
      group = [...roster].map(did => ({ did }));
    }

    const changed = [];
    // A MEMBER's group learned AGAIN (owner 10-07: a fresh load opened a space before its group had caught up — 0
    // members, no apps, no channels, until a reload, and a reload raced the same way): on every change of its acts and
    // every key handed over, and — while it still has no members — on every change the door pushes (`craftworks:data`:
    // what it reads arrived), never on a clock (R5). A changed group: the acts replayed (their writers known now) and
    // everyone told.
    const sig = () => `${group.map(m => m.did).sort().join(",")}|${[...writers.keys()].sort().join(",")}|${devicesUnread.join(",")}`;
    let relearning = null;
    const relearn = () =>
      (relearning ??= (async () => {
        try {
          if (out) return;
          const before = sig();
          await learn();
          if (sig() !== before) {
            replay();
            for (const f of changed) f();
          }
        } finally {
          relearning = null;
        }
      })());
    if (!out) {
      addEventListener("craftworks:keys", () => ctx.background("roles: relearn", relearn()));
      addEventListener("craftworks:data", () => !group.length && ctx.background("roles: relearn", relearn()));
      // (A member gone on without, `storage.currentWriters`: their devices are here now.)
      addEventListener("craftworks:roster", e => e.detail?.space === sp.id && devicesUnread.length && ctx.background("roles: relearn", relearn()));
    }
    t.onChange(() => {
      replay();
      if (out) widen().then(() => ((group = [...roster].map(did => ({ did }))), changed.forEach(f => f())));
      for (const f of changed) f();
      if (!out) ctx.background("roles: relearn", relearn());
    });
    // (THE FIRST REPLAY NAMED SOMEBODY THE LIST HAD NOT (it was told before the acts were replayed): told now. 1-2: a space
    // whose one act let a friend in was opened with its owner alone in it, and what the friend had written was missing
    // until something else moved: 10 s, or more than 5 minutes.)
    if (!out && [...roster].some(did => !group.some(m => m.did === did))) ctx.background("roles: relearn", relearn());
    // PUBLIC: something of the space is anyone's — an app read by anyone, or joining open to anyone (an open space is
    // listed in Discover: whoever looks must see who is in it and how to join).
    const isPublic = () => gv.is_public();
    const role = did => {
      if (!did || (left && did === me?.id)) return null;
      return gv.role(did, group.some(m => m.did === did)) ?? null;
    };
    // What a person may: inviting is the space's policy (`invite`); everything else their roles' — their base role
    // and every role composed in the space they hold (`gov`).
    const inGroup = did => group.some(m => m.did === did) && !(left && did === me?.id);
    // (`at`: as it was then — the roles held then, `Gov::passes_did_at`: an edit made while its writer held the role
    // stands after it is taken back.)
    const passes = (who, did, at = Infinity) => who === "anyone" || (at === Infinity ? !!role(did) && gv.passes_did(who, did, inGroup(did)) : gv.passes_did_at(who, did, at));
    // (`stood`: a row of the space's own table, already WRITTEN — its writer put out since is judged as they stood then
    // (12-25: a removed person's messages and posts gone from every page). Which of their rows are from before, their
    // departed record alone says, never the time a row claims.)
    const passesWritten = (who, did) => passes(who, did) || (!role(did) && gv.passes_did_stood(who, did));
    // WHO MAY LET IN: the replay's own invite rule (`Gov::may_invite` — what its `admitted` acts are judged by, and the
    // node's follower ranks admitters by).
    const can = (did, what) => (!role(did) ? false : what === "invite" ? gv.may_invite(role(did), Infinity) : gv.may(did, inGroup(did), what));

    // This device listed as a writer of the space's public acts (once a page): after it writes one, and on opening a
    // space whose public acts it wrote before the bag.
    let actListed = false;
    // (`first`: no public act of this device's was here before this one. The bag begins with the first of a space's: put, not looked for.)
    async function listActWriter(first = false) {
      if (out || actListed || !sp.self) return;
      actListed = true;
      const ws = first ? [] : await index.pointers(ACTS);
      if (!ws.some(p => p?.w === sp.self)) await ctx.optional("roles: index.point", index.point(ACTS, { w: sp.self }), () => actListed = false);
    }
    // DISCOVER's LIST THERE for this account's public space: its node puts the space in it, and makes no bag
    // (`index.openSpaces`). On opening the space, and after an act here (the one that makes it public).
    let listMade = false;
    let listPut = false;
    const listable = () => {
      if (out || listMade || !me || owner !== me.id || sp.kind !== "server" || !gv.is_public()) return;
      listMade = true;
      // (…and the list of what people outside it say and view: asked for by every reader of a public space. Put with the act that
      // opened it, `act`; looked for only where that was before every list was made.)
      ctx.background("roles: Discover's list", Promise.all([index.openSpaces(), listPut || index.ensurePointers(`space:${sp.id}`)]).catch(e => ((listMade = false), Promise.reject(e))));
    };
    // The policy set at exactly a path.
    const policyAt = (path, action, at) => gv.policy_at(path, action, at) || null;
    // Set at a path or any path above it (a channel, its app, the space).
    const setAlong = (path, action, at) => {
      for (let p = path; ; p = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "") {
        const w = policyAt(p, action, at);
        if (w || p === "") return w;
      }
    };
    // THE DEFAULT where nothing is set: what anyone may READ, anyone may comment on and vote on (public participation:
    // outsiders' part kept in their own profiles, `items`); everything else as the core's default (members).
    // (`signals`: the interactions open where anyone reads — comment, vote.)
    const PUBLIC_WRITES = new Set(S.interactions().filter(a => a.openWhereRead).map(a => a.action));
    const fallback = (read, action, at) => (PUBLIC_WRITES.has(action) && read === "anyone" ? "anyone" : gv.effective("", action, at));
    // A SIGNAL's own action with nothing set: its parent's (`signals`: save, share → read; react, tag → vote).
    const policyOf = (path, action, at) =>
      setAlong(path, action, at) || (S.parentOf(action) ? policyOf(path, S.parentOf(action), at) : fallback(action === "read" ? null : policyOf(path, "read", at), action, at));
    const policyInOf = (domain, action, at) =>
      policyAt(domain, action, at) ||
      policyAt("", action, at) ||
      (S.parentOf(action) ? policyInOf(domain, S.parentOf(action), at) : fallback(action === "read" ? null : policyInOf(domain, "read", at), action, at));
    const later = out && lookOn(sp.id, {
      opens: (app, domain) => r.apps().includes(app) && r.readsAnyone(domain),
      onChange: f => changed.push(f),
      follow: () => {
        pubActs.follow();
        const again = async () => {
          const news = writersOf(await index.pointers(ACTS)).filter(w => !actWriters.includes(w));
          if (news.length) actWriters.push(...news), await authors();
        };
        return index.watch(ACTS, () => ctx.background("roles: a public act's writer", again())).then(again);
      },
    });
    const r = {
      space: sp,
      get owner() {
        return owner;
      },
      role,
      can,
      // The permission an act needs (`gov::act_need`); an ADMIN — the owner or an admin, now or WHEN (`Gov::role_at`).
      needOf: a => gv.act_need(JSON.stringify(a)) ?? null,
      // (`at`: as it was then — `Gov::role_at`.)
      // MAY `by` TAKE `did` OUT (`Gov::may_take_out`: the replay's own remove rule — no rank table beside it).
      mayTakeOut: (by, did) => gv.may_take_out(by, did),
      isAdmin: (did, at = Infinity) => ["owner", "admin"].includes(at === Infinity ? role(did) : gv.role_at(did, at)),
      author,
      acts: kind => (kind ? counted.filter(a => a.act === kind) : [...counted]),
      openLater: (app, domain) => out && later.look(app, domain),
      followed: () => out && later.followedNow(),
      missing: () => (out ? [] : missingOf(t.rows().map(x => x.key))),
      invites: () => JSON.parse(gv.invites(Date.now())),
      enabled: () => [...new Set([...BASE, ...gv.apps().filter(x => CAPABILITIES.includes(x)), ...legacyCaps(gv.apps())])],
      base: () => BASE,
      enable: (cap, on) => {
        if (!CAPABILITIES.includes(cap)) throw new Error(`"${cap}" is not a capability a space enables`);
        if (BASE.includes(cap)) throw new Error(`${cap} is always on in a space`);
        // Off: also every OLDER app act that turned it on by an app's name.
        const older = on ? [] : (ctx.apps ?? []).filter(a => gv.apps().includes(a.route.slice(1)) && !CAPABILITIES.includes(a.route.slice(1)) && (a.needs ?? []).includes(cap)).map(a => a.route.slice(1));
        return (async () => {
          for (const app of older) await r.act({ act: "app", app, on: false });
          return r.act({ act: "app", app: cap, on: !!on });
        })();
      },
      capabilities: () => CAPABILITIES,
      apps: () => appsFor([...BASE, ...gv.apps()]),
      // LISTS of named people (`{ id: { by, people } }`): audiences by name (`list:<id>`), any member's to make.
      lists: () => {
        try {
          return JSON.parse(gv.lists());
        } catch {
          return {};
        }
      },
      config: (app, key, dflt = null) => {
        const c = gv.config(app, key);
        return (c === undefined ? null : JSON.parse(c)) ?? dflt;
      },
      policy: (path, action, at = Infinity) => policyOf(path, action, at),
      // The policies set at exactly this path (not inherited): { action: who }.
      policiesAt: path => Object.fromEntries(ACTIONS.map(x => [x, policyAt(path, x, Infinity)]).filter(([, w]) => w)),
      allows: (action, did, path = "", at = Infinity, stood = false) => (stood ? passesWritten : passes)(policyOf(path, action, at), did),
      // Does a person pass a rule's `who` (a composed role: by holding it).
      passes,
      passesWritten,
      // A WRITER LEARNED here (a node now known as a member's): `fn` — what judged rows by their writer judges again.
      onWriters: fn => onWriters.push(fn),
      // THE ROLES composed in this space ([{ id, name, perms }]) and whose they are.
      roles: () => JSON.parse(gv.roles_defined()),
      held: did => JSON.parse(gv.roles_held())[did] ?? [],
      // A DOMAIN's policy for an action (`kinds.policyDomain(kind)`: what an item is decides, not the app showing it).
      policyIn: (domain, action, at = Infinity) => policyInOf(domain, action, at),
      // WHETHER A DOMAIN READS IN PUBLIC (a post's, a file's — `text`, `file`, `video` …): the one test.
      readsAnyone: (domain, at = Infinity) => policyInOf(domain, "read", at) === "anyone",
      // THE DEFAULT at a path where nothing is set (public participation where anyone reads): what Settings shows.
      fallback: (path, action) => fallback(action === "read" ? null : policyOf(path, "read", Infinity), action, Infinity),
      allowsIn: (action, did, domain, at = Infinity) => passes(policyInOf(domain, action, at), did),
      domains: () => DOMAINS,
      banned: did => bans.has(did),
      // THE GUARD "in standing" (`rules::guards::standing`, the node's too): why `did`, asking at `at`, is not let in by a
      // request (banned, removed, left before asking) — or null.
      standing: (did, at) => gv?.standing(did, Number(at) || 0) ?? null,
      // THE GUARD "may list" (`rules::guards::may_list`): why `did` may not be put on the list (an invite), or null.
      mayList: did => gv?.may_list(did) ?? null,
      // The acts that put someone OUT (the replay's one list: remove, ban, leave, lapsed), in order.
      outActs: () => (gv ? JSON.parse(gv.out_acts()) : []),
      bannedList: () => [...bans],
      // Out by the acts — removed, banned, left — and not added back: their nodes leave the group (`moderation`).
      goneList: () => [...gone],
      // This node was removed from the space's group: it reads nothing newer.
      get left() {
        return left;
      },
      // AN ACT HERE NAMES THIS ACCOUNT — listed, the owner, or an act (counted or not) letting it in or putting it out
      // (`gov::entry_move`; a newcomer's own `join`, in its own feed, rests on an invite sealed with keys it is still to be
      // given — 10-25, fx). Evidence only, never a judgement that the space is not this person's: that is its NODE's word
      // from its WHOLE picture (`not-listed`, `decide::not_listed` — G2c: this page's own "unlisted" read its list
      // "whole" with its acts table open on 0 feeds while the writers bag named 2, and forgot a DM it was in; live upgrade
      // gate and k90 extra2, 12-02). What this page holds can only KEEP a space its node judged on an older read.
      get namesMe() {
        if (!me) return false;
        const moved = a => JSON.parse(node.glue.entry_move(JSON.stringify(a)) ?? "null")?.[1] === me.id;
        const present = () => t.rows().some(r => {
          try {
            // (A row names who wrote it by its feed, not in its act: `by` filled from `author`, as the replay does.)
            const a = r.value ? JSON.parse(r.value) : null;
            return !!a && moved({ ...a, by: a.by ?? author(r) });
          } catch {
            return false;
          }
        });
        return roster.has(me.id) || owner === me.id || counted.some(moved) || present();
      },
      // Whether its members are KNOWN yet (its group read once — or, from outside, its roster).
      get membersKnown() {
        return groupRead || !!out;
      },
      // Its member count as every view says it: "Loading members…" until the group is read, never a false 0.
      membersText: () => {
        if (!(groupRead || out)) return "Loading members…";
        const n = [...new Set(group.map(m => m.did))].filter(did => role(did)).length;
        return `${n} member${n === 1 ? "" : "s"}`;
      },
      // The people of the space now: its group's accounts, with their roles.
      members: () => [...new Set(group.map(m => m.did))].map(did => ({ did, role: role(did) })).filter(m => m.role),
      // Brought current with the group (a member added or removed).
      // THE LIST READ WHOLE (I6): what reconciling the space's keys waits for (`members`).
      whole: () => listWhole,
      refresh: async () => {
        if (out) return widen();
        await learn();
        replay();
      },
      isPublic,
      // WHO THE ACTS SAY IS IN (added, admitted or listed, not removed, banned or left since) — the group carries it out.
      roster: () => [...roster],
      // EVER LISTED (`Gov::entry_listed`): one never listed is a stray every member's commit may take out.
      listed: did => !!gv?.entry_listed(did),
      // All writers known here (their devices' keys): whose public tails a reader outside reads.
      writerKeys: () => [...writers.keys()],
      async act(a) {
        if (!me) throw space.loginNeeded();
        if (out) throw new Error("not a member of this space");
        // What it needs: the replay's one table (`gov::act_need`).
        const need = gv.act_need(JSON.stringify(a));
        // Leaving is any member's own act (the owner hands the space on first).
        const leaving = a.act === "leave" && role(me.id) && role(me.id) !== "owner";
        // A list of named people: any member's own (only its maker changes it — the acts' check).
        const listing = a.act === "list" && !!role(me.id);
        // A LAPSE (a level group): any member's, as the replay rules it (`gov`: level groups only, never the owner or an
        // admin) — owner 10-07: this check had no entry for it, so no page could write one.
        const lapsing = a.act === "lapsed" && !!role(me.id) && !!node.glue.level_of_policy(policyOf("", "join", Infinity) ?? "");
        // ENTERED BY ITSELF: its own `join` act (its proof judged by the replay's rule — `Gov::admits`).
        const joining = a.act === "join" && !a.did;
        if (!leaving && !listing && !lapsing && !joining && (!need || !can(me.id, need))) throw new Error(`as ${role(me.id) ?? "nobody here"}, you cannot ${a.act} in this space`);
        // A public space's acts are public (readers outside must know them); a private one's sealed. An OPEN space's
        // admissions too (10-11: sealed, the asker — reading only the public acts — never learned it was let in, so a
        // welcome that failed was never asked for again: "Requested" for days while listed as a member).
        const admits = ["admitted", "added", "member"].includes(a.act) && policyOf("", "join", Infinity) === "anyone";
        // An act that changes WHO MAY HOLD THE KEYS is public (Matrix's membership state; members and keys on BeeKEM):
        // every member — and one being added — checks an add or a removal against it (`members`).
        const moves = !!node.glue.moves_entries(a.act);
        const toPublic = !SECRET_ACTS.has(a.act) && (isPublic() || admits || moves || (a.act === "policy" && (a.action === "read" || a.action === "join") && ["anyone", "ask"].includes(a.who)));
        // Its time: after every act seen (`Gov::stamp`: now, or just past the latest) — or when it happened (upkeep let someone
        // in while no page ran: the act says when); and the acts it builds on.
        const first = toPublic && !pubActs.rows().some(x => x.id?.startsWith(sp.self));
        // OPENED TO ANYONE: the list of what outsiders say and view made before it, so no reader looks for one that is not there.
        if (a.act === "policy" && a.action === "read" && a.who === "anyone" && sp.kind === "server" && !isPublic() && !listPut)
          (listPut = true), ctx.background("roles: its outsiders' list", index.openPointers(`space:${sp.id}`).catch(e => ((listPut = false), Promise.reject(e))));
        await (toPublic ? pubActs : sealedActs).put(newId(), JSON.stringify(stamp(a)));
        if (toPublic) await listActWriter(first);
        listable();
        // (MADE PUBLIC: its acts published and the space listed in Discover by its owner's NODE, on its next round — the
        // act is its input: `acts::published`, `acts::listing`.)
      },
      grant: (did, to) => r.act({ act: "grant", did, role: to }),
      onChange: f => changed.push(f),
      settled: t.settled,
      // Its acts read or not (R5): what a decision on "no acts" waits for.
      get state() {
        return t.state;
      },
      decided: () => t.decided(),
    };
    // ITS RETENTION handed to `storage` (its tables' history kept that long): the `space`/`history` setting, in days
    // ("" — the plan's; "0": off).
    const retain = () => {
      const v = r.config("space", "history", "");
      storage.setRetention(sp.id, v === "" || v == null ? null : Number(v));
    };
    ctx.background("roles: t.settled.then", t.settled.then(() => (retain(), listable())));
    changed.push(retain);
    return r;
  }

  // MAY WRITE — THE ONE CHECK of who may comment, vote or post on an item, in a shared space and a personal one alike,
  // made by EVERY READER (no server checks a write: what a reader does not count does not count). Its RULE: the item's
  // own (`meta.write[action]`), else its space's policy for the item's domain (`policyIn`), else — a personal item —
  // anyone. The rule's GROUP: anyone · the item's author · a role in the space (members, admins, owner: the space's
  // credentials) · the author's FRIENDS or FOLLOWERS (the writer's credential: an unlisted table of the author's
  // account at the token it cites, naming the writer — `circles` issues them). True, false, or null: not checked yet
  // (a credential being read: `onChecked` fires when it is).
  const CIRCLES_OF = { followers: ["followers", "friends"], friends: ["friends"] };
  // A PERSONAL SPACE, governed as a shared one is: its POLICY ACTS replayed by the core's `Governance` (the one
  // replay — inherited along the path, TIME-AWARE: an item is judged by the policy in force when it was made). Its acts
  // are rows of its owner's CARD (`act:<id>` → { at, act: "policy", path, action, who }) — public, the person's own
  // record (only their devices write it: every row is theirs), so every reader applies them; written on their
  // Settings (`app-settings`). Who: anyone · followers · friends · author (only they) — checked by credential
  // (`mayWrite`). Its default: anyone. Rows of the first shape (`policy:<path>|<action>` → who) count as acts made
  // before anything. Not read yet: `loaded()` false.
  const personals = new Map();
  function personal(did) {
    if (!personals.has(did)) {
      let t = null;
      let loaded = false;
      let gv = null;
      const replay = () => {
        const rows = (t?.rows() ?? []).flatMap(x => {
          if (!x.value) return [];
          if (x.key.startsWith("act:")) return [[x.key, x.value, "card"]];
          const m = x.key.match(/^policy:(.*)\|([a-z]+)$/);
          return m ? [[x.key, JSON.stringify({ at: 0, act: "policy", path: m[1], action: m[2], who: x.value }), "card"]] : [];
        });
        const next = G.replay(JSON.stringify(rows), JSON.stringify({ card: did }), did, Date.now());
        gv?.free();
        gv = next;
      };
      const ready = ctx.background("roles: directory.publicOf", directory
        .publicOf.strict(did, "card")
        .then(async x => ((t = x), x && (await x.answer(), replay(), x.onChange(() => (replay(), checked.forEach(f => f())))))))
        .finally(() => ((loaded = true), checked.forEach(f => f())));
      const policyAt = (path, action, at) => gv?.policy_at(path, action, at) || null;
      // Walked up the path (`board/p/<id>` → `board` → the space), else anyone.
      const along = (path, action, at) => {
        for (let p = path; ; p = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "") {
          const w = policyAt(p, action, at);
          if (w || p === "") return w ?? "anyone";
        }
      };
      personals.set(did, {
        personal: true,
        ready,
        loaded: () => loaded,
        policiesAt: path => Object.fromEntries(ACTIONS.map(a => [a, policyAt(path, a, Infinity)]).filter(([, w]) => w)),
        policy: (path, action, at = Infinity) => along(path, action, at),
        policyIn: (domain, action, at = Infinity) => along(domain, action, at),
        readsAnyone: (domain, at = Infinity) => along(domain, "read", at) === "anyone",
        role: d => (d === did ? "owner" : null),
        can: d => d === did,
        config: (_a, _k, dflt = null) => dflt,
        // (The personal space is the person's: every capability on.)
        enabled: () => CAPABILITIES,
        capabilities: () => CAPABILITIES,
        apps: () => ["board", "video", "audio", "image", "book"],
        act: async ({ act, path, action, who }) => {
          if (act !== "policy") throw new Error("a personal space keeps policies only");
          await ready;
          if (!t) throw new Error("your card is not readable here");
          await t.put(`act:${newId()}`, JSON.stringify({ at: Date.now(), act, path, action, who }));
          replay();
        },
      });
    }
    return personals.get(did);
  }
  // An item's own rule for the action — a signal's own, else (none set on it) its parent's own — else its place's.
  // (What was written while the item had another rule: by that one — `audience.rewrite` keeps the last few.)
  const ownRule = (item, action, at) => {
    const kept = at !== Infinity && Array.isArray(item?.meta?.writeWas) ? item.meta.writeWas.find(x => at < x?.until) : null;
    const w = kept ? kept.write : item?.meta?.write;
    return w?.[action] ?? (S.parentOf(action) && S.parentOf(action) !== "read" ? w?.[S.parentOf(action)] : undefined);
  };
  const ruleOf = (item, action, r, at) =>
    ownRule(item, action, at) ?? (r ?? personal(item.by)).policyIn(K.policyDomain(item.kind), action, at);
  const credChecks = new Map(); // `${author}|${token}` → { v: row | null | undefined }
  const checked = [];
  function credFor(author, token) {
    const k = `${author}|${token}`;
    if (!credChecks.has(k)) {
      const c = { v: undefined };
      credChecks.set(k, c);
      ctx.optional("roles: directory.credTable", directory
        .credTable(author, token)
        .then(async t => (t ? (await t.answer(), JSON.parse(t.rows().find(x => x.key === "for")?.value ?? "null")) : null)), () => null)
        .then(v => ((c.v = v), checked.forEach(f => f())));
    }
    return credChecks.get(k).v;
  }
  function mayWrite({ action, item, writer, cred = null, r = null, at = Infinity, stood = false }) {
    if (writer === item.by) return true;
    // A personal item's author's policy not read yet: not checked yet (`onChecked` fires once it is).
    if (!r && ownRule(item, action, at) === undefined && item?.by && !personal(item.by).loaded()) return null;
    const judge = rule => {
      if (rule === "anyone") return true;
      if (rule === "author" || rule === "nobody") return false;
      if (CIRCLES_OF[rule]) {
        if (!cred || !/^[0-9a-f]{32}$/.test(cred)) return false;
        const v = credFor(item.by, cred);
        return v === undefined ? null : !!v && v.did === writer && CIRCLES_OF[rule].includes(v.circle);
      }
      // (An EDIT by the roles held when it was made — taking a role back never undoes the edits it allowed; every other
      // action by the roles held now, as before — `stood`: or, put out since it was written, by those held then.)
      if (stood && r?.passesWritten && action !== "edit") return r.passesWritten(rule, writer);
      return r ? r.passes ? r.passes(rule, writer, action === "edit" ? at : Infinity) : G.passes(rule, r.role(writer)) : false;
    };
    const v = judge(ruleOf(item, action, r, at));
    // A SPACE item's own rule is WITHIN its space's (the ceiling): its writer passes both — an item narrows who may,
    // never widens it (a public post with members-only comments; never anyone's comments where the space keeps them).
    const own = ownRule(item, action, at);
    if (v !== true || own === undefined || !r?.policyIn || r.personal) return v;
    return judge(r.policyIn(K.policyDomain(item.kind), action, at));
  }
  // The credential a writer cites on an item whose rule is its author's friends or followers (null: none needed / held).
  async function credToCite(item, action, r = null) {
    if (!r && item?.by) await personal(item.by).ready;
    const rule = ruleOf(item, action, r, Infinity);
    if (!CIRCLES_OF[rule] || item.by === (await space.me.strict())) return null;
    const people = await (await ctx.require("edge")).people();
    for (const w of CIRCLES_OF[rule]) {
      const token = people.about(`credin-${w}`, item.by)?.token;
      if (token) return token;
    }
    throw new Error(`only ${directory.shown(item.by)}'s ${rule} may ${action === "follow" ? "follow them" : `${action} here`}`);
  }
  // A PERSON, as what is FOLLOWED: their card's rule (`policy:profile|follow` — anyone · friends · nobody), checked as
  // a comment on their post is (`mayWrite`, its credential `credToCite`).
  async function followable(did) {
    const p = personal(did);
    await p.ready;
    return { kind: "profile", by: did, meta: { write: { follow: p.policy("profile", "follow") } } };
  }

  // `perms`: what a composed role may carry.
  // A WRITER's RIGHT DECIDED WHOLE (async — one call, as an app's frame asks it): its place's roles read first (a
  // space's, from outside as its public acts say), an author's personal rule waited for, a ban, then `mayWrite`.
  // true | false | null (not decidable yet).
  // (`sp`: a space this person is in; `place`: one read from outside, by its public description.)
  async function allows({ action, item, writer, cred = null, place = null, sp = null }) {
    const r = sp ? await of(sp) : place ? await ofPublic(place) : null;
    await r?.settled;
    if (!r && item?.by) await personal(item.by).ready;
    if (r?.banned?.(writer)) return false;
    return mayWrite({ action, item, writer, cred, r });
  }
  // A person's PERSONAL rule for a domain's action, once read: { who, loaded } (what a refusal's report says).
  async function personalPolicy(did, domain, action) {
    const p = personal(did);
    await p.ready;
    return { who: p.policyIn(domain, action), loaded: p.loaded() };
  }
  return { allows, personalPolicy, of: ctx.total("roles.of", () => null, of), ofPublic: ctx.total("roles.ofPublic", () => null, ofPublic), personal, mayWrite, credToCite, followable, onChecked: f => checked.push(f), can: (role, what) => G.can_role(role, what), actions: ACTIONS, validWho: w => G.valid_who(w), names: ["owner", "admin", "member"], perms: G.perms() };
}
