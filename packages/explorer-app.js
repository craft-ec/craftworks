// NETWORK, an app (`#/network`; owner 10-11: "more transparent on what is happening … like a block explorer"):
// every public record the token machinery runs on, as tables — the clock, the epoch statements and their witnesses,
// the witness lot's entrants, the witness queue with each entry's signatures and status, the registries — yours
// marked (what your nodes do is the Nodes app's, your money the Wallet's). Read-only; every value is the core's reading of a public contract (`clock`, `statement_status`,
// `stakers`, `entry_status`, …). Refreshed as the beacon advances.
export async function mount(ctx, el) {
  const theme = await ctx.require("theme");
  const { h, cell, table, stats } = theme;
  el.innerHTML = `<style>@layer apps {
    .ex { display: grid; gap: calc(var(--cw-space-5) * 1.3); padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); max-width: 1040px; }
    .ex > div { display: grid; gap: calc(var(--cw-space-5) * 1.3); min-width: 0; }
    .ex section { display: grid; gap: var(--cw-space-3); min-width: 0; }
    .ex h3, .ex p { margin: 0; }
    .ex h3 { font-size: var(--cw-text-lg); }
    .ex .note { color: var(--cw-muted); font-size: var(--cw-text-sm); max-width: 70ch; }
    .ex code { font-size: var(--cw-text-sm); }
  }</style><div class="ex"><div data-x="body"></div></div>`;
  (await ctx.require("where")).menu([{ label: "Overview", icon: "network", href: "#/network", on: true }]);
  const headEl = theme.head("Network", { sub: "Reading…" });
  el.querySelector(".ex").prepend(headEl);
  const said = headEl.querySelector("p");
  const body = el.querySelector('[data-x="body"]');
  const tokens = await ctx.require("tokens");
  if (!tokens.on) return (said.textContent = "This site does not follow the token network yet.");
  const [node, index, beaconSvc, statement, keeper, auth] = await Promise.all(["node", "index", "beacon", "statement", "keeper", "auth"].map(n => ctx.require(n)));
  const { core } = node;
  const Core = node.glue.CraftworksCore;
  const { run, lot, bytes, hexOf } = tokens;
  const me = await auth.check();
  // A guest reads the same public records; "you" and "this node" mark nothing.
  const myDid = me ? hexOf(me.didBytes) : null;
  const myKey = me?.member?.toLowerCase() ?? null;
  const clk = Core.clock();
  const short = h => (h ? `${h.slice(0, 8)}…` : "—");
  const craft = n => (Number(BigInt(n) / 1000000n) / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 });
  const code = t => {
    const td = document.createElement("td");
    td.append(Object.assign(document.createElement("code"), { textContent: t }));
    return td;
  };
  const section = (title, note, node_) => h("section", {}, h("h3", { textContent: title }), h("p", { className: "note", textContent: note }), node_);
  // A contract's state as the node gives it (null: not there).
  const stateOf = async idBytes => {
    const idHex = hexOf(idBytes);
    await tokens.read(idHex);
    return core.held_state(idHex) ?? null;
  };

  // A VIEW (`ctx.view`, render form): built again on each data change and each beacon height, put in place only when
  // it differs.
  async function draw() {
    const height = beaconSvc.status().height;
    if (height == null) return (said.textContent = "Reading the clock…"), theme.loading("Reading the network…");
    const e = Math.floor(height / clk.standing);
    const c = Math.floor(height / clk.claims);
    const parts = [];

    // CLOCK
    parts.push(section("Clock", "One clock for the whole network: every stamp, epoch and lot is read from it.", stats([["Height", String(height)], ["Standing epoch", String(e)], ["Claims epoch", String(c)], ["Next claims epoch at", String((c + 1) * clk.claims)], ["Its entrants close at", String((c + 1) * clk.claims - clk.lead)]])));

    // REGISTRIES
    const net = await ctx.optional("explorer-app: keeper.network", keeper.network?.(e), () => null);
    if (net) parts.push(section("Kept by the network", "What is kept, and by how many (this epoch and the last).", stats([["Files", String(net.files)], ["Size", theme.size(net.bytes)], ["Keepers", String(net.keepers)]])));

    // STATEMENTS
    const st = [];
    for (let x = e; x >= Math.max(0, e - 3); x--) {
      const posted = (await index.bag.read(Core.statement_bag_address(x), "reading an epoch's statement")).map(p => Core.statement_posted_read(p)).filter(p => p?.epoch === x);
      const iss = await ctx.optional("explorer-app: statement.issuance", statement.issuance(x), () => null);
      if (!posted.length) st.push([cell(String(x), "num"), cell("not posted yet"), cell(""), cell(iss ? String(iss.keepers) : "—", "num"), cell(iss ? craft(iss.total) : "—", "num")]);
      for (const p of posted) {
        const s = await run(() => core.statement_status(tokens.code, tokens.beacon, tokens.idlogCode, lot.pool, lot.bag, lot.beacon, x, p.root)).catch(err => ({ waiting: err.message ?? String(err) }));
        st.push([cell(String(x), "num"), code(short(p.root)), s?.accepted != null ? cell(`accepted (${s.accepted})`, "ok") : cell(s?.waiting ?? "—", "wait"), cell(iss ? String(iss.keepers) : "—", "num"), cell(iss ? craft(iss.total) : "—", "num")]);
      }
    }
    parts.push(section("Statements", "Who kept and earned in each epoch. It counts once its witnesses have signed it.", table([["Epoch", "num"], ["Root"], ["Witnesses"], ["Keepers paid", "num"], ["$CRAFT minted", "num"]], st)));

    // WITNESS LOT
    const lotRows = [];
    for (const x of [c, c + 1]) {
      const claims = (await ctx.optional("explorer-app: run", run(() => core.stakers(tokens.code, tokens.beacon, tokens.idlogCode, lot.bag, lot.beacon, x)), () => [])) ?? [];
      if (!claims.length) lotRows.push([cell(String(x), "num"), cell("no entrants: the baseline witnesses alone", "note"), cell(""), cell(""), cell("")]);
      for (const k of claims) lotRows.push([cell(String(x), "num"), cell(k.owner === myDid ? "you" : short(k.owner)), cell(craft(k.amount), "num"), code(short(k.key)), cell(k.key === myKey ? "this node" : "")]);
    }
    parts.push(section("Witness lot", "The accounts whose stake lets them be drawn as witnesses in each claims epoch.", table([["Claims epoch", "num"], ["Account"], ["$CRAFT staked", "num"], ["Witness key"], [""]], lotRows)));

    // WITNESS QUEUE
    const qRows = [];
    for (const x of [e, e - 1].filter(y => y >= 0)) {
      const items = await index.bag.chain(Core.witness_queue_address, x, "reading the witness queue");
      for (const it of items.slice(-25).reverse()) {
        const q = Core.queued_read(it);
        if (!q) continue;
        const s = await run(() => core.entry_status(tokens.code, tokens.beacon, tokens.idlogCode, lot.pool, lot.bag, lot.beacon, it)).catch(err => ({ missing: err.message ?? String(err) }));
        const status = s?.missing ? cell(s.missing, "bad") : s?.accepted != null ? cell(`accepted (${s.accepted})`, "ok") : cell(s?.waiting ?? "—", "wait");
        qRows.push([cell(String(x), "num"), code(short(q.token)), cell(q.owner === myDid ? "you" : short(q.owner)), cell(String(q.seq), "num"), cell(s?.kind ?? "—"), cell(s?.stamp != null ? String(s.stamp) : "—", "num"), cell(s?.signatures != null ? String(s.signatures) : "—", "num"), status]);
      }
    }
    parts.push(section("Witness queue", "New token entries and their signatures (this epoch and the last, newest first).", table([["Epoch", "num"], ["Token"], ["Chain owner"], ["Seq", "num"], ["Entry"], ["Stamp", "num"], ["Signatures", "num"], ["Status"]], qRows)));

    said.textContent = `At height ${height}: the public records tokens and keepers run on`;
    const box = h("div", { style: "display:contents" });
    box.append(...parts);
    return box;
  }

  const view = ctx.view(body, { render: async () => (await draw()) ?? document.createTextNode("") });
  // (The beacon's clock: a new height is what this page shows — every 8 heights at most.)
  let drawnAt = -Infinity;
  beaconSvc.onHeight(at => {
    if (!el.isConnected || (at != null && at - drawnAt < 8)) return;
    drawnAt = at ?? drawnAt;
    view.refresh();
  });
}
