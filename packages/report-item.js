// REPORT AN ITEM, a service: something PUBLIC reported to the moderators (`moderators`), from its ⋯ menu (`actions`) in any
// app; and another look asked for, by the uploader of one they removed (`item-page`). A report hides nothing by itself. What
// came of it: Your reports (`reports`, from `moderation-desk`). A PROBLEM with the app is `report`'s, and goes to support.
//
//   const r = await ctx.require("report-item");
//   await r.may(ref, kind)          // is this one to report: public, and this site has moderators
//   await r.open(ref)               // the form
//   await r.open(ref, { look: true })   // its uploader's: another look
// (The PAGE's own, for an app in its frame too: `apphost`'s HOST.)
//
// ON THE NETWORK: `content reports <YYYY-MM>` (a chained bag), each one item sealed to every moderator there is then and to
// its reporter (`report.write`): { k: "content", id, ref, kind, title, by, why, text, look, at, r }. To anyone else it is
// noise. `r`: the first letters of the reporter's id, so that one person's reports count once; the uploader never reads it.
export const bagOf = (month, k = 0) => (k ? `content reports ${month} #${k}` : `content reports ${month}`);
const TEXT_MAX = 1000;
const MOST = 20; // moderators a report is sealed to

export async function start(ctx) {
  const [mods, report, rating, theme, bags, fault, kinds, { bytes, hex, within, WAIT }] = await Promise.all(["moderators", "report", "rating", "theme", "bags", "fault", "kinds", "node"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  document.head.append(h("style", { textContent: `@layer components {
    .cw-rpi { box-sizing: border-box; width: min(500px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); overflow-y: auto; }
    .cw-rpi form { display: grid; gap: var(--cw-space-3); min-width: 0; }
    .cw-rpi h2, .cw-rpi p { margin: 0; overflow-wrap: anywhere; } .cw-rpi .s { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-rpi .say { display: grid; gap: 6px; font-weight: 600; } .cw-rpi textarea { box-sizing: border-box; width: 100%; min-height: 84px; resize: vertical; padding: 10px 12px; font-weight: 400; }
    .cw-rpi .row { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--cw-space-2); } .cw-rpi .row p { flex: 1 1 180px; } .cw-rpi .bad { color: var(--cw-danger); }
    @media (max-width: 640px) { .cw-rpi textarea { font-size: 1rem; } .cw-rpi .row .cw-btn { flex: 1; } }
  }` }));
  const itemsP = () => ctx.require("items");

  const may = async (ref, kind) => mods.on && !!kinds.of(kind) && ctx.optional("report item: where it is", itemsP().then(i => i.placeOf(ref)).then(at => !!at.public), () => false);

  // THE READERS: the key each moderator's card names (`directory`: what anything to them alone is sealed with).
  async function readers() {
    const directory = await ctx.require("directory");
    const cards = await Promise.all(mods.holders().slice(0, MOST).map(x => ctx.optional("report item: a moderator's card", directory.card.strict(x.did), () => null)));
    const keys = cards.map(c => c?.inbox).filter(k => /^[0-9a-f]{64}$/.test(k ?? "")).map(bytes);
    if (!keys.length) throw Object.assign(new Error("The moderators can't be reached yet. Try again in a moment."), { kind: "transient" });
    return keys;
  }
  const waiting = new Map(); // what has not gone: sent again as the same one
  async function send(it, { why, text, look }) {
    const says = JSON.stringify([it.ref, why, text, look]);
    if (!waiting.has(says)) {
      const me = await within(ctx.optional("report item: the account", ctx.require("space").then(s => s.account.strict()), () => null), WAIT.hint, null);
      const at = Date.now();
      const { letter, found } = await report.letterFor(me, at, "content ");
      waiting.set(says, { me, found, letter, r: { k: "content", id: hex(crypto.getRandomValues(new Uint8Array(8))), ref: it.ref, kind: it.kind, title: String(it.title ?? "").slice(0, 120), by: it.by, why, text: text.slice(0, TEXT_MAX), look, at, r: String(me?.id ?? "").replace(/^did:craftec:/, "").slice(0, 8) || null } });
    }
    const w = waiting.get(says);
    w.item ??= report.write(w.letter, await readers(), w.r);
    await fault.attempt("report item", "sending a report", () => bags.chained((m, k) => bags.refAddress(bagOf(m, k)), report.monthOf(w.r.at), w.item, "sending a report", { sure: false, list: bagOf(report.monthOf(w.r.at)) }), { policy: report.policy });
    waiting.delete(says);
    // (Kept in the reporter's account: where it is and what opens it, never its words.)
    ctx.background("report item: kept", fault.attempt("report item", "keeping a report", async () => (await ctx.require("moderation-desk")).keep({ id: w.r.id, at: w.r.at, ref: w.r.ref, x: w.letter.x }, w.r), { policy: report.keeping }));
    return { known: !!w.me };
  }

  let shown = null;
  async function open(ref, { look = false } = {}) {
    if (shown?.open) return;
    const items = await itemsP();
    const it = await items.get.strict(ref, { outside: await items.outsideOf(ref) });
    if (!it) throw new Error("That item is not here any more.");
    const before = await within(ctx.optional("report item: reported before", ctx.require("moderation-desk").then(d => d.waiting(ref, look)), () => null), WAIT.hint, null);
    const d = (shown = h("dialog", { className: "cw-sheet cw-rpi" }));
    d.onclose = () => d.remove();
    const button = (textContent, onclick, primary = false) => h("button", { type: "button", className: `cw-btn${primary ? " primary" : ""}`, textContent, onclick });
    const end = (title, text, known) => d.replaceChildren(h("form", {}, h("h2", { textContent: title }), h("p", { textContent: text }), h("div", { className: "row" }, known ? button("Your reports", () => (d.close(), (location.hash = "#/reports"))) : null, button("Done", () => d.close(), true))));
    const ends = known => end(look ? "Sent" : "Report sent", known ? "A moderator will look at it. What came of it shows in Your reports." : "A moderator will look at it.", known);
    const why = look ? null : rating.choose("Why", Object.entries(mods.WHY).map(([id, w]) => [id, w.name, w.holds]));
    const say = h("textarea", { maxLength: TEXT_MAX });
    const said = h("p", { className: "s", role: "status" });
    const go = h("button", { type: "submit", className: "cw-btn primary", textContent: look ? "Ask for another look" : "Send report", disabled: !look });
    why?.el.addEventListener("change", () => (go.disabled = false));
    const form = h("form", { onsubmit: async e => {
      e.preventDefault();
      go.disabled = say.disabled = true;
      (said.className = "s"), (said.textContent = "Sending…");
      await send(it, { why: why?.value() ?? null, text: say.value.trim(), look }).then(x => ends(x.known), err => {
        go.disabled = say.disabled = false;
        (said.className = "bad"), (said.textContent = `Not sent, and nothing you wrote is lost. ${ctx.say(err)}`);
      });
    } },
      h("h2", { textContent: look ? "Ask for another look" : "Report this item" }),
      h("p", { className: "s", textContent: look ? `“${it.title || "This item"}”. A moderator reads what you write, and looks at it again.` : "Your report is private. The uploader is not told who sent it." }),
      why?.el ?? null,
      h("label", { className: "say" }, look ? "Why should it be shown? (optional)" : "What should we know? (optional)", say),
      h("div", { className: "row" }, said, button("Cancel", () => d.close()), go));
    if (before) end(look ? "You asked already" : "You reported this already", `That was ${theme.time(before.at).textContent}. A moderator will look at it.`, true);
    else d.append(form);
    d.setAttribute("aria-label", look ? "Ask for another look" : "Report this item");
    document.body.append(d);
    d.showModal();
  }
  return { may, open, bagOf };
}
