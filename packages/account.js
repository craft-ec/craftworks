// ACCOUNT, a PRIVATE page: it shows nothing until someone is logged in. It asks `login`, which shows its dialog if
// nobody is; closing the dialog goes home. It is the personal space's SETTINGS (`settings`: `#/settings/<sub>`). Its
// SUB-PAGES are in the top bar, one shown at a time:
// Card, Nodes, Security (how the keys stand), Storage, Apps, Content (what is shown of each content rating), Recovery (the words,
// and a passphrase carrying them), Moderation; Log out is the bar's action.
export async function mount(ctx, el) {
  const [auth, login, grantsOf, membership, keys, storage, blocks] = await Promise.all(
    ["auth", "login", "access", "membership", "keys", "storage", "blocks"].map(n => ctx.require(n)),
  );
  const s = await login.session();
  if (!s) {
    location.hash = "#/";
    return;
  }
  const theme = await ctx.require("theme");
  const { h, icon } = theme;
  const box = h("div", { className: "acc" });
  const style = h("style", { textContent: `@layer apps {
    .acc { padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); display: grid; gap: var(--cw-space-4); max-width: 860px; }
    .acc > * { min-width: 0; }
    .acc h1, .acc h3 { margin: 0; }
    .acc h3 { font-size: var(--cw-text-lg); }
    .acc section { display: grid; gap: var(--cw-space-3); min-width: 0; }
    .acc section + section { padding-top: var(--cw-space-5); border-top: 1px solid var(--cw-line); }
    .acc p { margin: 0; }
    .acc .note { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .acc .who { display: flex; align-items: center; gap: var(--cw-space-4); }
    .acc .who b { font-size: 1.35rem; }
    .acc form:not(.cw-appset) { display: grid; gap: var(--cw-space-3); justify-items: start; max-width: 560px; }
    .acc form[hidden], .acc label[hidden] { display: none; }
    .acc form label:not(:has([type=checkbox])) { display: grid; gap: 5px; width: 100%; font-weight: 600; font-size: var(--cw-text-sm); }
    .acc form label :is(input:not([type=checkbox]), textarea) { width: 100%; box-sizing: border-box; padding: 10px 12px; font-weight: 400; }
    .acc form.card-form { grid-template-columns: minmax(0, 1fr) auto; align-items: end; width: 100%; }
    .acc .id { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px var(--cw-space-3); align-items: center; padding: 12px 0; border-bottom: 1px solid var(--cw-line); }
    .acc .id b { font-weight: 600; }
    .acc .id code { grid-column: 1; color: var(--cw-muted); font-size: var(--cw-text-sm); overflow-wrap: anywhere; }
    .acc .id button { grid-column: 2; grid-row: 1 / span 2; }
    .acc ul { list-style: none; margin: 0; padding: 0; }
    .acc .facts li { padding: 11px 0; border-bottom: 1px solid var(--cw-line); display: flex; gap: var(--cw-space-3); }
    .acc .facts li .cw-i { color: var(--cw-accent); flex: none; margin-top: 2px; }
    .acc .asking { padding: 0 0 var(--cw-space-3) calc(44px + var(--cw-space-3) + var(--cw-space-2)); display: grid; gap: var(--cw-space-2); }
    .acc .tag { border-radius: var(--cw-radius-pill); padding: 2px 10px; background: var(--cw-accent-soft); color: var(--cw-accent); font-size: var(--cw-text-xs); font-weight: 600; }
    .acc .words { columns: 3 130px; margin: 0; padding: var(--cw-space-3) var(--cw-space-3) var(--cw-space-3) 2.6em; background: var(--cw-chrome); border-radius: var(--cw-radius); font-weight: 600; line-height: 1.9; }
    .acc .words:empty { display: none; }
    .acc table { border-collapse: collapse; width: 100%; font-size: var(--cw-text-sm); }
    .acc :is(th, td) { text-align: left; padding: 8px 12px 8px 0; border-bottom: 1px solid var(--cw-line); vertical-align: top; }
    .acc th { color: var(--cw-muted); font-weight: 600; white-space: nowrap; }
    .acc td:first-child { white-space: nowrap; font-weight: 600; }
    .acc details > summary { cursor: pointer; font-weight: 600; padding: 6px 0; }
    .acc .chips { display: flex; flex-wrap: wrap; gap: 6px; padding: var(--cw-space-2) 0 var(--cw-space-3); }
  }` });

  // Each sub-page: made only when it is the one shown.
  const idLine = (label, value) => {
    const copy = h("button", { type: "button", className: "cw-btn", textContent: "Copy", onclick: () => theme.copy(value).then(() => (copy.textContent = "Copied"), e => (copy.textContent = ctx.say(e))) });
    return h("div", { className: "id" }, h("b", { textContent: label }), h("code", { textContent: value }), copy);
    };
  const sections = {
    // PERMISSIONS: who may comment and vote on what you post, by default (each post can say otherwise), and who may
    // follow you — the personal space's rules (`app-settings`, as a shared space's are).
    async permissions() {
      box.append(await (await ctx.require("app-settings")).personalPage());
    },
    // CARD: who you are (your id, this node's key) and your public card.
    async card() {
      // YOUR CARD: the public face others find you by (your id, and a handle — not unique: people tell you apart by your
      // id), with this node's key so people can start a conversation with you while you are away.
      const card = document.createElement("section");
      card.innerHTML = `<div class="who"></div>
        <form class="card-form"><label>Name <input name="handle" maxlength="40" autocomplete="off"></label> <button class="cw-btn primary">Save</button></form>
        <p class="line said note"></p><p class="note">Your card is public: anyone with your id sees it. Your name is only a name to show; your id is what makes you you.</p>`;
      box.append(card);
      box.append(h("section", {}, h("div", {}, idLine("Your id", s.did))));
      const directory = await ctx.require("directory");
      const cardForm = card.querySelector(".card-form");
      const cardSaid = card.querySelector(".said");
      card.querySelector(".who").after((await ctx.require("person")).standing(s.did)); // (who vouches for them, as others see it)
      const whoNow = () => card.querySelector(".who").replaceChildren(directory.faceEl(s.did, 72), directory.nameEl(s.did, "b"));
      whoNow();
      directory
        .card(s.did)
        .then(c => {
          if (c?.handle) cardForm.elements.handle.value = c.handle;
          cardSaid.textContent = c ? `Published as ${directory.shown(s.did, c.handle)}.` : "Not published yet.";
        })
        .catch(e => (cardSaid.textContent = `Could not read your card: ${ctx.say(e)}`));
      cardForm.onsubmit = async e => {
        e.preventDefault();
        cardSaid.textContent = "Publishing…";
        try {
          const c = await directory.publish({ handle: cardForm.elements.handle.value.trim() || null });
          cardSaid.textContent = `Published as ${directory.shown(s.did, c.handle)}.`;
          whoNow();
        } catch (err) {
          cardSaid.textContent = `Could not publish: ${ctx.say(err)}`;
        }
      };
    },

    async nodes() {
      // YOUR NODES: the account's members — its MLS group's. A node that is lost, stolen or retired is REMOVED: the group
      // moves to a new epoch, and that node reads nothing written from then on.
      const dev = document.createElement("section");
      dev.innerHTML = `<p class="line">Reading your account from the network…</p>
        <p class="note">Remove a node you lost or no longer use: it will not be able to read anything written after.</p>`;
      box.append(dev);
      // A VIEW (`ctx.view`): the account's nodes, drawn again when they change — held while a removal asks for the words.
      const slot = document.createElement("div");
      dev.querySelector(".line").replaceWith(slot);
      let asking = false;
      const nodesView = ctx.view(slot, {
        read: async () => {
          const list = await membership.nodes.strict();
          const names = (await (await ctx.require("edge")).prefs()).get("nodes") ?? {};
          return list === "removed" || list === null ? list : list.map(m => ({ key: m.key, me: !!m.me, index: m.index, name: names[m.key.slice(0, 16)] ?? "" }));
        },
        hold: () => asking,
        empty: () => false,
        draw: list => {
          const box = document.createElement("div");
          const at = Object.assign(document.createElement("p"), { className: "line" });
          box.append(at);
          (() => {
            if (list === "removed") {
              dev.querySelector(".note")?.remove();
              at.replaceWith(Object.assign(document.createElement("p"), { className: "line",
                textContent: "Node removed from account · log out · recovery words to re-add" }));
              return;
            }
            if (list === null) {
              at.replaceWith(Object.assign(document.createElement("p"), { className: "line",
                textContent: "Node not in account group · log out · log in with recovery words" }));
              return;
            }
            const ul = h("div", { className: "cw-rows" });
            for (const m of list) {
              const li = h("div");
              // A node is shown by its key: a name guessed from the browser was wrong (the browser is not the member).
              // (Named by its person, for themselves alone: `edge.prefs` "nodes", by the start of its key.)
              const rename = h("button", { type: "button", className: "cw-btn icon", title: "Name it", ariaLabel: `Name ${m.name || `node ${m.key.slice(0, 8)}`}`, onclick: async () => {
                const name = await theme.ask(rename, { text: "What do you call it? Only you see this.", value: m.name, ok: "Save" });
                if (name === null) return;
                const prefs = await (await ctx.require("edge")).prefs();
                await prefs.set("nodes", { ...prefs.get("nodes"), [m.key.slice(0, 16)]: name.trim().slice(0, 40) || undefined }).then(() => nodesView.refresh(), e => theme.ask(rename, { text: ctx.say(e) }));
              } }, icon("edit"));
              const node = end => theme.row({ pic: icon("nodes"), name: m.name || `Node ${m.key.slice(0, 8)}`, sub: `Key ${m.key.slice(0, 16)}…`, end: [end, rename] });
              if (m.me) li.append(node(h("span", { className: "tag", textContent: "This node" })));
              else {
                const rm = Object.assign(document.createElement("button"), { type: "button", textContent: "Remove", className: "cw-btn danger" });
                // WITH THE WORDS (owner 10-09): removing rotates the account's key, so a removed — or stolen — device
                // is cut off for real, and nothing it holds can put it back.
                rm.onclick = () => {
                  asking = true;
                  rm.hidden = true;
                  const words = Object.assign(document.createElement("textarea"), { rows: 2, placeholder: "Your recovery words", autocomplete: "off", spellcheck: false });
                  const go = Object.assign(document.createElement("button"), { type: "button", textContent: "Remove this device", className: "cw-btn danger" });
                  const back = Object.assign(document.createElement("button"), { type: "button", className: "cw-btn", textContent: "Cancel" });
                  const said = Object.assign(document.createElement("p"), { className: "said", textContent: "Removing a device needs your recovery words. It will be cut off: it reads nothing written after, and can no longer act as you." });
                  const form = h("div", { className: "asking" }, said, words, h("div", {}, go, " ", back));
                  li.append(form);
                  back.onclick = () => (form.remove(), (rm.hidden = false), (asking = false));
                  go.onclick = async () => {
                    const glue = (await ctx.require("node")).glue.CraftworksCore;
                    let entropy = null;
                    try {
                      entropy = glue.entropy_of(words.value);
                    } catch {
                      said.textContent = "Those are not recovery words (12 or 24 words).";
                      return;
                    }
                    const me = await auth.check();
                    if (!(await ctx.optional("account: auth.identity.wordsOpen", auth.identity.wordsOpen(me.didBytes, entropy), () => false))) {
                      entropy.fill(0);
                      said.textContent = "Those are not this account's current recovery words.";
                      return;
                    }
                    go.disabled = back.disabled = true;
                    said.textContent = "Removing…";
                    try {
                      await membership.remove(m.index, entropy);
                      words.value = "";
                    } catch (e) {
                      said.textContent = `Could not remove it: ${ctx.say(e)}`;
                      go.disabled = back.disabled = false;
                      return;
                    } finally {
                      entropy.fill(0);
                    }
                    asking = false;
                    nodesView.refresh();
                  };
                };
                li.append(node(rm));
              }
              ul.append(li);
            }
            at.replaceWith(ul);
          })();
          return box;
        },
      });
    },

    async security() {
      // SECURITY: how the account's keys stand (getting back in — the words, a passphrase — is Recovery).
      const sec = document.createElement("section");
      sec.innerHTML = `<ul class="facts"><li>Reading your account's keys from your node…</li></ul>`;
      box.append(sec);
      // THE FACTS: a VIEW (`ctx.view`) — read, drawn, drawn again when the keys change.
      const factsOf = ({ log, st, escrowed }) => [
          log ? (log.changes ? `You changed your recovery words ${log.changes} time${log.changes === 1 ? "" : "s"}. Only the newest ones open your account.` : "Your recovery words are the ones you registered with.") : "Your key log is not on the network yet.",
          st?.removed ? "This node was removed from your account: it holds no keys for anything written since." :
          st ? `${st.members.length} ${st.members.length === 1 ? "device holds" : "devices hold"} your account's keys.` : "This site does not hold your account's keys.",
          escrowed === null ? null : (escrowed ? "Your recovery words alone open everything on this account, also on a new device." : "Nothing is kept for your recovery words yet."),
        ].filter(Boolean);
      ctx.view(sec.querySelector(".facts"), {
        read: async () => {
          const [log, st, escrowed] = await Promise.all([auth.identity.keyLogInfo(s.didBytes), keys.ready(), keys.escrowed()]);
          return factsOf({ log, st: st ? { removed: !!st.removed, epoch: st.epoch, members: st.members ?? [] } : null, escrowed });
        },
        draw: facts => {
          const frag = document.createElement("div");
          frag.style.display = "contents";
          frag.append(...facts.map(t => h("li", {}, icon("check"), h("span", { textContent: t }))));
          return frag;
        },
      });

    },

    async storage() {
      // STORAGE: each of the account's tables, and how this page read them.
      const { FADES } = await ctx.require("kinds");
      const sto = document.createElement("section");
      sto.innerHTML = `<p>Your data lives on the network. This node puts it back there about once a week while a page is open, and makes missing pieces again. Files are not put back. ${FADES}</p>
        <p class="note">What can be lost, and who can read what: <span class="rely"></span></p>
        <p><button type="button" class="keep-now cw-btn primary" disabled>Keep everything now</button> <span class="note kept-said"></span></p>
        <details><summary>Details, table by table</summary><p class="note">Health: whole (all its pieces are there), degraded (enough to rebuild it) or damaged.</p>
        <div style="overflow-x:auto"><table class="tables"><thead><tr><th>Table</th><th>Rows</th><th>Sealed</th><th>Where</th><th>Kept</th><th>Health</th><th>Address</th></tr></thead>
        <tbody><tr><td colspan="7">Asking your node how each of your tables stands…</td></tr></tbody></table></div><p class="note blocks"></p></details>`;
      sto.querySelector(".rely").replaceWith(theme.relyOn());
      box.append(sto);
      const keep = await ctx.require("keep");
      const ago = at => {
        const m = Math.round((Date.now() - at) / 60000);
        return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
      };
      const health = k => (!k ? "—" : k.error ? `failed: ${k.error}` : !k.groups ? "no tree yet" : `${k.whole}/${k.groups} whole${k.degraded ? `, ${k.degraded} degraded` : ""}${k.damaged ? `, ${k.damaged} DAMAGED` : ""} · ${k.blocks - k.missing}/${k.blocks} blocks${k.room === false ? " · no room for its copy" : /^moves-\d{8}$/.test(k.name) ? " · an activity log, not copied" : ""}`);
      // (One not there, or not answered: no figures of it. "undefined" was written, 12-29.)
      const short = x => (/^[0-9a-f]{40,}$/.test(x) ? `${x.slice(0, 8)}…` : x);
      const row = (t, label) => {
        const tr = document.createElement("tr");
        const where = (t.unopened ? `${t.unopened} feed(s) not readable here — log in with your recovery words; ` : "") + (t.rows === undefined ? "not there, or no answer yet" : t.flushed ? (t.pending ? `tree + ${t.pending} in the tail` : "tree") : `tail (${t.pending} row${t.pending === 1 ? "" : "s"})`);
        const k = last.get(t.name);
        for (const v of [short(label), t.rows === undefined ? "—" : String(t.rows), t.sealed ? (t.writes === "table" ? "table key" : t.writes ?? "yes") : "no key here", where, k ? ago(k.at) : "not yet", health(k)]) tr.append(Object.assign(document.createElement("td"), { textContent: v }));
        // Its network ADDRESS, whole (what another node asks for): selectable, to compare across nodes.
        tr.append(Object.assign(document.createElement("td"), { textContent: t.address ?? "—", style: "font-family:monospace;font-size: var(--cw-text-xs);word-break:break-all;user-select:all" }));
        return tr;
      };
      let last = new Map();
      let all = false; // (once the button opened every table: shown with the rest)
      const draw = () => Promise.all([storage.describe(), keep.status(), storage.describeSpaces({ all })]).then(
        ([list, kept, spaces]) => {
          last = new Map();
          for (const k of kept) if (k.name && (!last.has(k.name) || last.get(k.name).at < k.at)) last.set(k.name, k);
          sto.querySelector("tbody").replaceChildren(
            ...list.map(t => {
              const tr = document.createElement("tr");
              if (t.closed) {
                // Another app's table: not opened from here.
                for (const v of [t.name, "—", "—", "another app's", "—", "—", "—"]) tr.append(Object.assign(document.createElement("td"), { textContent: v }));
                return tr;
              }
              return row(t, t.name);
            }),
            // EACH SPACE's tables this node writes: its CATALOG first (what every other member reads to find the rest).
            ...spaces.flatMap(s => [
              Object.assign(document.createElement("tr"), { innerHTML: `<th colspan="7"></th>` }),
              ...s.tables.filter(t => !t.closed).map(t => row(t, t.catalog ? "catalog" : t.name.replace(/^x[0-9a-f]{12}-/, ""))),
            ].map((tr, i) => (i === 0 && (tr.querySelector("th").textContent = `${s.space.name || s.space.id.slice(0, 8)} (${s.space.kind === "server" ? "a space" : s.space.kind === "direct" ? "a conversation" : "a group"})`), tr))),
          );
          const b = blocks.stats();
          sto.querySelector(".blocks").textContent = `This page read ${b.read} tree block${b.read === 1 ? "" : "s"}; ${b.rebuilt} came from their recovery group first (rebuilt and checked).`;
        },
        e => (sto.querySelector("tbody").textContent = `Could not read: ${ctx.say(e)}`),
      );
      draw();
      // HOW FAR IT IS, or what the last one came to: read again on coming back to this page, and after a reload (`keep.goOn`).
      const button = sto.querySelector(".keep-now"), said = sto.querySelector(".kept-said");
      const n = x => x.toLocaleString("en-US");
      const names = l => [...new Set(l)].map(x => short(x.replace(/^x[0-9a-f]{12}-/, ""))).join(", ");
      // What this device COPIED apart, and what it did not: named, and why.
      const copiesSaid = c => (!c ? " How much of it is copied could not be read." : ` ${n(c.copies)} of ${n(c.of)} pieces copied on this device.${c.room.length ? ` No room for a copy of: ${names(c.room)}.` : ""}${c.not.length ? ` Not copied whole${c.full ? ` (this device's room for copies, ${n(c.known)} pieces for all its accounts, is full)` : " yet"}: ${names(c.not)}.` : ""}${c.pieces?.length ? ` Not copied: ${names(c.pieces)}.` : ""}${c.other ? ` ${n(c.other)} more not copied ${c.other === 1 ? "is" : "are"} of no table as it is now, so of an earlier version.` : ""}${c.other === null ? " Which ones are not copied could not all be read." : ""}`);
      // (`again`: those that failed, once more. To go, not "of": how many are known moves while tables are handed over.)
      const doing = r => {
        const at = r.name && `${names([r.name])}${r.blocks?.of > 32 ? ` (${n(r.blocks.done)} of ${n(r.blocks.of)} pieces)` : ""}`;
        if (r.known !== undefined) return r.name ? `Copying, once more: ${at}…` : `Copying: ${n(r.copies)} pieces copied${r.known > r.copies ? `, ${n(r.known - r.copies)} to go` : ""}…`;
        if (r.of === undefined || (r.again && !r.name)) return "Opening every table…";
        return r.name ? `${r.again ? "Trying again, " : "Keeping "}${n(r.done + 1)} of ${n(r.of)}: ${at}…` : "Copying what was kept: reading which pieces there are…";
      };
      const quiet = r => (s => (s >= 20 ? ` Still working, but nothing new for ${s < 90 ? `${s} s` : `${Math.round(s / 60)} min`}: this node is slow to answer.` : ""))(Math.round((Date.now() - (r.moved ?? Date.now())) / 10000) * 10);
      const sayRun = r => {
        button.disabled = !r.end;
        if (r.end && r.error) said.textContent = `Stopped after ${n(r.done ?? 0)} of ${n(r.of ?? 0)}: ${ctx.say(new Error(r.error))} Press it again to go on.`;
        else if (r.end) said.textContent = `Finished ${ago(r.end)}: ${n(r.of - r.bad.length - (r.locked?.length ?? 0))} of ${n(r.of)} kept${r.bad.length ? `; not kept: ${names(r.bad)}` : ""}.${r.locked?.length ? ` Can't be opened on this device, as their key is missing: ${names(r.locked)}.` : ""}${copiesSaid(r.result)}`;
        else said.textContent = `${r.from ? "It stopped when the page was closed; going on. " : ""}${doing(r)} You can go to other pages; keep Craftworks open.${quiet(r)}`;
      };
      let ended = null;
      let shown = false;
      let now = null; // (said again every 10 s while it runs: how long nothing moved)
      ctx.every(said, 10000, () => now && !now.end && sayRun(now));
      const stop = keep.onRun(r => {
        now = r;
        if (!(shown ||= said.isConnected)) return;
        if (!said.isConnected) return stop();
        sayRun(r);
        if (r.end && ended !== r.end) (ended = r.end), (all = true), draw();
      });
      button.onclick = () => ctx.background("account: keep everything", keep.now());
      button.disabled = !!now && !now.end; // (Not before: pressed as the page came up, it did nothing and said nothing.)
      ctx.background("account: how far keeping is", keep.goOn().then(r => r && sayRun((now ??= r))));
    },

    async apps() {
      // APPS WITH ACCESS: the sites this account allowed to write its tables (the home app's own need no prompt).
      const access = document.createElement("section");
      access.innerHTML = `<p>Your data belongs to your account. These sites may change it. Take a site's access away and it asks again next time.</p><ul class="grants"><li>Reading which sites you let in…</li></ul>`;
      box.append(access);
      // A VIEW (`ctx.view`): the grants read, drawn, drawn again when they change (here or on another device).
      const grantsView = ctx.view(access.querySelector(".grants"), {
        read: async () => (await grantsOf.grants()).map(g => [g.app, g.table]),
        draw: list => {
          const frag = document.createElement("div");
          frag.style.display = "contents";
          const here = location.pathname.split("/")[4];
          // One line per SITE, with the kinds of data it may change; each can be removed on its own.
          const bySite = new Map();
          for (const [app, table] of list) bySite.set(app, [...(bySite.get(app) ?? []), table]);
          for (const [app, tables] of bySite) {
            const chips = tables.map(table =>
              h("button", { type: "button", className: "cw-btn chip", title: `Remove its access to your ${table}`, onclick: async () => (await grantsOf.revoke(app, table), grantsView.refresh()) }, table, icon("close")),
            );
            const li = h("li", {}, theme.row({ pic: icon("apps"), name: app === here ? "This app" : `Site ${app.slice(0, 10)}…`, sub: `${tables.length} kind${tables.length === 1 ? "" : "s"} of data${app === here ? ` · ${app.slice(0, 10)}…` : ""}` }), h("details", {}, h("summary", { textContent: "What it may change" }), h("div", { className: "chips" }, ...chips)));
            frag.append(li);
          }
          return frag;
        },
        looks: { empty: () => Object.assign(document.createElement("li"), { textContent: "None yet." }) },
      });

    },

    async recovery() {
      // RECOVERY WORDS: shown once, at registration; no node keeps them. They can be CHANGED: the account (its DID, its
      // data) stays; the old words stop opening it.
      const rec = document.createElement("section");
      rec.innerHTML = `<h3>Recovery words</h3>
        <p>Your account's master key: twelve words, shown once when you registered. With them you log in on any node and
        get your account back. No node keeps them, so a lost or stolen node cannot give your account away.</p>
        <p>You can change them: your account and its data stay the same, and the old words stop working.</p>
        <button type="button" class="change cw-btn" style="justify-self:start">Change recovery words</button>
        <form class="old" hidden>
          <label>Your current recovery words<textarea name="words" rows="3" autocomplete="off" spellcheck="false"></textarea></label>
          <div><button class="cw-btn primary">Next</button> <button type="button" class="cancel cw-btn">Cancel</button></div>
        </form>
        <form class="new" hidden>
          <p><strong>Your new recovery words.</strong> Write them down and keep them offline. They are shown only now.</p>
          <ol class="shown words"></ol>
          <p><button type="button" class="own cw-btn">Use my own words instead</button></p>
          <label class="ownwords" hidden>Your own 12 or 24 words (a valid word list: its last word is a checksum)
            <textarea name="own" rows="2" autocomplete="off" spellcheck="false"></textarea></label>
          <label><input type="checkbox" name="kept" required> I have written them down</label>
          <div><button class="cw-btn primary">Change to these words</button> <button type="button" class="cancel cw-btn">Cancel</button></div>
        </form>
        <p class="said"></p>`;
      box.append(rec);
      {
        const [change, oldF, newF, said] = [".change", "form.old", "form.new", ".said"].map(q => rec.querySelector(q));
        const glue = (await ctx.require("node")).glue.CraftworksCore;
        let old = null;
        let fresh = null;
        const reset = () => {
          old?.fill(0);
          fresh?.fill(0);
          old = fresh = null;
          oldF.reset();
          newF.reset();
          oldF.hidden = newF.hidden = true;
          change.hidden = false;
          newF.querySelector(".shown").replaceChildren();
          newF.querySelector(".ownwords").hidden = true;
          newF.querySelector(".own").hidden = false;
          newF.own.required = false;
        };
        for (const c of rec.querySelectorAll(".cancel")) c.onclick = reset;
        change.onclick = () => {
          change.hidden = true;
          oldF.hidden = false;
          said.textContent = "";
        };
        // THE CURRENT WORDS CHECKED before anything goes on: words that do not open this account stop here.
        oldF.onsubmit = async e => {
          e.preventDefault();
          try {
            old = glue.entropy_of(oldF.words.value);
          } catch (err) {
            said.textContent = String(err);
            return;
          }
          said.textContent = "Asking the network whether these words open your account…";
          const ok = await ctx.optional("account: auth.identity.wordsOpen", auth.identity.wordsOpen(s.didBytes, old), () => false);
          if (!ok) {
            old.fill(0);
            old = null;
            said.textContent = "These are not this account's current recovery words.";
            return;
          }
          said.textContent = "";
          fresh = crypto.getRandomValues(new Uint8Array(16));
          newF.querySelector(".shown").replaceChildren(
            ...glue.words_of(fresh).split(" ").map(w => Object.assign(document.createElement("li"), { textContent: w })),
          );
          oldF.hidden = true;
          newF.hidden = false;
        };
        // YOUR OWN new words instead of the ones made here: any valid word list (checked), not the current words, and
        // not another account's.
        newF.querySelector(".own").onclick = () => {
          newF.querySelector(".ownwords").hidden = false;
          newF.querySelector(".shown").replaceChildren();
          newF.querySelector(".own").hidden = true;
          newF.own.required = true;
        };
        newF.onsubmit = async e => {
          e.preventDefault();
          if (!newF.querySelector(".ownwords").hidden) {
            let mine;
            try {
              mine = glue.entropy_of(newF.own.value);
            } catch (err) {
              said.textContent = String(err);
              return;
            }
            if (mine.every((b, i) => b === old[i]) && mine.length === old.length) {
              said.textContent = "Those are your current words: choose others.";
              return;
            }
            said.textContent = "Asking the network whether these words open another account already…";
            if (await auth.identity.wordsTaken(mine)) {
              said.textContent = "Those words already open an account: choose others.";
              return;
            }
            fresh?.fill(0);
            fresh = mine;
          }
          said.textContent = "Signing the change with your words, and sending it to the network…";
          try {
            const directory = await ctx.require("directory");
            await auth.identity.changeWords(s.didBytes, old, fresh, await membership.credentials(), p => directory.devicesPut(s.didBytes, p));
            said.textContent = "Sent. Checking on the network that the new words open your account and the old ones do not…";
            // DONE only when the network's key log says so: the new words open the account, the old ones do not.
            const [now, before] = [await auth.identity.wordsOpen(s.didBytes, fresh), await auth.identity.wordsOpen(s.didBytes, old)];
            if (!now || before) throw new Error("the account's key log did not take the change: try again");
            said.textContent = "Done. Your new words open your account; the old ones no longer do.";
          } catch (err) {
            said.textContent = `Could not change them: ${ctx.say(err)}`;
          }
          reset();
        };
      }
      // RECOVERY PASSPHRASE: a new device opens the account with it (and the account's id) instead of the words.
      const pass = document.createElement("section");
      pass.innerHTML = `<h3>Recovery passphrase (optional)</h3>
        <p>A shortcut for your words: they are sealed with a passphrase you choose, and the sealed copy is kept on your
        card. On a new device you then log in with your account's id and this passphrase (Log in → Log in to another
        account) — no words to type. It does not replace the words; changing the words removes it (set it again).</p>
        <p class="note">Anyone can fetch the sealed copy and try guesses, so make it long: a sentence of 4 or more words.</p>
        <p class="line state">Looking on your card whether you set one…</p>
        <form class="rec-form"><label>Your recovery words (once, to seal them) <textarea name="words" rows="2" autocomplete="off" spellcheck="false" required></textarea></label>
          <label>Passphrase (12 or more) <input name="passphrase" type="password" minlength="12" autocomplete="off" required></label>
          <label>Confirm it <input name="again" type="password" minlength="12" autocomplete="off" required></label>
          <div><button class="cw-btn primary">Set the passphrase</button> <button type="button" class="clear cw-btn">Remove it</button></div></form>
        <p class="line said"></p>`;
      box.append(pass);
      const recovery = await ctx.require("recovery");
      const recSaid = pass.querySelector(".said");
      const recState = async () => {
        const on = await recovery.has();
        pass.querySelector(".state").textContent = on ? "A recovery passphrase is set." : "No recovery passphrase yet.";
        pass.querySelector(".clear").hidden = !on;
      };
      recState();
      const recForm = pass.querySelector(".rec-form");
      recForm.onsubmit = async e => {
        e.preventDefault();
        if (recForm.passphrase.value !== recForm.again.value) return (recSaid.textContent = "The two passphrases differ.");
        recSaid.textContent = "Locking your words with the passphrase, which takes a few seconds on purpose, and saving the sealed copy on your card…";
        try {
          await recovery.set(recForm.words.value, recForm.passphrase.value);
          recForm.reset();
          recSaid.textContent = "Set. On a new device: Log in → Log in to another account, with your account's id.";
          recState();
        } catch (err) {
          recSaid.textContent = `Not set: ${ctx.say(err)}`;
        }
      };
      pass.querySelector(".clear").onclick = async () => {
        await recovery.clear().catch(err => (recSaid.textContent = ctx.say(err)));
        recSaid.textContent = "Removed.";
        recState();
      };
    },
  };
  // REPUTATION (docs/REPUTATION.md §8): who vouches for this person, whom they vouch for (taken back here), and how it grows.
  sections.reputation = async () => {
    const [vouch, person, directory] = await Promise.all(["vouch", "person", "directory"].map(n => ctx.require(n)));
    const slot = h("div");
    const said = h("p", { className: "line", role: "status" });
    box.append(
      h("section", {}, h("h3", { textContent: "Who vouches for you" }), person.standing(s.did)),
      h("section", {}, h("h3", { textContent: "Whom you vouch for" }), slot, said),
      h("section", {}, h("h3", { textContent: "How it grows" }),
        h("p", { textContent: "Ask people who know you to press your name and choose Vouch. You are connected once someone who is connected already vouches for you, and more so when the people come from separate groups. Many vouches from one group count as one group." }),
        h("p", { textContent: `Vouch only for people you know: you can vouch for ${vouch.BUDGET} at a time, and take one back whenever you like.` }),
        h("p", { className: "note", textContent: "Vouches are public: anyone can see who vouches for whom, since when, and that one was taken back. For now this is only shown. It opens or closes nothing." })),
    );
    ctx.view(slot, {
      read: () => vouch.mine(),
      empty: () => false,
      draw: dids =>
        dids.length
          ? h("div", { className: "cw-rows" }, ...dids.map(d => theme.row({
              pic: directory.faceEl(d, 32),
              name: directory.nameEl(d, "span", { onclick: e => person.open(e.currentTarget, d) }),
              end: [h("button", { type: "button", className: "cw-btn", textContent: "Take back", onclick: async e => {
                e.currentTarget.disabled = true;
                said.textContent = "";
                await vouch.set(d, false).catch(err => (said.textContent = `Not taken back: ${ctx.say(err)}`));
              } })],
            })))
          : h("p", { className: "note", textContent: `Nobody yet. You can vouch for ${vouch.BUDGET} people.` }),
    });
  };
  // MODERATION: what this person sees in Discover — their own list (what they flagged) and the lists they apply.
  sections.moderation = async () => {
    const [moderation, directory] = await Promise.all(["moderation", "directory"].map(n => ctx.require(n)));
    const lists = await moderation.lists();
    // (What people reported, for who decides it for everyone: a page of its own.)
    if (await (await ctx.require("moderators")).am()) box.append(h("section", {}, h("p", { className: "note", textContent: "This page is for what you hide and flag yourself. What people reported is decided in Moderation." }), h("a", { className: "cw-btn", href: "#/moderation", textContent: "Open Moderation" })));
    const sec = document.createElement("section");
    const el = (tag, props = {}, ...kids) => {
      const e = Object.assign(document.createElement(tag), props);
      e.append(...kids.filter(Boolean));
      return e;
    };
    const draw = () => {
      const who = lists.followed();
      const entries = lists.entries();
      sec.replaceChildren(
        el("p", { textContent: "Hiding something is private: only you stop seeing it. Flagging puts it on your public list, which others may apply." }),
        el("h3", { textContent: `Flagged by you, your public list (${entries.length})` }),
        entries.length
          ? el("ul", {}, ...entries.map(x => el("li", { className: "id" }, `${x.kind}: ${x.ref.slice(0, 48)}${x.ref.length > 48 ? "…" : ""} `, el("button", { type: "button", className: "cw-btn", textContent: "Remove", onclick: () => lists.unflag(x.kind, x.ref).then(draw) }))))
          : el("p", { className: "note", textContent: "None. Flag something from its ⋯ menu." }),
        // HIDDEN BY YOU (private): each post, person or space hidden, shown again from here.
        el("h3", { textContent: `Hidden by you (${lists.hiddenList().length})` }),
        lists.hiddenList().length
          ? el("ul", {}, ...lists.hiddenList().map(x => el("li", { className: "id" }, `${x.kind}: `, x.kind === "person" ? directory.nameEl(x.ref) : `${x.ref.slice(0, 48)}${x.ref.length > 48 ? "…" : ""}`, " ", el("button", { type: "button", className: "cw-btn", textContent: "Show again", onclick: () => lists.setHidden(x.kind === "person" ? { person: x.ref } : x.kind === "space" ? { space: x.ref } : { by: x.ref.slice(0, x.ref.lastIndexOf("/")), id: x.ref.slice(x.ref.lastIndexOf("/") + 1) }, false).then(draw) }))))
          : el("p", { className: "note", textContent: "None. Hide something from its ⋯ menu." }),
        el("h3", { textContent: "Lists you apply" }),
        who.length
          ? el("ul", {}, ...who.map(did => {
              const n = directory.nameEl(did);
              return el("li", { className: "id" }, n, " ", el("button", { type: "button", className: "cw-btn", textContent: "Stop applying", onclick: async () => ((await (await (await ctx.require("edge")).people()).set("modlist", did, false)), draw()) }));
            }))
          : el("p", { className: "note", textContent: "None. Press a person's name to apply their list." }),
      );
    };
    draw();
    lists.onChange(draw);
    box.append(sec);
  };
  // CONTENT: what this person chooses to see of each content rating (`kinds.RATINGS`; the rule: `items.rule`); kept with
  // the account (`edge.prefs`: every device).
  sections.content = async () => {
    const [prefs, rating] = await Promise.all([ctx.require("edge").then(e => e.prefs()), ctx.require("rating")]);
    box.append(h("section", {},
      h("p", { className: "note", textContent: "What you see in lists, search and players, on all your devices. Your own uploads are always shown." }),
      h("div", {},
        rating.choice("mature", prefs.get("mature") !== "hide", on => prefs.set("mature", on ? "show" : "hide")),
        rating.choice("adult", !!prefs.get("nsfw"), on => prefs.set("nsfw", on)))));
  };
  // FOR DEVELOPERS: what helps to find a fault, out of everyone's way: the trace, the diagnostics, this node's key.
  sections.developers = async () => {
    const prefs = await (await ctx.require("edge")).prefs();
    const turn = (name, note, on, set) => {
      const b = h("input", { type: "checkbox", className: "cw-switch", checked: on });
      const said = h("span", { className: "note", role: "status" });
      b.onchange = async () => {
        b.disabled = true;
        await set(b.checked).then(() => (said.textContent = b.checked ? " · on" : " · off"), e => ((b.checked = !b.checked), (said.textContent = ` Not saved: ${ctx.say(e)}`)));
        b.disabled = false;
      };
      return theme.setting(h("span", {}, name, said), note, b);
    };
    const open = h("button", { type: "button", className: "cw-btn", textContent: "Open the trace", onclick: () => document.getElementById("cw-trace")?.click() });
    box.append(h("section", {}, h("div", {},
      theme.setting("The trace", "What this page did and what went wrong, to send with a report.", open),
      turn("Trace button in the top bar", "Keep it one press away.", prefs.get("trace") !== "off", on => prefs.set("trace", on ? undefined : "off")),
      // (Each space's members' keys and what their pages cannot read, on Members & roles.)
      turn("Show diagnostics", "Who holds which keys, on a space's Members page.", !!prefs.get("diagnostics"), on => prefs.set("diagnostics", on)),
      idLine("This node's key", s.member),
      h("p", { className: "note" }, "Every table your account keeps, and its health: ", h("a", { href: "#/settings/storage", textContent: "Storage" })),
    )));
  };
  // APPEARANCE: light or dark, or as the device is set — the account's, on every device (`activity` puts it on the page, `theme` draws by it).
  sections.look = async () => {
    const prefs = await (await ctx.require("edge")).prefs();
    const said = h("span", { className: "note", role: "status" });
    const pick = h("select", { ariaLabel: "Colours" }, ...[["", "Like this device"], ["light", "Light"], ["dark", "Dark"]].map(([value, textContent]) => h("option", { value, textContent, selected: value === (prefs.get("look") ?? "") })));
    pick.onchange = async () => {
      pick.disabled = true;
      await prefs.set("look", pick.value || undefined).then(() => (said.textContent = " · saved"), e => (said.textContent = ` Not saved: ${ctx.say(e)}`));
      pick.disabled = false;
    };
    box.append(h("section", {}, theme.setting(h("span", {}, "Light or dark", said), "Goes with your account, on every device you log in on.", pick)));
  };
  // NOTIFICATIONS: which of them the browser shows (`edge.prefs` "quiet": the kinds turned off; `activity` asks it).
  sections.notifications = async () => {
    const prefs = await (await ctx.require("edge")).prefs();
    const KINDS = [["messages", "Messages", "In your conversations, your spaces' channels and River rooms. A River room starts with mentions and answers to you only: its bell button changes that."], ["mentions", "Mentions", "When someone writes your name, or answers you in a River room."], ["posts", "Posts and comments", "On the boards of spaces you are in."]];
    box.append(h("section", {},
      h("p", { className: "note", textContent: "What your browser shows while Craftworks is open. The bell at the top lists everything, except from places you muted." }),
      ...KINDS.map(([k, name, note]) => {
        const on = h("input", { type: "checkbox", className: "cw-switch", checked: !prefs.get("quiet")?.[k] });
        const said = h("span", { className: "note", role: "status" });
        on.onchange = async () => {
          on.disabled = true;
          const quiet = { ...prefs.get("quiet"), [k]: !on.checked };
          await prefs.set("quiet", quiet).then(() => (said.textContent = on.checked ? " · on" : " · off"), e => ((on.checked = !on.checked), (said.textContent = ` Not saved: ${ctx.say(e)}`)));
          on.disabled = false;
        };
        return theme.setting(h("span", {}, name, said), note, on);
      })));
    box.append(await mutedPlaces(ctx, theme));
  };
  const titles = { card: "Your card", look: "Appearance", notifications: "Notifications", reputation: "Reputation", permissions: "Permissions", nodes: "Nodes", security: "Security", storage: "Storage", apps: "Apps", content: "Content", recovery: "Recovery", moderation: "Moderation", developers: "For developers" };
  const ICON = { card: "person", look: "palette", notifications: "bell", reputation: "vouched", permissions: "lock", nodes: "nodes", security: "shield", storage: "drive", apps: "apps", content: "hide", recovery: "key", moderation: "flag", developers: "code" };
  const [subName, focus] = String(ctx.sub ?? "").split("/");
  const sub = sections[subName] ? subName : "card";
  // The side panel: its parts, and Log out.
  (await ctx.require("where")).menu([
    ...Object.entries(titles).map(([k, label]) => ({ label, icon: ICON[k], href: k === "card" ? "#/settings" : `#/settings/${k}`, on: k === sub })),
    { label: "About Craftworks", icon: "info", href: "#/about", role: "foot" },
    { label: "Log out", icon: "out", run: () => auth.logout(), role: "foot" },
  ]);
  dispatchEvent(new CustomEvent("craftworks:actions"));
  box.replaceChildren(theme.head(titles[sub]));
  el.append(style, box);
  await sections[sub]();
  const at = focus && box.querySelector(`#settings-${focus}`);
  if (at?.matches("details")) at.open = true;
  if (at) at.scrollIntoView({ block: "start" });
}
// EACH PLACE with a choice of its own (`mute`) (but of a space left), changed here too.
async function mutedPlaces(ctx, theme) {
  const { h } = theme;
  const [mute, space, directory] = await Promise.all(["mute", "space", "directory"].map(n => ctx.require(n)));
  await mute.ready();
  const places = h("section");
  const draw = async () => {
    const mine = new Map((await space.mine()).map(s => [s.id, s]));
    const nameOf = p => {
      const s = mine.get(p.scope);
      if (p.channel) return `${p.name} · ${s ? space.shown(s) : "a space"}`;
      return s?.with && s.kind === "direct" ? directory.nameEl(s.with) : s ? (s.kind === "server" ? space.shown(s) : s.name) : p.name;
    };
    const rows = mute.list().filter(p => mine.has(p.scope)).map(p => theme.setting(h("span", {}, nameOf(p)), p.channel ? "A channel" : mine.get(p.scope).kind === "server" ? "A space: its channels and its board" : "A conversation", mute.select({ key: p.key, name: p.name, label: `Notifications from ${p.name}` })));
    places.replaceChildren(h("h3", { textContent: "Muted, or changed" }), ...(rows.length ? rows : [h("p", { className: "note", textContent: "Nothing yet. To mute a channel or a conversation, press the bell button at its top. To mute a whole space, open its settings." })]));
  };
  let was = false; // (on the page already)
  const stop = mute.onChange(() => ((was ||= places.isConnected), !was || places.isConnected ? ctx.background("settings: muted places", draw()) : stop()));
  await draw();
  return places;
}
