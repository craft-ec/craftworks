// WALLET, an app (`#/wallet`): this account's TOKENS (TOKEN §7c), held PRIVATELY (§7f, owner 10-10: what an account
// holds is not linkable to its DID). SEND to anyone by their id: a fresh one-time owner derived from their card's PAY
// KEYS, announced in the epoch's PAYMENTS BAGS (never their inbox: its address is their DID's). RECEIVE by SCANNING
// the bags with this wallet's scan key — each payment found is kept, its credit taken once its margin has passed
// (worked, no signature; while one is inside its margin, again each time the beacon advances). The wallet SEED and
// what it found are the account's private table `wallet` (sealed, on every device, recovered by the words); the card
// carries the pay keys (all of it `tokens.purse`). The DID chain holds only stake: anything spendable on it is MOVED TO
// PRIVATE (a payment to the account's own card) before it is spent; no send from a DID. No token is MADE
// here (owner 10-10: a page that made them would let anyone flood the network with tokens). The tokens listed are the
// account's table `tokens`. UI only: every entry is the core's (`wallet_*`, `stealth_*`), every step `tokens`' run.
export async function mount(ctx, el) {
  el.innerHTML = `<style>@layer apps {
    .wl { display: grid; gap: var(--cw-space-5); min-width: 0; }
    .wl.page { padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); max-width: 760px; }
    .wl.page > .note:empty { display: none; }
    .wl h2, .wl h3, .wl p { margin: 0; }
    .wl h2, .wl h3 { font-size: 1.05rem; }
    .wl section { display: grid; gap: var(--cw-space-3); min-width: 0; }
    .wl .note { color: var(--cw-muted); font-size: var(--cw-text-sm); overflow-wrap: anywhere; }
    .wl .said { color: var(--cw-danger); font-size: var(--cw-text-sm); }
    .wl .said:empty { display: none; }
    /* WHAT IS HELD: the amount first, where it is under it. */
    .wl .held { display: grid; gap: 4px; padding: var(--cw-space-5); border-radius: var(--cw-radius); background: var(--cw-accent-soft); color: inherit; text-decoration: none; }
    .wl .held .name { font-weight: 600; color: var(--cw-accent); }
    .wl .held .big { font-size: clamp(1.9rem, 7vw, 2.6rem); line-height: 1.15; font-variant-numeric: tabular-nums; font-weight: 700; letter-spacing: -.02em; overflow-wrap: anywhere; }
    .wl .send { display: grid; grid-template-columns: minmax(0, 1fr) 150px auto; gap: var(--cw-space-3); align-items: end; }
    .wl .add { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--cw-space-3); align-items: end; }
    .wl .give { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
    @media (max-width: 560px) { .wl .send { grid-template-columns: minmax(0, 1fr) auto; } .wl .send label:first-child { grid-column: 1 / -1; } }
    .wl label { display: grid; gap: 5px; font-size: var(--cw-text-sm); font-weight: 600; }
    .wl label input { width: 100%; box-sizing: border-box; padding: 10px 12px; font-weight: 400; }
    .wl .amount { font-variant-numeric: tabular-nums; font-weight: 600; color: var(--cw-fg); font-size: 1rem; }
    .wl .amount.in { color: var(--cw-ok); }
    .wl .chip { display: inline-block; padding: 1px 9px; border-radius: 999px; font-size: var(--cw-text-xs); background: var(--cw-hover); color: var(--cw-muted); white-space: nowrap; }
    .wl .chip.accepted { color: var(--cw-ok); }
    .wl .line { display: grid; justify-items: end; gap: 2px; }
  }</style><div class="wl page"></div>`;
  const theme = await ctx.require("theme");
  const { h, icon } = theme;
  const root = el.querySelector(".wl");
  const tokens = await ctx.require("tokens");
  if (!tokens.on) {
    root.append(theme.head("Wallet"), theme.state("Tokens are not set up on this site."));
    return;
  }
  const [node, storage, conversation, directory, usage] = await Promise.all(["node", "storage", "conversation", "directory", "usage"].map(n => ctx.require(n)));
  const { core } = node;
  const { beacon, code, idlogCode, run, putAll, now, bytes, hexOf } = tokens;
  const table = await storage.table("tokens");

  // AMOUNTS: the smallest unit (a decimal string) shown with the token's decimals, and back.
  const shown = (v, dec) => {
    const n = BigInt(v);
    if (!dec) return n.toLocaleString();
    const p = 10n ** BigInt(dec);
    const frac = (n % p).toString().padStart(dec, "0").replace(/0+$/, "");
    return `${(n / p).toLocaleString()}${frac ? `.${frac}` : ""}`;
  };
  const units = (text, dec) => {
    const m = String(text).trim().match(/^(\d*)(?:\.(\d*))?$/);
    if (!m || (!m[1] && !m[2])) throw new Error("an amount is a number");
    const frac = (m[2] ?? "").replace(/0+$/, "");
    if (frac.length > dec) throw new Error(`at most ${dec} decimals`);
    return (BigInt(m[1] || "0") * 10n ** BigInt(dec) + BigInt(frac.padEnd(dec, "0") || "0")).toString();
  };

  const { purse } = tokens;

  // A token as this account holds it: PRIVATELY (its one-time chains: payments found, an edition's sales) and on its
  // DID chain (stake; anything spendable there waits to be moved to private), summed.
  async function viewOf(id, me) {
    const v = await run(() => core.wallet_view(code, beacon, idlogCode, bytes(id), me.didBytes));
    const mine = purse.found().filter(f => f.token === id);
    const p = mine.length ? await run(() => core.wallet_private(code, beacon, idlogCode, bytes(id), mine.map(f => bytes(f.to)))) : { balance: "0", chains: [] };
    const onId = BigInt(v.begun || v.creator !== hexOf(me.didBytes) ? v.balance : v.supply);
    // ARRIVING: payments found and not yet taken — a payment to you, or a send's rest moving to a fresh address of
    // yours — counted in the total (shown as arriving), not lost from it while their witnesses sign.
    const waiting = mine.filter(f => !f.done && !f.edition);
    const amounts = await Promise.all(waiting.map(f => ctx.optional("wallet-app: purse.status", purse.status(f.a).then(s => BigInt(s?.amount ?? 0)), () => 0n)));
    const arriving = amounts.reduce((a, b) => a + b, 0n);
    // STAKED: locked on the DID chain (matched $CRAFT), counted in the total, never sent.
    return { ...v, onId: onId.toString(), private: p.balance, arriving: arriving.toString(), chains: p.chains.filter(c => c.balance !== "0").length, total: (onId + BigInt(p.balance) + arriving + BigInt(v.staked ?? 0)).toString() };
  }

  // SEND to a person, privately: their card's pay keys, from this wallet's private chains only (§7f: a DID holds
  // only stake — what is on it is moved to private first).
  async function send(id, toText, amountText, dec) {
    const to = await conversation.person(toText.trim());
    if (!to) throw new Error("no such person: an id (did:craftec:…) or name#abc123 of someone you know");
    const amount = units(amountText, dec);
    if (amount === "0") throw new Error("send more than nothing");
    const pay = (await directory.card(to, { fresh: true }))?.pay;
    if (!pay) throw new Error(`${directory.shown(to)} has no pay keys yet: they open their Wallet once`);
    await purse.pay(id, pay, amount, to);
    return { to };
  }

  // A token's BALANCE line: its total and where it is (private chains · on the id).
  const whereOf = v => [v.private !== "0" ? `${shown(v.private, v.decimals)} to spend` : null, v.arriving && v.arriving !== "0" ? `${shown(v.arriving, v.decimals)} arriving` : null, v.onId !== "0" ? `${shown(v.onId, v.decimals)} to move to private` : null, v.staked && v.staked !== "0" ? `${shown(v.staked, v.decimals)} staked (locked, earned by keeping)` : null].filter(Boolean).join(" · ");

  // THE LIST: a card per token (its balance), opening its page.
  function card(id, me, big = false) {
    const box = h("div", {}, h("span", { className: "note", textContent: "Reading…" }));
    viewOf(id, me).then(
      v => {
        const href = `#/wallet/t/${id}`;
        box.replaceChildren(big
          ? h("a", { className: "held", href }, h("span", { className: "name", textContent: v.name || "A token" }), h("span", { className: "big", textContent: shown(v.total, v.decimals) }), h("span", { className: "note", textContent: whereOf(v) || "Nothing held yet" }))
          : theme.row({ pic: theme.face(v.name || "?", id, { size: 44 }), name: v.name || "A token", sub: whereOf(v) || "Nothing held", end: [h("span", { className: "amount", textContent: shown(v.total, v.decimals) })], href }));
      },
      e => box.replaceChildren(h("span", { className: "said", textContent: `${id.slice(0, 12)}… could not be read: ${ctx.say(e)}` })),
    );
    return box;
  }

  // WHEN, from wall-clock ms: "just now", "5 min ago", "3 h ago", or the date.
  const when = at => {
    if (!at) return "—";
    const s = (Date.now() - at) / 1000;
    return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(at).toLocaleDateString();
  };
  // A payment's STATUS as a chip (its reason, when waiting, in its title).
  const chip = st => {
    if (!st || st.stage === "missing") return h("span", { className: "chip settling", textContent: "not seen yet", title: st?.why ?? "" });
    if (st.stage === "accepted") return h("span", { className: "chip accepted", textContent: `accepted`, title: `signed for ${st.signed} of its 16 witness seats` });
    if (st.stage === "witnessing") return h("span", { className: "chip witnessing", textContent: "waiting for witnesses", title: st.why ?? "" });
    if (st.stage === "superseded") return h("span", { className: "chip settling", textContent: "returned to its sender", title: st.why ?? "" });
    return h("span", { className: "chip settling", textContent: "settling", title: "inside its margin: final in a few beacon steps" });
  };

  // A TOKEN's PAGE: its balance, send, move to private, and its HISTORY with each payment's status.
  function detail(id, me) {
    const out = h("div", { className: "wl" }, theme.back("#/wallet", "Tokens"));
    const head = h("section", {}, h("span", { className: "note", textContent: "Reading…" }));
    const said = h("span", { className: "said" });
    const hist = h("section", {}, h("h3", { textContent: "History" }));
    out.append(head, hist);
    viewOf(id, me).then(
      v => {
        const to = h("input", { placeholder: "name#abc123 or their id" });
        const amount = h("input", { placeholder: "0", inputMode: "decimal" });
        const go = h("button", { type: "submit", className: "cw-btn primary", textContent: "Send" });
        const f = h("form", { className: "send" }, h("label", {}, "To", to), h("label", {}, "Amount", amount), go);
        f.onsubmit = async ev => {
          ev.preventDefault();
          go.disabled = true;
          said.textContent = "";
          try {
            const r = await send(id, to.value, amount.value, v.decimals);
            status.textContent = `Sent ${amount.value.trim()} ${v.name} to ${directory.shown(r.to)}, privately.`;
            draw();
          } catch (e) {
            said.textContent = ctx.say(e);
            go.disabled = false;
          }
        };
        // MOVE TO PRIVATE what is spendable on the id (its genesis, a payment from before, unstaked stake).
        const move = v.onId !== "0" ? h("button", { type: "button", textContent: `Move ${shown(v.onId, v.decimals)} to private` }) : null;
        if (move)
          move.onclick = async () => {
            move.disabled = true;
            said.textContent = "";
            try {
              await purse.shield(me, id, v.onId);
              status.textContent = `Moved ${shown(v.onId, v.decimals)} ${v.name} to private: taken in a moment.`;
              receive();
              draw();
            } catch (e) {
              said.textContent = ctx.say(e);
              move.disabled = false;
            }
          };
        const made = v.creator === hexOf(me.didBytes);
        head.replaceChildren(
          h("div", { className: "held" }, h("span", { className: "name", textContent: v.name || "A token" }), h("span", { className: "big", textContent: shown(v.total, v.decimals) }), h("span", { className: "note", textContent: whereOf(v) || "Nothing held yet" }), made ? h("span", { className: "note", textContent: `You made it: ${shown(v.supply, v.decimals)} in all` }) : null),
          // (Send only what is spendable: staked is locked.)
          ...[move, BigInt(v.private) + BigInt(v.onId) > 0n ? f : null, said].filter(Boolean),
          h("span", { className: "note", textContent: `Its id: ${id}` }),
        );
        // THE HISTORY, newest first (the last 40): each line's status read from its chain and its witnesses.
        const items = purse.history(id).slice(0, 40);
        const matches = [...(v.matches ?? [])].reverse();
        if (!items.length && !matches.length) return hist.append(h("p", { className: "note", textContent: "Nothing yet." }));
        const tb = h("div", { className: "cw-rows" });
        hist.append(tb);
        const line = (pic, name, sub, amount, st) => theme.row({ pic: icon(pic), name, sub, end: [h("span", { className: "line" }, amount, st)] });
        // MATCHED (TOKEN §7g): as much new $CRAFT as each contribution paid this account, locked.
        for (const m of matches) tb.append(line("star", "Matched what you were paid", "From contributions", h("span", { className: "amount in", textContent: `+${shown(m.amount, v.decimals)}` }), h("span", { className: "chip accepted", textContent: "locked" })));
        for (const it of items) {
          const what = it.kind === "send" ? `Sent to ${it.to ? directory.shown(it.to) : "someone"}` : it.kind === "shield" ? "Moved to private" : it.kind === "sale" ? "A sale of your edition" : "Received (private)";
          const out = it.kind === "send";
          const amt = h("span", { className: `amount ${out ? "out" : "in"}`, textContent: "…" });
          const st = h("span", {}, h("span", { className: "note", textContent: "…" }));
          tb.append(line(out ? "arrowup" : it.kind === "shield" ? "lock" : "arrowdown", what, when(it.at), amt, st));
          purse.status(it.a).then(
            s => {
              amt.textContent = s && s.stage !== "missing" ? `${out ? "−" : "+"}${shown(s.amount, v.decimals)}` : "—";
              if (s?.stage === "missing") ctx.log("wallet", { what: `${what}: not seen — ${s.why}` });
              st.replaceChildren(chip(s));
            },
            e => st.replaceChildren(h("span", { className: "said", textContent: ctx.say(e) })),
          );
        }
      },
      e => head.replaceChildren(h("span", { className: "said", textContent: `${id.slice(0, 12)}… could not be read: ${ctx.say(e)}` })),
    );
    return out;
  }

  async function list(me) {
    const out = h("div", { className: "wl" });
    const said = h("span", { className: "note" });
    const add = h("input", { placeholder: "Its id (64 letters and numbers)" });
    const addGo = h("button", { type: "submit", className: "cw-btn", textContent: "Add" });
    const addForm = h("form", { className: "add" }, h("label", {}, "Add a token", add), addGo);
    addForm.onsubmit = async ev => {
      ev.preventDefault();
      const id = add.value.trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(id)) return (said.textContent = "a token's id is 64 hex characters");
      try {
        const v = await viewOf(id, me);
        await table.put(id, JSON.stringify({ name: v.name }));
        draw();
      } catch (e) {
        said.textContent = ctx.say(e);
      }
    };
    const rows = table.rows();
    // $CRAFT always first (TOKEN §7g: one token, the same id for every page of this network), once anyone was paid.
    const { craft } = tokens;
    const craftCard = h("div");
    ctx.optional("wallet-app: viewOf", (craft ? viewOf(craft, me) : Promise.reject(new Error("no $CRAFT on this site"))).then(() => craftCard.replaceWith(card(craft, me, true))), () => craftCard.replaceWith(h("p", { className: "note", textContent: "$CRAFT: none on this network yet. Whoever a contribution pays gets as much of it." })));
    const others = rows.filter(r => r.key !== craft);
    out.append(craftCard, h("section", {}, h("h2", { textContent: "Other tokens" }), others.length ? h("div", { className: "cw-rows" }, ...others.map(r => card(r.key, me))) : h("p", { className: "note", textContent: "None yet. Someone can send you one, or add one by its id." }), addForm, said));
    return out;
  }

  // CONTRIBUTE (TOKEN §7h; `contributions`): your LEVEL, and each payment with where it stands. Who it goes to is said nowhere by
  // name: not to others, and not here either, beyond how much of it. EARNINGS: what pays you.
  const grid = (head, rows) => {
    const td = (v, i) => h("td", { className: i ? "num" : "" }, v instanceof Node ? v : String(v));
    return theme.table(head.map((x, i) => [x, i ? "num" : ""]), rows.map(r => r.map(td)), null);
  };
  const dayAt = t => new Date(t).toISOString().slice(0, 10);
  const STATES = {
    gathering: () => "getting the money together",
    sending: () => "on its way",
    waiting: () => "waiting to be approved",
    open: () => "waiting for others to join",
    sharing: c => `being shared out until ${dayAt(c.until)}`,
    counting: () => "being counted",
    paying: () => "being paid out",
    paid: () => "paid out",
    late: () => "came too late: the money comes back",
    back: () => "came too late: the money is back",
  };
  async function contribute() {
    const contributions = await ctx.require("contributions");
    if (!contributions.on) return theme.state("Contributing is not set up on this site.");
    const [dec, lv, plan, cs, part] = await Promise.all([contributions.decimals(), ctx.optional("wallet-app: contributions.level", contributions.level(), () => null), contributions.levelPlan(), contributions.list(), contributions.whole(contributions.unit)]);
    // THE AMOUNTS: whole parts of a fixed size, so that no amount tells one payer from another.
    const levelAt = n => contributions.levelFrom([{ at: Date.now(), amount: part * n, days: 30 }]);
    const much = h("select", {}, ...[1, 2, 4, 10, 20].map(n => h("option", { value: String(n), textContent: `${shown(contributions.unit * BigInt(n), dec)} for 30 days (${levelAt(n).name})` })));
    much.setAttribute("aria-label", "Amount");
    const give = h("button", { type: "submit", className: "cw-btn primary", textContent: "Contribute" });
    const said = h("p", { className: "said", role: "alert" });
    const form = h("form", { className: "give" }, much, give);
    form.onsubmit = async e => {
      e.preventDefault();
      give.disabled = true;
      said.textContent = "";
      try {
        await contributions.give(Number(much.value));
        draw();
      } catch (err) {
        said.textContent = ctx.say(err);
      }
      give.disabled = false;
    };
    // TOO FEW TO HIDE AMONG: asked, once a payment.
    const asks = cs.filter(c => c.few).map(c => {
      const yes = h("button", { type: "button", className: "cw-btn primary", textContent: "Share it anyway" });
      const no = h("button", { type: "button", className: "cw-btn", textContent: "Leave it to Craftworks" });
      yes.onclick = () => ctx.background("wallet-app: goOn", contributions.goOn(c.key, true).then(draw));
      no.onclick = () => ctx.background("wallet-app: goOn", contributions.goOn(c.key, false).then(draw));
      return h("div", {}, h("p", { className: "note", textContent: `Only ${c.people} ${c.people === 1 ? "person" : "people"} paid in the same round as your payment of ${usage.dayOf(c.at)}, so others could guess whose work you use. Nothing is shared until you choose.` }), h("div", { className: "give" }, yes, no));
    });
    return h("div", { className: "wl" },
      h("section", {}, h("h3", { textContent: "Your level" }), grid(["Level", "Per month", "Until"], lv ? [[lv.name, String(lv.perMonth), plan.find(p => p.id === lv.id)?.until ?? "—"], ...plan.filter(p => p.id !== lv.id).map(p => [p.name, "", p.until])] : [])),
      h("section", {}, h("h3", { textContent: "Contribute" }), h("p", { className: "note", textContent: "Of 100: 90 to the people whose work you use, 10 to Craftworks. Everyone can see that you paid, but not who it goes to. It can't be taken back." }), form, said),
      ...asks,
      cs.length ? h("section", {}, h("h3", { textContent: "What you gave" }), grid(["From", "To", "Amount", "Shared so far", ""], cs.map(c => [usage.dayOf(c.at), usage.dayOf(c.at + (c.days - 1) * 86400000), String(c.amount), c.notes ? `${c.written} of ${c.notes} parts` : "", STATES[c.state](c)]).reverse())) : null);
  }
  async function earnings() {
    const contributions = await ctx.require("contributions");
    if (!contributions.on) return theme.state("Contributing is not set up on this site.");
    const [dec, list] = [await contributions.decimals(), await contributions.paid()];
    if (!list.length) return theme.state("Nothing has paid you yet. When people who contribute use what you made, their part for you is added up every few weeks and shows here.");
    return h("div", { className: "wl" },
      h("p", { className: "note", textContent: "What everyone who used your work gave you, added up. You get as much new $CRAFT with it, locked." }),
      grid(["Counted", "Yours", ""], list.map(c => [dayAt(c.at), shown(c.amount, dec), c.settled ? "paid" : "being paid out"])));
  }

  const status = h("p", { className: "note", role: "status" });
  const body = h("div");
  // CONTRIBUTE and EARNINGS come with the levels (`kinds.LEVELS_OPEN`): their addresses show the Tokens until then.
  const { LEVELS_OPEN } = await ctx.require("kinds");
  const tab = LEVELS_OPEN && (ctx.sub === "contribute" || ctx.sub === "earnings") ? ctx.sub : "";
  root.append(theme.head({ contribute: "Contribute", earnings: "Earnings" }[tab] ?? "Wallet"), status, body);
  const me = await (await ctx.require("auth")).check();
  purse.ensureCard(me).catch(e => ctx.failed("wallet", e, `the card's pay keys: ${e.message ?? e}`));
  // The VIEW: a token's page (`#/wallet/t/<id>`) or the list.
  const opened = /^t\/([0-9a-f]{64})$/.exec(ctx.sub ?? "")?.[1] ?? null;
  // THE TABS: Tokens (balances, a token's page), Contribute (what you give: your level, who it went to), Earnings (what
  // pays you) — every one money.
  (await ctx.require("where")).menu([["", "Tokens"], ...(LEVELS_OPEN ? [["contribute", "Contribute"], ["earnings", "Earnings"]] : [])].map(([k, label]) => ({ label, icon: { contribute: "star", earnings: "chart" }[k] ?? "wallet", href: k ? `#/wallet/${k}` : "#/wallet", on: k === tab })));
  // A VIEW (`ctx.view`, render form): built again when the purse or the table change, put in place only when it differs.
  const view = ctx.view(body, { render: async () => (tab === "contribute" ? await contribute() : tab === "earnings" ? await earnings() : opened ? detail(opened, me) : await list(me)) });
  const draw = () => view.refresh();
  // RECEIVE now, and again EACH TIME THE BEACON ADVANCES while the Wallet is open: a payment that arrives with the page
  // open is found (it was found only on opening), one waiting out its margin or its witnesses taken once it may be.
  // (Overlapping runs skipped; the subscription ends with the page.)
  const beaconSvc = await ctx.require("beacon");
  let busy = false;
  let waited = false;
  const receive = async () => {
    if (!el.isConnected) return stop();
    if (busy) return;
    busy = true;
    try {
      const r = await purse.receiveAll({ onToken: async t => table.rows().some(r => r.key === t) || (await table.put(t, JSON.stringify({ name: "" }))) });
      if (r.got) draw();
      else if (opened && waited) draw(); // a status moved on
      const waiting = (r.pending ?? 0) + (r.unwitnessed ?? 0);
      if (waiting) status.textContent = r.unwitnessed ? `${waiting} payment(s) to you waiting for their witnesses: taken once they sign.` : `${waiting} payment(s) to you on the way: taken in a moment.`;
      else if (waited || r.got) status.textContent = r.got ? "Received." : "";
      waited = waiting > 0;
    } catch (e) {
      ctx.failed("wallet", e, `receiving: ${e.message ?? e}`);
    } finally {
      busy = false;
    }
  };
  const stop = beaconSvc.onHeight(receive);
  receive();
}
