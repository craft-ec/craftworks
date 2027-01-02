// UPKEEP, a service (started by the header, so on every page, after the page is up): what keeps this person's spaces
// current without any one page open — every 30 s (and at once): spaces this person was TOLD they are in, entered (they
// appear in the spaces panel), and each space's state here watched.
//
// MEMBERS AND KEYS (FOUNDATION "Members and keys"): a space's BeeKEM tree follows its list — whoever reconciles places a
// listed account and takes out whom the list no longer names (`members`; the account's node too, with every page closed:
// asked to run now when that changes). The list says who is in.
export async function start(ctx) {
  const [space, conversation, roles, keys, auth, index, storage] = await Promise.all(["space", "conversation", "roles", "keys", "auth", "index", "storage"].map(n => ctx.require(n)));
  // (Its jobs started with the page's upkeep: devices dropped from this account recorded in its spaces, `retire`.)
  ctx.background("upkeep: moderation", ctx.require("moderation"));
  let running = false;
  let renewed = false; // the card made current this page (once)
  const SAID_EVERY = 120;
  let runs = 0;
  let listsLeft = false; // (items whose list is still to be looked at: a few a run)
  async function tick() {
    if (running) return;
    // (Called directly too — a Chat or a Space Home asks — so its own rule here: only while this device may write for
    // the account; audit 10-13.)
    if ((await ctx.optional("upkeep: keys.writable", keys.writable(), () => "unknown")) !== true) return;
    running = true;
    try {
      const me = await space.account.strict();
      if (!me) return;
      await absorb(true).catch(e => ctx.failed("upkeep", e, `what the delegate did: ${e.message}`));
      // THE SPACES THIS ACCOUNT KNOWS OF AND DOES NOT LIST, gathered (handed to its node with the mandate, below).
      await gather().catch(e => ctx.failed("upkeep", e, `spaces known of: ${e.message}`));
      // THE CARD as it should be (once a page): its inbox and devices.
      if (!renewed) {
        renewed = true;
        await (await ctx.require("directory")).publish().catch(e => ((renewed = false), ctx.failed("upkeep", e, `the card: ${e.message}`)));
        // …and its public tables listed on it (not waited for: a table its node has not answers slowly).
        ctx.background("upkeep: public tables listed", storage.listPublicTables());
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
      // WHERE EACH SPACE STANDS, one after another at once and before the slower work (12-28, live v493: 68 to 364 s from a login to the
      // last space's word — one space after another, each behind `idle`, which on a page just opened never comes: its 30 s
      // cap, every space). The node is asked here (`selfState`: its round for the space, in the request), so on a device
      // just logged in this is also what gets each space its keys. (One at a time: a round's cost grows faster than its space's
      // members, and freenet gives a run 5 s.) Not waited for longer than what is unread is.
      // (NOT PLACED is left to the loop below: a space this account was put out of is said removed there, never "not held".)
      const inOrder = [...servers.filter(s => s.id === ctx.space), ...servers.filter(s => s.id !== ctx.space)];
      const standing = async () => {
        for (const sp of inOrder) {
          // (One not answered in 5 s waits on the network: the next is asked beside it.)
          await node.within(ctx.optional("upkeep: where a space stands", conversation.selfState(sp).then(self => self.placed && stands(sp, self)), () => null), 5000);
        }
      };
      await node.idle(undefined, 5000);
      await node.within(ctx.background("upkeep: where each space stands", standing()), 20000);
      // (WHAT IS UNREAD FIRST: it is what the person waits for, and both read the same spaces — side by side, each kept
      // the other from ever finding the node idle, 12-25. Bounded: a page whose places never answer is upkept still.)
      await node.within(ctx.optional("upkeep: what is unread", ctx.require("activity").then(a => a.looked()), () => null), 60000);
      // The space open first.
      for (const sp of inOrder) {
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
          // (NOT one made or joined within a day: its node may have read it a moment before its owner's key operations were
          // named there — 01-02, k100: put out 26 s after joining — and reads it again as they are. An MLS space is months old.)
          return said === "not-migrated" && Date.now() - (sp.since ?? 0) > 864e5 ? "no tree (its node read no key operation: not migrated)" : null;
        };
        const why = await ctx.optional("upkeep: removed", gone(), () => null);
        if (why) {
          (await ctx.require("lifecycle")).become("group", sp.id, "removed", { why });
          await space.forget(sp).catch(e => ctx.failed("upkeep", e, `${sp.name}: ${e.message}`));
          continue;
        }
        // What this page cannot read here, reported into the space (seen by any member on Members & roles).
        await conversation.reportReads(sp).catch(e => ctx.failed("upkeep", e, `${sp.name}: reporting reads: ${e.message}`));
        // (As its node says NOW: from what it said above unless it decided on the space since.)
        const self = await conversation.selfState(sp).catch(e => ({ s: sp.id.slice(0, 6), why: String(e?.message ?? e).slice(0, 80) }));
        seen.push(self);
        // ITS DESCRIPTION IN IT (once): what rebuilds this row should the list lose it (`described`, below) — written only
        // into a space HELD here (its tree places this device, nothing unreadable): a write waits on the node's generation
        // to write with, asked again until it is marked, and a device not yet placed has none to mark (12-09, k90 on
        // 613ba1e: B's page, joined and waiting on its history, asked its node to decide 522 times in 8 minutes for its
        // description, refused every 150 s and begun again each tick; fy skipped its wake-ups meanwhile, so A's history
        // answer sat unread in B's inbox until after the kick — B never placed by its own page).
        if (!self.why && self.placed === true && !self.u) describeIn(sp, me);
        // ITS GROUP HERE, as a lifecycle state (FOUNDATION.md §3: `group`): HELD when its tree places this account and
        // nothing here is unreadable, UNREADABLE when something is, NOT_HELD when the tree does not place it (K8.6: the
        // tree's word — no MLS epoch, branch or self-entry).
        // (What its NODE last said — G2c 3b: `placed` null while this page has not asked it: nothing moved from nothing.)
        stands(sp, self);
        await conversation.observe(sp).catch(e => ctx.failed("upkeep", e, `${sp.name}: observing members: ${e.message}`));
        // (AN OPEN SPACE's roster public is its owner's NODE's — G2c 4a, `acts::published`: this page publishes nothing.)
        // (Whoever the acts put out is its NODE's to take out of the tree and record as departed — G2c 3e: this page
        // judges none of it, `moderation`.)
        // (AUDIENCES — a restricted channel's, a post's: a role, admins, chosen people — in step with who passes now: by
        // their maker's NODE and their admins' at once, `acts::kept`, G2c 4a; this page keeps none.)
      }
      // …or its follower's NEXT TURN has come (it said when: a takeover of a member away, with no wake-ups to bring it).
      const next = (await ctx.optional("upkeep: upkeepStatus", auth.identity.upkeepStatus(), () => null))?.upkeep?.next;
      if (next && Date.now() >= next) follow = true;
      if (follow) await auth.identity.followNow().catch(e => ctx.failed("upkeep", e, `asking the node to follow now: ${e.message}`));
      // THE HEARTBEAT: this page open, its version, and its state in each space (a member who stops beating, or whose
      // state turns, is seen in the day's health bag: `tools/health-watch`).
      await ctx.background("upkeep: index.health", index.health({ k: "seen", sp: seen.slice(0, 12), ...(ctx.appsOpened?.size ? { apps: [...ctx.appsOpened].slice(0, 24) } : {}), idc: auth.identity.callCounts() }));
      ctx.appsOpened?.clear();
      // (AUDIENCES — each circle's members, followers from their notices, the write credentials — are the account's
      // NODES', G2c 4a: `circles` + `acts::kept`, on its `people` and its inbox; the mandate names each circle.)
      // Boards: what this person wrote is public exactly while its board reads in public (a board made public shows
      // what was written before; one made private takes it back).
      await (await ctx.require("items")).syncPublic().catch(e => ctx.failed("upkeep", e, `boards: ${e.message}`));
      // What they said about something is read as that thing is: made private since, or left public before 12-24.
      // (The page's first run, then every hour's worth of runs.)
      const hour = runs % SAID_EVERY === 0;
      if (hour || listsLeft) listsLeft = await (await ctx.require("items")).settleLists().catch(e => (ctx.failed("upkeep", e, `its items' lists: ${e.message}`), false));
      if (runs++ % SAID_EVERY === 0) await (await ctx.require("items")).settleAll().catch(e => ctx.failed("upkeep", e, `comments and marks: ${e.message}`));
    } finally {
      running = false;
    }
  }
  const lifecycle = await ctx.require("lifecycle");
  const stands = (sp, self) => !self.why && self.placed != null && lifecycle.become("group", sp.id, !self.placed ? "not-held" : self.u ? "unreadable" : "held", { e: self.e, u: self.u });
  // WHAT THE NODE DID: each group it moved (its removals), loaded; its decisions, moves of the lifecycle.
  // (One look at a time: two at once would record each of its steps twice.)
  let absorbing = null;
  const absorb = wait => (absorbing ??= absorbNow(wait).finally(() => (absorbing = null)));
  async function absorbNow(wait) {
    const st = (await auth.identity.upkeepStatus())?.upkeep;
    if (!st) return;
    // ITS DECISIONS: moves of the `group` machine (by the node), reported like a page's — ONCE each: those past the newest
    // of the node's this journal holds, by the node's SEQUENCE (I5: never its clock).
    // (Its LATEST word on each space, whatever this journal holds: `gone`'s "not migrated".)
    for (const d of [...(st.decided ?? [])].sort((a, b) => (Number(a.seq) || 0) - (Number(b.seq) || 0))) nodeSaid.set(String(d.space), d.step);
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
    // (WRITTEN DOWN behind it: its tables may wait on the network, and the next look must not — a newcomer's page heard
    // of its keys only once its journal had answered, 12-30.)
    const kept = (recording ??= record(st).finally(() => (recording = null)));
    if (wait) await kept;
  }
  let recording = null, recorded = 0; // (`recorded`: the newest of the node's steps this page wrote down)
  async function record(st) {
    const life = lifecycle;
    // (Each space known of, settled by its node's word since it was handed: put back, or left out.)
    await settle(st.decided ?? []).catch(e => ctx.failed("upkeep", e, `spaces known of: ${e.message}`));
    // WHAT THIS DEVICE's PAGES RECORDED of ITS node's steps (the journal is the ACCOUNT's: another device's rows carry
    // ITS node's numbers — taken as this one's, a higher one left this node's steps unrecorded, a lower one made a gap).
    const device = String((await ctx.optional("upkeep: auth.check", auth.check(), () => null))?.member ?? "").slice(0, 16);
    // (…and those this page recorded: a step its node dated before its clock was set is in no journal read back, and was
    // recorded again at every look.)
    const since = Math.max(recorded, ...(await life.journal()).filter(e => e.by === "node" && (!e.device || !device || e.device === device)).map(e => Number(e.seq) || 0));
    const fresh = (st.decided ?? []).filter(d => (Number(d.seq) || 0) > since);
    recorded = Math.max(since, ...fresh.map(d => Number(d.seq) || 0));
    // LOST to the node's limit (its newest 128 kept while no page reads them): THE NODE SAYS WHICH (`dropped`, their
    // numbers) — those past what was recorded here REPORTED. Never guessed from a gap: a case the node records again is
    // re-numbered, its old number a gap with nothing lost (12-19, a false "2 of the node's steps dropped").
    const lost = (st.dropped ?? []).filter(n => Number(n) > since).length;
    if (since > 0 && lost) life.transition("group", "account", "node-dropped", { by: "node", why: `${lost} of the node's steps dropped before a page read them`, n: lost });
    // Each by ITS OWN NAME (`rules::steps`, one list); a name the list does not know (an older build's) as `node-step` —
    // one step never stops the rest.
    for (const d of fresh) {
      const known = !!life.MACHINES.group.events[d.step] && !life.MACHINES.group.events[d.step].to;
      const detail = { by: "node", why: known ? d.why : `${d.step}: ${d.why}`, at: d.at, seq: d.seq, ...(d.did ? { to: d.did.replace(/^did:craftec:/, "").slice(0, 6) } : {}) };
      try {
        // (THE NODE MOVED ITS KEYS: the space's keys this page holds dropped, its tables told — above, by this page's own
        // look at the node's sequence.)
        // (A step about no space — the node's re-key turns: `steps::ACCOUNT` — is the account's.)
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
      let v = it ? conversation.rowOf(it.desc, it.desc.kind === "direct" ? { with: it.desc.owner } : {}) : null;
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
  // REFUSED (its table not answered for, no generation to write with yet): the space still works without it, so it is
  // tried again later and later, 5 min doubling to an hour, never each tick (12-25, live: asked for 2 min and refused,
  // begun again 30 s after, for as long as the page was open).
  const describeAt = new Map(); // id → { at: not before, wait: the pause after the next refusal }
  function describeIn(sp, me) {
    const g = sp.governance;
    if (!g?.owner || !g.nonce || describing.has(sp.id) || Date.now() < (describeAt.get(sp.id)?.at ?? 0)) return;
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
        await (await storage.table(space.tableOf(sp, ABOUT), sp)).put(me.id, JSON.stringify(d), false); // (never the person's save, a click just before or not)
        await once.put(`about:${sp.id}`, String(Date.now()), false);
      })()
        .catch(e => {
          const wait = describeAt.get(sp.id)?.wait ?? 5 * 60000;
          describeAt.set(sp.id, { at: Date.now() + wait, wait: Math.min(wait * 2, 60 * 60000) });
          ctx.failed("upkeep", e, `${sp.name}: its description, tried again in ${wait / 60000} min: ${e?.message ?? e}`);
        })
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
      } else await (await (await ctx.require("storage")).table("keypacks")).put(`known-out:${id}|${k.ver}`, String(Date.now()), false);
    }
  }
  // THE MANDATE: every shared space this person is in, NAMED (its id, name, owner, channel; a group of another space,
  // its GROUP KEY — what the node keeps it to: `acts::kept`) — never its member list (the node reads that from the acts),
  // never an MLS group (K8.6: epoch 0, no state — the fields stay in the wire).
  // (`waiting`: the spaces just joined whose keys are not all here yet, `space.awaited`.)
  const FRESH = 20;
  const waiting = new Map();
  let handed = null, fresh = 0, turn = 0;
  async function mandate(me) {
    const spaces = [], all = await space.mine.strict();
    for (const sp of all) if (await space.awaited(sp)) waiting.set(sp.id, sp);
    // EVERY KIND (a server, a conversation, a level group, an audience, a circle): one follower for all.
    for (const sp of all) {
      // (Its GROUP KEY — a circle THIS PERSON made names its circle, `circle:<which>`: its node keeps it to their people.)
      const group = sp.circle && space.madeBy(sp, me.id) ? `circle:${sp.circle}` : (sp.group ?? null);
      spaces.push({ space: sp.id, name: sp.name, kind: sp.kind, owner: sp.governance.owner, nonce: sp.governance.nonce ?? null, channel: sp.tables.channel, epoch: 0, state: "", group });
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
    // (A SPACE NEW HERE: the ask its node sends is repeated after 6 s, in a request of this page — `upkeep: a new space`.)
    if (spaces.some(x => !handed?.has(x.space) && (handed || waiting.has(x.space)))) fresh = FRESH;
    handed = new Set(spaces.map(x => x.space));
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
  const life = lifecycle;
  const job = life.job("upkeep", { every: 30000, needs: () => keys.writable(), run: tick });
  // WHAT THE NODE WAITS FOR THIS PAGE TO GET (`identity.firstReads`): told with each answer too; asked for what a run with
  // no page's question wanted, and to say that a page is here. Every 3 s, inside the 5 s a silent page is given (`first.rs`
  // `ANSWER`): since 0.2.177 freenet hands what a delegate says in a contract's CHANGE only to the apps whose own runs made
  // that subscription (`served_apps`; ours are made by wake-ups too), so a page told there what is wanted never hears it
  // (12-26, 1.0.0: heard at its next beat, 10 s apart; past 5 s the delegate read the network itself, nobody answered 33 s).
  // In a hidden tab too (`hidden`): a page not looked at is still here.
  // …AND ON A DEVICE NOT PLACED YET, which writes nothing (12-27, Wren's login by words on v481): the login build reads
  // most there; the page spoke only while it got something, so 5 s after its last read it was gone, for 9 minutes.
  life.job("upkeep: first reads", { every: 3000, hidden: true, needs: async () => !!(await auth.check()) || "nobody is logged in", run: () => void ctx.background("upkeep: first reads", auth.identity.firstReads()) });
  // A SPACE JUST JOINED: what its node did is looked at every 2 s for 40 s, never at the next tick alone (12-26, mixed: the
  // node held the space's history 8 s after the join, its page read it at 20). Each look is a request too: the node's ask
  // for that history goes out once more in one, 6 s after the first (`history_round::soon`).
  // …and while it still waits for its keys, every 6 s (12-30: a new account's first space was in
  // its page's FIRST mandate, so never looked at, and one whose keys came after the 40 s was seen at the next tick: up to
  // a minute and a half with the keys already here). Where it stands is said in the same look.
  const look = async () => {
    await absorb();
    for (const sp of waiting.values()) {
      const said = nodeSaid.has(sp.id) && nodeSaid.get(sp.id) !== "keys-short" && (await conversation.selfState(sp));
      if (said?.placed) stands(sp, said);
      if (!(await space.awaited(sp))) waiting.delete(sp.id);
    }
  };
  let looking = null;
  life.job("upkeep: a new space", { every: 2000, needs: () => keys.writable(), run: () => void ((fresh-- > 0 || (waiting.size && ++turn % 3 === 0)) && (looking ??= ctx.background("upkeep: a new space", look()).finally(() => (looking = null)))) });
  // THE NODE's WRITES THIS PAGE CARRIES (interim — `identity.carryForNode`: a sole holder's writes freenet 0.2.146 does
  // not host when its delegate puts them), every 30 s.
  life.job("upkeep: carry", { every: 30000, needs: () => keys.writable(), run: () => void ctx.background("upkeep: carry", auth.identity.carryForNode()) });
  // A SPACE THE NODE IS NOT HANDED (its `Decide` said so — a space made a moment ago, its first write asking): the
  // mandate handed at once, never at the next tick (the write waits on the node's mark for it, G2c 3a).
  addEventListener("craftworks:mandate", () => ctx.background("upkeep: mandate", space.account.strict().then(me => me && mandate(me))));
  addEventListener("craftworks:auth", () => job.now());
  return { tick };
}
