// NODES, an app (`#/nodes`; owner 10-11: "my machines and the work they do"): the account's nodes, each a row read
// from the PUBLIC records (its standing record, the witness lot) — what it holds and proves for the network, which one
// holds the account's witness seat — the files this node keeps, and the data the account used. Money is the Wallet's;
// the network as a whole is the Network app's.
export async function mount(ctx, el) {
  const theme = await ctx.require("theme");
  const { h, icon, cell, table, stats } = theme;
  el.innerHTML = `<style>@layer apps {
    .nd { display: grid; gap: calc(var(--cw-space-5) * 1.3); padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); max-width: 1040px; }
    .nd > div { display: grid; gap: calc(var(--cw-space-5) * 1.3); min-width: 0; }
    .nd section { display: grid; gap: var(--cw-space-3); min-width: 0; }
    .nd h3, .nd p { margin: 0; }
    .nd h3 { font-size: var(--cw-text-lg); }
    .nd .note { color: var(--cw-muted); font-size: var(--cw-text-sm); max-width: 70ch; }
    /* ONE NODE: which it is, and its numbers. */
    .nd .node { display: grid; gap: var(--cw-space-4); padding: var(--cw-space-4); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); }
    .nd .node > header { display: flex; align-items: center; gap: var(--cw-space-3); flex-wrap: wrap; }
    .nd .node > header .pic { width: 40px; height: 40px; border-radius: var(--cw-radius-sm); background: var(--cw-accent-soft); color: var(--cw-accent); display: grid; place-items: center; font-size: var(--cw-text-lg); }
    .nd .node code { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .nd .tag { border-radius: var(--cw-radius-pill); padding: 2px 10px; background: var(--cw-accent-soft); color: var(--cw-accent); font-size: var(--cw-text-xs); font-weight: 600; }
  }</style><div class="nd"><div data-x="body"></div></div>`;
  const body = el.querySelector('[data-x="body"]');
  const PAGES = [["", "Nodes"], ["data", "Data used"]];
  const TITLES = { "": ["Your nodes", "The machines on your account, and the work they do for the network"], data: ["Data used", "What you watched, listened to and opened, and the data it took"] };
  const page = PAGES.some(([k]) => k === (ctx.sub ?? "")) ? (ctx.sub ?? "") : "";
  (await ctx.require("where")).menu(PAGES.map(([k, label]) => ({ label, icon: { data: "chart" }[k] ?? "nodes", href: k ? `#/nodes/${k}` : "#/nodes", on: k === page })));
  const size = b => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b >= 1e3 ? `${Math.round(b / 1e3)} KB` : `${b} B`);
  const craft = n => (Number(BigInt(n ?? "0") / 1000000n) / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 });
  const section = (title, note, n) => h("section", {}, title ? h("h3", { textContent: title }) : null, note ? h("p", { className: "note", textContent: note }) : null, n);
  // (The month to look at: Data used's, in its head.)
  const headEl = theme.head(...[TITLES[page][0], { sub: TITLES[page][1] }]);
  el.querySelector(".nd").prepend(headEl);

  // NODES: the account row, then one row per node.
  async function nodes() {
    const tokens = await ctx.require("tokens");
    if (!tokens.on) return [theme.state("This site does not run the keeping of files for others yet.")];
    const [node, auth, membership, beaconSvc, statement, standingCode, beaconCode] = await Promise.all(["node", "auth", "membership", "beacon", "statement", "standing-wasm", "beacon-wasm"].map(n => ctx.require(n)));
    const { core } = node;
    const Core = node.glue.CraftworksCore;
    const { bytes, hexOf } = tokens;
    const me = await auth.check();
    const did = hexOf(me.didBytes);
    const height = beaconSvc.status().height ?? 0;
    const e = Math.floor(height / Core.standing_epoch());
    const c = Math.floor(height / Core.clock().claims);
    const stateOf = async idBytes => {
      const id = hexOf(idBytes);
      await tokens.read(id);
      return core.held_state(id) ?? null;
    };
    // The witness SEAT: the account's place among the VALID STAKERS of this claims epoch (and the next, as far as its
    // claims are accepted yet), naming one node's key.
    const seat = {};
    for (const x of [c, c + 1]) {
      const v = await ctx.optional("nodes-app: tokens.run", tokens.run(() => core.stakers(tokens.code, tokens.beacon, tokens.idlogCode, tokens.lot.bag, tokens.lot.beacon, x)), () => []);
      const mine = (v ?? []).find(k => k.owner === did);
      if (mine) seat[x] = mine;
    }
    // ACCOUNT: the last two epochs' statement lines.
    const acct = [];
    for (const x of [e - 1, e - 2].filter(y => y >= 0)) {
      const p = await ctx.optional("nodes-app: statement.paid", statement.paid(x, did), () => null);
      acct.push([cell(String(x), "num"), p && p.keeper !== "0" ? cell("yes", "ok") : cell("no", "no"), cell(p ? craft(p.keeper) : "0", "num"), cell(p ? craft(p.witness) : "0", "num")]);
    }
    const seats = [c, c + 1].map(x => (seat[x] ? `Epoch ${x}: node ${seat[x].key.slice(0, 8)}, ${craft(seat[x].amount)} staked` : `Epoch ${x}: no seat`)).join(". ");
    // NODES: each node's standing record (its key names it).
    const list = (await membership.nodes()) ?? [{ index: 0, key: me.member, me: true }];
    const rows = [];
    for (const n of list) {
      const key = n.key.toLowerCase();
      const rec = await stateOf(Core.keeper_record_id(standingCode, beaconCode, tokens.beacon, bytes(key)));
      const eps = rec ? Core.standing_read(rec) : [];
      const now = eps.find(x => x.epoch === e);
      const last = eps.find(x => x.epoch === e - 1);
      const lastSeen = eps.map(x => x.last).find(x => x != null);
      const holds = Object.values(seat).some(s => s.key === key);
      rows.push(
        h("article", { className: "node" },
          h("header", {}, h("span", { className: "pic" }, icon("nodes")), h("b", { textContent: `Node ${n.index}` }), h("code", { textContent: `${key.slice(0, 16)}…` }), n.me ? h("span", { className: "tag", textContent: "This node" }) : null, holds ? h("span", { className: "tag", textContent: "Holds your witness seat" }) : null),
          stats([
            ["Keeping", now ? size(now.bytes) : "—"],
            ["Pieces", now ? String(now.pieces) : "—"],
            ["Checks answered", String(now?.answers ?? 0)],
            ["Epoch before", String(last?.answers ?? 0)],
            ["Last answer", lastSeen != null ? `at ${lastSeen}` : "never"],
          ])),
      );
    }
    return [
      ...rows,
      section("What your account earned", `All your nodes together. Witness seat: ${seats}.`, table([["Epoch", "num"], ["Counted as keeper"], ["As keeper ($CRAFT, staked)", "num"], ["As witness ($CRAFT)", "num"]], acct)),
    ];
  }

  // DATA USED: what the account watched, listened to and opened, and the data it took (its `usage` table).
  async function data() {
    const [usage, items] = await Promise.all(["usage", "items"].map(n => ctx.require(n)));
    const index = await ctx.require("index");
    const months = [0, 1, 2].map(n => index.monthBefore(index.monthOf(), n));
    const pick = Object.assign(document.createElement("select"), { title: "Month" });
    pick.append(...months.map(m => Object.assign(document.createElement("option"), { value: m, textContent: m })));
    pick.value = data.month ?? months[0];
    pick.onchange = () => ((data.month = pick.value), show());
    const clock = s => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`);
    const rows = await usage.month(pick.value);
    const sum = k => rows.reduce((n, r) => n + (r[k] ?? 0), 0);
    const trs = rows.map(r => {
      const what = document.createElement("td");
      what.append(!r.ref.startsWith("file:") ? Object.assign(document.createElement("a"), { href: items.pageOf(r.ref, r.kind), textContent: r.title || r.kind || "an item" }) : `a file (${r.ref.slice(5, 13)}…)`);
      return [what, cell(r.s ? clock(r.s) : "—", "num"), cell(r.b ? size(r.b) : "—", "num"), cell(r.n ? String(r.n) : "—", "num")];
    });
    if (!headEl.contains(pick)) headEl.querySelector("select")?.remove(), headEl.append(pick);
    return [stats([["Time", clock(sum("s"))], ["Data", size(sum("b"))], ["Opened", String(sum("n"))]]), section(null, null, table([["What"], ["Time", "num"], ["Data", "num"], ["Opened", "num"]], trs, [cell("Total"), cell(clock(sum("s")), "num"), cell(size(sum("b")), "num"), cell(String(sum("n")), "num")]))];
  }

  // A VIEW (`ctx.view`, render form): built again when what it reads changes, put in place only when it differs.
  const view = ctx.view(body, {
    render: async () => {
      const box = h("div", { style: "display:contents" });
      box.append(...(await (page === "data" ? data() : nodes())));
      return box;
    },
  });
  const show = () => view.refresh();
}
