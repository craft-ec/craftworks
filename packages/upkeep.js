// UPKEEP, a service (started by the header, so on every page, after the page is up): what keeps this person's spaces
// current without any one page open — every 30 s (and at once): spaces this person was TOLD they are in, entered (they
// appear in the spaces panel), and each space's state here watched.
//
// MEMBERS AND KEYS (FOUNDATION "Members and keys"): a space's BeeKEM tree follows its list — whoever reconciles places a
// listed account and takes out whom the list no longer names (`members`; the account's node too, with every page closed:
// asked to run now when that changes). The list says who is in.
export async function start(ctx) {
  const [space, conversation, roles, keys, auth, index] = await Promise.all(["space", "conversation", "roles", "keys", "auth", "index"].map(n => ctx.require(n)));
  // (Its jobs started with the page's upkeep: devices dropped from this account recorded in its spaces, `retire`.)
  ctx.background("upkeep: moderation", ctx.require("moderation"));
  let running = false;
  let renewed = false; // the card made current this page (once)
  const published = new Set(); // open spaces whose roster this page made public
  async function tick() {
    if (running) return;
    // (Called directly too — a Chat or a Space Home asks — so its own rule here: only while this device may write for
    // the account; audit 10-13.)
    if ((await ctx.optional("upkeep: keys.writable", keys.writable(), () => "unknown")) !== true) return;
    running = true;
    try {
      const me = await space.account.strict();
      if (!me) return;
      await absorb().catch(e => ctx.failed("upkeep", e, `what the delegate did: ${e.message}`));
      // THE SPACES THIS ACCOUNT KNOWS OF AND DOES NOT LIST, gathered (handed to its node with the mandate, below).
      await gather().catch(e => ctx.failed("upkeep", e, `spaces known of: ${e.message}`));
      // THE CARD as it should be (once a page): its inbox and devices.
      if (!renewed) {
        renewed = true;
        await (await ctx.require("directory")).publish().catch(e => ((renewed = false), ctx.failed("upkeep", e, `the card: ${e.message}`)));
      }
      const joined = await conversation.accept().catch(e => (ctx.failed("upkeep", e, `the inbox: ${e.message}`), []));
      if (joined.length) ctx.log("upkeep", { what: `entered ${joined.length} space(s) this person was told of` });
      // BLOG: this person's scheduled drafts published when due, and approved ones (`blog-press`) — by any page open.
      await (await ctx.require("blog-press")).publishDue().catch(e => ctx.failed("upkeep", e, `blog drafts: ${e.message}`));
      // THE NODE's list first (before each space's slower work): what it keeps with no page open.
      await mandate(me).catch(e => ctx.failed("upkeep", e, `the mandate: ${e.message}`));
      // One space at a time, each once the node is idle (BACKGROUND: a page's reads first).
      const node = await ctx.require("node");
      const servers = await space.mine.strict();
      let follow = false;
      // TELEMETRY: this page's state in each space (the HEARTBEAT, hourly), and what it sees of the other members.
      const seen = [];
      // The space open first.
      for (const sp of [...servers.filter(s => s.id === ctx.space), ...servers.filter(s => s.id !== ctx.space)]) {
        await node.idle();
        // REMOVED from it (the list says so — K8.2), or NOT ON ITS LIST — its NODE's latest word on it `not-listed`, from
        // its WHOLE picture (G2c: never this page's own read — one "whole" on an acts table open on 0 feeds forgot a DM;
        // what this page holds naming this account keeps it, `namesMe`) — or the space has no BeeKEM tree at all (its
        // NODE's latest word `not-migrated` — G2c 3b: the node read its key operations to a decision and found none; this
        // page reads no tree of its own): no longer in this person's list — never left shown as theirs.
        // (WHY it is taken out, recorded with the move — which rule said so.)
        const gone = async () => {
          const r = await roles.of(sp);
          await r?.settled;
          if (r?.left) return "left";
          const said = nodeSaid.get(sp.id);
          if (said === "not-listed" && r && !r.namesMe) return "not listed (its node read the list whole)";
          return said === "not-migrated" ? "no tree (its node read no key operation: not migrated)" : null;
        };
        const why = await ctx.optional("upkeep: removed", gone(), () => null);
        if (why) {
          (await ctx.require("lifecycle")).become("group", sp.id, "removed", { why });
          await space.forget(sp).catch(e => ctx.failed("upkeep", e, `${sp.name}: ${e.message}`));
          continue;
        }
        // What this page cannot read here, reported into the space (seen by any member on Members & roles).
        await conversation.reportReads(sp).catch(e => ctx.failed("upkeep", e, `${sp.name}: reporting reads: ${e.message}`));
        const self = await conversation.selfState(sp).catch(e => ({ s: sp.id.slice(0, 6), why: String(e?.message ?? e).slice(0, 80) }));
        seen.push(self);
        // ITS DESCRIPTION IN IT (once): what rebuilds this row should the list lose it (`described`, below) — written only
        // into a space HELD here (its tree places this device, nothing unreadable): a write waits on the node's generation
        // to write with, asked again until it is marked, and a device not yet placed has none to mark (12-09, k90 on
        // 613ba1e: B's page, joined and waiting on its history, asked its node to decide 522 times in 8 minutes for its
        // description, refused every 150 s and begun again each tick; fy skipped its wake-ups meanwhile, so A's history
        // answer sat unread in B's inbox until after the kick — B never placed by its own page).
        if (!self.why && self.placed === true && !self.u?.length) describeIn(sp, me);
        // ITS GROUP HERE, as a lifecycle state (FOUNDATION.md §3: `group`): HELD when its tree places this account and
        // nothing here is unreadable, UNREADABLE when something is, NOT_HELD when the tree does not place it (K8.6: the
        // tree's word — no MLS epoch, branch or self-entry).
        const life = await ctx.require("lifecycle");
        // (What its NODE last said — G2c 3b: `placed` null while this page has not asked it: nothing moved from nothing.)
        if (!self.why && self.placed != null) life.become("group", sp.id, !self.placed ? "not-held" : self.u?.length ? "unreadable" : "held", { e: self.e, u: self.u });
        await conversation.observe(sp).catch(e => ctx.failed("upkeep", e, `${sp.name}: observing members: ${e.message}`));
        const r = await roles.of(sp);
        // AN OPEN SPACE's roster public (the owner, once a page): who is in, seen from outside.
        if (r && !published.has(sp.id) && r.role(me.id) === "owner" && ["anyone", "ask"].includes(r.policy("", "join"))) {
          published.add(sp.id);
          await r.publish().catch(e => ctx.failed("upkeep", e, `${sp.name}: publishing its roster: ${e.message}`));
        }
        // Whoever the acts put out (banned, removed, left) still in the group: where their feeds stand recorded — their
        // entries are the node's follower's to take out.
        if (r && !r.left && r.role(me.id)) {
          // A space made before its members were listed: they put on its list (by one who may list).
          await conversation.relist(sp).catch(e => ctx.failed("upkeep", e, `${sp.name}: its list carried over: ${e.message}`));
          const n = await (await ctx.require("moderation")).of(sp).then(m => m.enforce()).catch(e => (ctx.failed("upkeep", e, `${sp.name}: those out: ${e.message}`), 0));
          // (The node asked when that count CHANGES — never every tick while it waits its turn.)
          if (n !== (lastOut.get(sp.id) ?? 0) && n > 0) (follow = true), ctx.log("upkeep", { what: `${sp.name}: ${n} put out by the acts still in its group — the node takes them out` });
          lastOut.set(sp.id, n);
          // A LEVEL GROUP: whoever's card no longer reaches its level, taken out (in turn).
          await conversation.lapse(sp).catch(e => ctx.failed("upkeep", e, `${sp.name}: lapses: ${e.message}`));
          // AUDIENCES (a restricted channel's, a post's: a role, admins, chosen people): in step with who passes now — by
          // their maker, or an admin in them while the maker is away.
          await conversation.keepReaders(sp).catch(e => ctx.failed("upkeep", e, `${sp.name}: readers: ${e.message}`));
        }
      }
      // …or its follower's NEXT TURN has come (it said when: a takeover of a member away, with no wake-ups to bring it).
      const next = (await ctx.optional("upkeep: upkeepStatus", auth.identity.upkeepStatus(), () => null))?.upkeep?.next;
      if (next && Date.now() >= next) follow = true;
      if (follow) await auth.identity.followNow().catch(e => ctx.failed("upkeep", e, `asking the node to follow now: ${e.message}`));
      // THE HEARTBEAT: this page open, its version, and its state in each space (a member who stops beating, or whose
      // state turns, is seen in the day's health bag: `tools/health-watch`).
      await ctx.background("upkeep: index.health", index.health({ k: "seen", sp: seen.slice(0, 12), ...(ctx.appsOpened?.size ? { apps: [...ctx.appsOpened].slice(0, 24) } : {}), idc: auth.identity.callCounts() }));
      ctx.appsOpened?.clear();
      // AUDIENCES: each circle's members as they should be (friends; followers, from their notices).
      await (await ctx.require("circles")).sync().catch(e => ctx.log("upkeep", { what: `circles: ${e?.message ?? (typeof e === "object" ? JSON.stringify(e) : String(e))}${e?.stack ? ` (${String(e.stack).split("\n")[1]?.trim() ?? ""})` : ""}` }));
      // Boards: what this person wrote is public exactly while its board reads in public (a board made public shows
      // what was written before; one made private takes it back).
      await (await ctx.require("items")).syncPublic().catch(e => ctx.failed("upkeep", e, `boards: ${e.message}`));
    } finally {
      running = false;
    }
  }
  // WHAT THE NODE DID: each group it moved (its removals), loaded; its decisions, moves of the lifecycle.
  async function absorb() {
    const st = (await auth.identity.upkeepStatus())?.upkeep;
    if (!st) return;
    const mine = await space.mine.strict();
    const of = id => mine.find(s => s.id === id);
    // ITS DECISIONS: moves of the `group` machine (by the node), reported like a page's — ONCE each: those past the newest
    // of the node's this journal holds, by the node's SEQUENCE (I5: never its clock).
    const life = await ctx.require("lifecycle");
    // (Its LATEST word on each space, whatever this journal holds: `gone`'s "not migrated".)
    for (const d of [...(st.decided ?? [])].sort((a, b) => (Number(a.seq) || 0) - (Number(b.seq) || 0))) nodeSaid.set(String(d.space), d.step);
    // (Each space known of, settled by its node's word since it was handed: put back, or left out.)
    await settle(st.decided ?? []).catch(e => ctx.failed("upkeep", e, `spaces known of: ${e.message}`));
    // EACH SPACE THE NODE DECIDED ON SINCE THIS PAGE LAST LOOKED — by THIS page's own mark of the node's sequence, never
    // the journal's: the journal is the ACCOUNT's, written by its other devices' pages from THEIR nodes' sequences (G2c 3b,
    // k87-rot on fz: fy's page had journaled fy's node's steps past fz's node's numbers, so none of fz's node's steps were
    // "fresh" and nothing told fz's page its node now held the space's generation). Its keys dropped and its tables told
    // (`members`: `craftworks:node-decided` → `craftworks:keys`) — once a space a look.
    const moved = new Set((st.decided ?? []).filter(d => (Number(d.seq) || 0) > lookedSeq).map(d => String(d.space)));
    lookedSeq = Math.max(lookedSeq, ...(st.decided ?? []).map(d => Number(d.seq) || 0));
    for (const sp of moved) {
      auth.identity.keysMoved(/^0+$/.test(sp) ? "" : sp);
      dispatchEvent(new CustomEvent("craftworks:node-decided", { detail: { space: sp } }));
    }
    const since = Math.max(0, ...(await life.journal()).filter(e => e.by === "node").map(e => Number(e.seq) || 0));
    const fresh = (st.decided ?? []).filter(d => (Number(d.seq) || 0) > since);
    // LOST to the node's limit (its newest 128 kept while no page reads them): how many, REPORTED — a gap in what the
    // node did is said, never silently missing.
    const first = Math.min(...fresh.map(d => Number(d.seq) || 0));
    if (since > 0 && fresh.length && first > since + 1) life.transition("group", "account", "node-dropped", { by: "node", why: `${first - since - 1} of the node's steps dropped before a page read them`, n: first - since - 1 });
    // Each by ITS OWN NAME (`rules::steps`, one list); a name the list does not know (an older build's) as `node-step` —
    // one step never stops the rest.
    for (const d of fresh) {
      const known = !!life.MACHINES.group.events[d.step] && !life.MACHINES.group.events[d.step].to;
      const detail = { by: "node", why: known ? d.why : `${d.step}: ${d.why}`, at: d.at, seq: d.seq, ...(d.did ? { to: d.did.replace(/^did:craftec:/, "").slice(0, 6) } : {}) };
      try {
        // (THE NODE MOVED ITS KEYS: the space's keys this page holds dropped, its tables told — above, by this page's own
        // look at the node's sequence.)
        // (A step about no space — the node's keeper, witness, re-key turns: `steps::ACCOUNT` — is the account's.)
        life.transition("group", /^0+$/.test(String(d.space)) ? "account" : d.space, known ? d.step : "node-step", detail);
        // (A space's HISTORY kept by the node — an answer it found in this account's inbox, FOUNDATION (f): the space's
        // tables read again with the epochs the identity now holds — the one keeper of a history, G2c 3c.)
        if (d.step === "history-received") dispatchEvent(new CustomEvent("craftworks:keys", { detail: { space: d.space } }));
      } catch (e) {
        ctx.log("upkeep", { what: `the node's step ${d.step} not recorded: ${e?.message ?? e}` });
      }
    }
  }
  const nodeSaid = new Map(); // space id (hex) → the node's latest step on it
  let lookedSeq = 0; // the node's newest decision this page has looked at (its own sequence)
  const lastOut = new Map(); // space → how many the acts put out still held an entry last tick (the same)
  // THE SPACES THIS ACCOUNT KNOWS OF AND DOES NOT LIST (12-09, gate-3 run 3: a v465 page forgot both of B's spaces — "no
  // tree (its owner's key operations read empty)" — and nothing brought them back). RESTORED BY ONE RULE, ITS NODE's: a
  // space this account's list held and took out (its row's DELETION in `spaces` — what a forget leaves), not left on
  // purpose (`left:`, `space.leave`), handed to its node as KNOWN (`identity::MANDATE_KNOWN`) — judged there from its
  // WHOLE picture: `listed` puts it back on this person's list by the list's one write (`space.record`); `not-listed`
  // (a real kick) leaves it out, that deletion marked judged (`known-out:`). Never this page's own judgement.
  // Its row: an invite in this account's inbox naming it (no lookup), else the row's own last version (`history`), else
  // the space's DESCRIPTION held IN the space (`about`, below) — each only as its id proves (`space.idOf`).
  // THE OWNER's CASE (12-09, gate107-3: A's v465 page forgot the DM A made; on the next build nothing was handed): the
  // owner was never invited (no invite), and its row lived only in its feed's tail — added and deleted before the table
  // was first flushed, so no tree it logged ever held it (`history` empty). Its nonce was in no record of A's at all. The
  // space describes itself to its members: each member's page writes its row's description into the space once (`about`,
  // sealed with its keys — the owner's own the moment it upkeeps it), and a lost row is rebuilt from any description there
  // whose owner and nonce prove the id — the owner's own, or (a space described before this build) another member's.
  const KNOWN = "6b6e6f776e"; // `identity::MANDATE_KNOWN` ("known"), hex: as the mandate carries a state
  const KNOWN_TICKS = 20; // handed at most this many times a page without a word (a picture never read whole)
  const known = new Map(); // id → { v: its row, ver: its deletion's id, handed: the node's seq then, ticks }
  const looks = new Map(); // `${id}|${ver}` → times its row was looked for this page (KNOWN_TICKS at most)
  async function gather() {
    const storage = await ctx.require("storage");
    const [t, once] = await Promise.all([storage.table("spaces"), storage.table("keypacks")]);
    await Promise.all([t.settled, once.settled]);
    const mine = await space.mine.strict();
    // (Only from the list read COMPLETE — R5: a device's list still arriving is never "taken out".)
    if (mine.complete === false) return;
    const listed = new Set(mine.map(s => s.id));
    const marked = k => once.rows().some(r => r.key === k && r.value);
    for (const id of [...known.keys()]) if (listed.has(id)) known.delete(id);
    let inbox = null;
    for (const { key: id, id: ver } of t.removed?.() ?? []) {
      const tk = `${id}|${ver}`;
      const n = looks.get(tk) ?? 0;
      if (listed.has(id) || known.has(id) || n >= KNOWN_TICKS || marked(`left:${id}`) || marked(`known-out:${id}|${ver}`)) continue;
      looks.set(tk, n + 1);
      inbox ??= await ctx.optional("upkeep: inbox", index.inbox.strict(), () => []);
      const it = inbox.find(x => x.kind === "invited" && x.desc?.id === id);
      let v = it ? conversation.rowOf(it.desc, it.desc.kind === "direct" ? { with: it.from } : {}) : null;
      // (Its earlier versions fetched once a page — a lookup; the space's description read each tick: a member's arrives
      // when its page upkeeps the space.)
      if (!v && n === 0) {
        const h = await ctx.optional("upkeep: history", Promise.resolve(t.history?.(id) ?? []), () => []);
        const last = [...h].sort((a, b) => b.at - a.at)[0];
        try {
          v = last ? JSON.parse(last.value) : null;
        } catch {
          v = null;
        }
      }
      if (!v?.owner || !v.nonce || (await space.idOf(v.owner, v.nonce)) !== id) v = await ctx.optional("upkeep: described", described(id), () => null);
      if (!v) {
        if (n === 0) ctx.log("upkeep", { what: `${id.slice(0, 12)}: a space this list lost — no row for it held yet (no invite, no earlier version, no description in it): looked for again each tick` });
        continue;
      }
      known.set(id, { v, ver, handed: null, ticks: 0 });
    }
  }
  // A SPACE's DESCRIPTION, IN THE SPACE (`about`: one row per member, keyed by its account — sealed with the space's
  // keys, so only its members read it): what this account's row says of it, written once a space (`about:<id>`, kept once).
  const ABOUT = "about";
  const describing = new Set(); // spaces whose description this page is writing now
  function describeIn(sp, me) {
    const g = sp.governance;
    if (!g?.owner || !g.nonce || describing.has(sp.id)) return;
    describing.add(sp.id);
    // (In the background: a write waits for its group's tree to be clean — never the tick.)
    ctx.background(
      "upkeep: about",
      (async () => {
        const storage = await ctx.require("storage");
        const once = await storage.table("keypacks");
        await once.settled;
        if (once.rows().some(r => r.key === `about:${sp.id}` && r.value)) return;
        const d = { kind: sp.kind, name: sp.name, owner: g.owner, nonce: g.nonce, by: me.id, ...(sp.with ? { with: sp.with } : {}), ...(sp.circle ? { circle: sp.circle } : {}), ...(sp.group ? { group: sp.group } : {}) };
        await (await storage.table(space.tableOf(sp, ABOUT), sp)).put(me.id, JSON.stringify(d));
        await once.put(`about:${sp.id}`, String(Date.now()));
      })()
        .catch(e => ctx.failed("upkeep", e, `${sp.name}: its description: ${e?.message ?? e}`))
        .finally(() => describing.delete(sp.id)),
    );
  }
  // ITS ROW REBUILT from a description in the space whose owner and nonce prove its id (null: none read). A direct
  // conversation's other: the one of its owner, its describer's other and its describer that is not this account.
  async function described(id) {
    const me = await space.account.strict();
    if (!me) return null;
    const storage = await ctx.require("storage");
    const sp = await space.describe(id, { kind: "server", name: "", owner: null, nonce: null });
    const t = await storage.table(space.tableOf(sp, ABOUT), sp);
    let timer;
    await Promise.race([t.settled, new Promise(r => (timer = setTimeout(r, 20000)))]).finally(() => clearTimeout(timer));
    for (const r of t.rows()) {
      let d;
      try {
        d = JSON.parse(r.value);
      } catch {
        continue;
      }
      if (!d?.owner || !d.nonce || (await space.idOf(d.owner, d.nonce)) !== id) continue;
      if (d.kind !== "direct") return conversation.rowOf(d);
      const other = [d.owner, d.with, d.by].find(x => x && x !== me.id);
      if (!other) continue;
      const directory = await ctx.require("directory");
      const name = d.by === me.id ? d.name : directory.shown(other, (await ctx.optional("upkeep: card", directory.card(other), () => null))?.handle);
      return conversation.rowOf({ ...d, name }, { with: other });
    }
    return null;
  }
  async function settle(decided) {
    for (const [id, k] of known) {
      if (k.handed == null) continue;
      // (Its node's LATEST word on it, whenever said — the node keeps a case said again ONCE, at its first sequence: gate-4
      // 12-10, the page reloaded after its node said `listed`, handed it again, and waited for a later word that never
      // came. A word older than this page's hand-over is the node's latest still: a space put back and kicked since has
      // later words — the kick's — as its latest.)
      const d = decided.filter(x => String(x.space) === id).sort((a, b) => (Number(b.seq) || 0) - (Number(a.seq) || 0))[0];
      if (!d || !["listed", "not-listed", "not-migrated"].includes(d.step)) continue;
      known.delete(id);
      if (d.step === "listed") {
        await space.record(id, k.v);
        ctx.log("upkeep", { what: `${k.v.name}: put back on this person's list — its node read its list whole, naming this account` });
      } else await (await (await ctx.require("storage")).table("keypacks")).put(`known-out:${id}|${k.ver}`, String(Date.now()));
    }
  }
  // THE MANDATE: every shared space this person is in, NAMED (its id, name, owner, channel) — never its member list (the
  // node reads that from the acts), never an MLS group (K8.6: epoch 0, no state — the fields stay in the wire).
  async function mandate(me) {
    const spaces = [];
    // EVERY KIND (a server, a conversation, a level group, an audience, a circle): one follower for all.
    for (const sp of await space.mine.strict()) {
      spaces.push({ space: sp.id, name: sp.name, kind: sp.kind, owner: sp.governance.owner, nonce: sp.governance.nonce ?? null, channel: sp.tables.channel, epoch: 0, state: "" });
    }
    // …and each space KNOWN OF (below), to be judged only — while it waits for its node's word (KNOWN_TICKS at most).
    const look = [];
    for (const [id, k] of known) {
      if (k.ticks++ >= KNOWN_TICKS) continue;
      const sp = await space.describe(id, k.v);
      k.handed ??= lookedSeq;
      look.push(sp.idBytes);
      spaces.push({ space: id, name: sp.name, kind: sp.kind, owner: k.v.owner, nonce: k.v.nonce, channel: sp.tables.channel, epoch: 0, state: KNOWN });
    }
    const r = await auth.identity.upkeepMandate(me.id, spaces);
    // (Each known one judged NOW — its node asked, as a space just joined is: a round runs on a change to its inputs.)
    for (const id of look) ctx.background("upkeep: known", Promise.resolve().then(() => auth.identity.decide(id)));
    const said = spaces.map(x => x.name).join(", ");
    (await ctx.require("lifecycle")).logOnce("upkeep", "mandate", `the node upkeeps ${spaces.length} space(s): ${said}`);
  }
  // THE DELEGATE's upkeep (no page open: the node wakes it — node ≥ 0.2.139, with the Background grant): told which
  // contract the account's inbox is, once per login.
  async function handOver() {
    const me = await space.account.strict();
    if (!me) return;
    const [{ glue }, bagCode] = await Promise.all(["node", "bag-wasm"].map(n => ctx.require(n)));
    const Core = glue.CraftworksCore;
    const id = Core.bag_id(bagCode, Core.inbox_address(me.idBytes));
    const bytes = (await ctx.require("node")).bytes(id);
    const r = await auth.identity.upkeepWatch(bytes).catch(e => ({ refused: e.message }));
    // (The contracts' code is the delegate's own — this release's, built in: nothing handed over.)
    ctx.log("upkeep", { what: r.upkeep ? `the delegate watches the inbox (${r.upkeep.wakeups} wake-up(s) so far)` : `the delegate: ${r.refused ?? JSON.stringify(r)}` });
  }
  ctx.background("upkeep: handOver", handOver());
  addEventListener("craftworks:auth", () => ctx.background("upkeep: handOver", handOver()));
  // A JOB (FOUNDATION.md §3): every 30 s, only while this device may write for the account (its session open, its
  // account group a member) — paused, and said why, otherwise.
  const life = await ctx.require("lifecycle");
  const job = life.job("upkeep", { every: 30000, needs: () => keys.writable(), run: tick });
  // THE PAGE READS FIRST, ITS OWN JOB (11-28, the owner's node on v461): what the delegate waits on this page for is
  // asked every 30 s whatever the tick is doing — a first login's tick runs for minutes (a 60 s not-found per read before
  // its mandate), and the delegate's rounds wait on these reads, never on the network, while this page asks it anything
  // (`door::page_open`: judged by the page's requests).
  // (Its one home is the identity's — `readsForNode`, a `Decide`'s too, G2c 3a: each read once, said once answered.)
  life.job("upkeep: first reads", { every: 30000, needs: () => keys.writable(), run: () => void ctx.background("upkeep: first reads", auth.identity.readsForNode()) });
  // A SPACE THE NODE IS NOT HANDED (its `Decide` said so — a space made a moment ago, its first write asking): the
  // mandate handed at once, never at the next tick (the write waits on the node's mark for it, G2c 3a).
  addEventListener("craftworks:mandate", () => ctx.background("upkeep: mandate", space.account.strict().then(me => me && mandate(me))));
  addEventListener("craftworks:auth", () => job.now());
  return { tick };
}
