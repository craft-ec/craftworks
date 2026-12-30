// MAIL, a page: mail to anyone by their id — the Inbox (what others sent: opened from their own tails, kept here), Sent,
// and Compose; a mail open beside the list, with Reply. UI only: a mail is `conversation.mail`'s, names `directory`'s,
// people typed as `name#abc123` or their id resolved by `conversation.person` (a space: `space:<id>`). The top bar:
// Inbox · Sent · Compose. IN A SPACE: the space's own mail (`conversation.mail.of`) — its address `space:<id>`, its
// owner and admins writing and reading as the space; its owner turns it on.
export async function mount(ctx, el) {
  const [conversation, directory, theme, person, attachments, markdown, mdEditor] = await Promise.all(["conversation", "directory", "theme", "person", "attachments", "markdown", "md-editor"].map(n => ctx.require(n)));
  const box = ctx.sub === "sent" ? "sent" : "in";
  // WHOSE MAIL: this person's, or (in a space) the space's.
  const sp = ctx.space ? ((await (await ctx.require("space")).mine()).find(s => s.id === ctx.space) ?? null) : null;
  const src = sp ? await conversation.mail.of(sp) : conversation.mail;
  const base = sp ? `#/s/${sp.id}/mail` : "#/mail";
  if (sp) {
    const say = t => (el.replaceChildren(theme.state(t)), el.firstChild);
    if (!src.may()) return void say(`${sp.name}'s mail is its owner's and admins' to use.`);
    if (!(await src.enabled())) {
      const p = say(`${sp.name} has no mail address yet.`);
      if ((await (await ctx.require("roles")).of(sp)).role((await (await ctx.require("space")).account()).id) === "owner")
        p.append(" ", Object.assign(document.createElement("button"), { type: "button", textContent: "Turn on its mail", onclick: async e => ((e.target.disabled = true), await src.enable().then(() => mount(ctx, (el.replaceChildren(), el)), err => ((e.target.disabled = false), p.append(` ${ctx.say(err)}`)))) }));
      return;
    }
  }
  (await ctx.require("where")).menu([
    { label: "Inbox", href: base, on: box === "in" },
    { label: "Sent", href: `${base}/sent`, on: box === "sent" },
      ], "/mail");
  // WHO a mail is from or to: a person (their name, their menu), or a space (its name).
  const spaceName = (m, ref) => (m.space?.id && ref === `space:${m.space.id}` ? m.space.name : sp && ref === `space:${sp.id}` ? sp.name : "a space");
  const nameOf = (m, ref, props) => (String(ref).startsWith("space:") ? Object.assign(document.createElement("span"), { textContent: spaceName(m, ref) }) : directory.nameEl(ref, ...(props ? ["a", props(ref)] : [])));
  el.classList.add("cw-fill");
  el.innerHTML = `
    <style>@layer apps {
.ml { display: grid; grid-template-columns: 380px 1fr; min-height: 420px; overflow: hidden; }
      .ml button { font: inherit; cursor: pointer; }
      .ml .side { display: grid; grid-template-rows: auto minmax(0, 1fr); min-width: 0; min-height: 0; border-right: 1px solid var(--cw-line); }
      .ml .side .top { padding: var(--cw-space-3) var(--cw-gutter); }
      .ml .list { overflow-y: auto; min-width: 0; padding: 0 var(--cw-space-2) var(--cw-space-2); }
      .ml .list button { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; column-gap: var(--cw-space-3); align-items: baseline; width: 100%; text-align: left; border: 0;
        background: none; color: var(--cw-fg); padding: 10px var(--cw-space-2); border-radius: var(--cw-radius-sm); }
      .ml .list button:hover { background: var(--cw-hover); }
      .ml .list button[aria-current="true"] { background: var(--cw-accent-soft); }
      .ml .list .cw-face { grid-row: 1 / 4; align-self: start; margin-top: 2px; }
      .ml .list :is(.who, .sub, .bit) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
      .ml .list .who { font-weight: 600; }
      .ml .list :is(.sub, .bit) { grid-column: 2 / -1; font-size: var(--cw-text-sm); }
      .ml .list .bit { color: var(--cw-muted); }
      .ml .list .when { color: var(--cw-muted); font-size: var(--cw-text-xs); white-space: nowrap; }
      .ml .read { overflow-y: auto; padding: var(--cw-space-4) var(--cw-space-6, 32px); min-width: 0; }
      .ml .read > .mail { max-width: 720px; display: grid; gap: var(--cw-space-4); }
      .ml .read h1 { margin: 0; overflow-wrap: anywhere; }
      .ml .read .meta { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; column-gap: var(--cw-space-3); align-items: center; padding-bottom: var(--cw-space-4); border-bottom: 1px solid var(--cw-line); }
      .ml .read .meta b { font-weight: 600; }
      .ml .read .meta .s { color: var(--cw-muted); font-size: var(--cw-text-sm); overflow-wrap: anywhere; }
      .ml .read .meta a { color: inherit; text-decoration: none; }
      .ml .read .meta a:hover { text-decoration: underline; }
      .ml .read .body { overflow-wrap: anywhere; line-height: 1.6; }
      .ml .read .cw-back { display: none; }
      .ml .said { color: var(--cw-danger); font-size: var(--cw-text-sm); padding: var(--cw-space-2) var(--cw-space-3); margin: 0; }
.ml dialog { border: 0; border-radius: var(--cw-radius); padding: var(--cw-space-5); width: min(680px, calc(100vw - 24px)); box-sizing: border-box;
        box-shadow: var(--cw-shadow-lg); background: var(--cw-bg); color: var(--cw-fg); }
      .ml dialog h2 { margin: 0; }
      .ml dialog label > input { width: 100%; box-sizing: border-box; }
      .ml dialog form { display: grid; gap: var(--cw-space-3); }
      .ml dialog label { display: grid; gap: var(--cw-space-1); font-size: var(--cw-text-sm); color: var(--cw-muted); }
      .ml dialog textarea { min-height: 12em; resize: vertical; font: inherit; }
      .ml dialog .row { display: flex; gap: var(--cw-space-2); justify-content: flex-end; align-items: center; }
      .ml dialog .row .said { flex: 1; padding: 0; }
      .ml dialog .to { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); padding: 3px; }
      .ml dialog .to input { flex: 1; min-width: 10em; border: 0; outline: none; }
      .ml dialog .chips { display: contents; }
      .ml dialog .chip { display: inline-flex; gap: 4px; align-items: center; background: var(--cw-hover); color: var(--cw-fg); border-radius: var(--cw-radius-pill); padding: 2px 4px 2px 10px; font-size: var(--cw-text-sm); }
      .ml dialog .chip button { font: inherit; border: 0; background: none; color: var(--cw-muted); cursor: pointer; padding: 0 4px; }
      @media (max-width: 760px) { .ml { grid-template-columns: minmax(0, 1fr); } .ml .side { border: 0; } .ml.reading .side { display: none; } .ml:not(.reading) .read { display: none; } .ml .read { padding: var(--cw-space-2) var(--cw-gutter) var(--cw-space-5); } .ml .read .cw-back { display: inline-flex; } }
    }</style>
    <div class="ml">
      <div class="side"><nav class="list" aria-label="${box === "sent" ? "Sent" : "Inbox"}"></nav></div>
      <article class="read"></article>
      <dialog class="compose"><form method="dialog">
        <h2>New mail</h2>
        <label>To <span class="to"><span class="chips"></span><input name="to" autocomplete="off" list="ml-to" placeholder="A person or a space: name, name#abc123 or id"></span><datalist id="ml-to"></datalist></label>
        <label>Subject <input name="subject" autocomplete="off"></label>
        <div class="message"></div>
        <div class="row"><p class="said" hidden></p><button class="cw-btn" value="cancel" formnovalidate>Cancel</button><button class="cw-btn primary" value="ok">Send</button></div>
      </form></dialog>
    </div>`;
  const $ = s => el.querySelector(s);
  const root = $(".ml"), list = $(".list"), read = $(".read"), dlg = $(".compose");
  const node = (tag, props) => Object.assign(document.createElement(tag), props);
  let open = null;
  // ITS HEAD, over the list: which box, and Compose.
  el.querySelector(".side").prepend(
    theme.h("div", { className: "top" }, theme.head(box === "sent" ? "Sent" : "Inbox", { sub: sp ? sp.name : null, acts: [theme.h("button", { type: "button", className: "cw-btn primary", onclick: () => compose() }, theme.icon("edit"), " Compose")] })),
  );
  const noneOpen = () => read.replaceChildren(theme.state("Choose a mail to read it here."));
  noneOpen();
  // A face: a person's, or a space's initials.
  const faceOf = (m, ref, size) => (String(ref).startsWith("space:") ? theme.face(spaceName(m, ref), ref, { size, square: true }) : directory.faceEl(ref, size));

  // THE LIST: a VIEW (`ctx.view` — loading, empty, redrawn when mail arrives or is sent); the one open marked.
  let listView = null;
  const draw = () => listView?.refresh();
  const drawList = ({ mails }) => {
    const toNames = m => m.to.flatMap((d, i) => [...(i ? [", "] : []), nameOf(m, d)]);
    const ul = document.createElement("div");
    ul.style.display = "contents";
    ul.append(
      ...mails.map((m, i) => {
        const b = node("button", { type: "button" });
        b.setAttribute("aria-current", String(open?.id === m.id));
        const who = node("span", { className: "who" });
        who.append(...(box === "sent" ? ["To ", ...toNames(m)] : [nameOf(m, m.from)]));
        b.append(faceOf(m, box === "sent" ? m.to[0] : m.from, 38), who, Object.assign(theme.time(m.at), { className: "when" }), node("span", { className: "sub", textContent: m.subject || "(no subject)" }), node("span", { className: "bit", textContent: answerTo(m) ? "Answered your form" : markdown.plain(String(m.body ?? "").slice(0, 300)).slice(0, 120) }));
        b.onclick = () => show(m);
        return b;
      }),
    );
    return ul;
  };

  // A FORM's ANSWER is a mail too (`form-fields`): said, with its form — never its data as text.
  const answerTo = m => {
    if (!/^\{"kind":"form-response"/.test(m.body ?? "")) return null;
    try {
      return JSON.parse(m.body).form ?? null;
    } catch {
      return null;
    }
  };
  async function show(m) {
    open = m;
    root.classList.add("reading");
    draw();
    // Each name: what can be done with that person.
    const who = ref => nameOf(m, ref, did => ({ href: "#", onclick: e => (e.preventDefault(), person.open(e.currentTarget, did)) }));
    const { h } = theme;
    const files = attachments.show((m.files ?? []).filter(f => !markdown.inlined(m.body).has(markdown.keyOf(f))));
    read.replaceChildren(
      h("div", { className: "mail" },
        h("a", { className: "cw-back", href: base, onclick: e => (e.preventDefault(), (open = null), root.classList.remove("reading"), noneOpen(), draw()) }, theme.icon("back"), box === "sent" ? "Sent" : "Inbox"),
        h("h1", { textContent: m.subject || "(no subject)" }),
        h("div", { className: "meta" },
          faceOf(m, m.from, 42),
          h("div", {}, h("b", {}, who(m.from)), h("div", { className: "s" }, "to ", ...m.to.flatMap((d, i) => [...(i ? [", "] : []), who(d)]))),
          h("span", { className: "s" }, theme.time(m.at, theme.at))),
        // WHAT WAS WRITTEN, as every item's text reads (`markdown`): its media and embedded items where they were written,
        // its other files below.
        h("div", { className: "body" }, answerTo(m) ? h("p", {}, box === "in" ? "An answer to a form. " : "Your answer to a form. ", h("a", { href: `#/form/p/${encodeURIComponent(answerTo(m))}`, textContent: "Open the form" })) : markdown.render(m.body ?? "", m.files ?? [])),
        files,
        box === "in" ? h("div", {}, h("button", { type: "button", className: "cw-btn primary reply", onclick: () => compose(m) }, theme.icon("reply"), " Reply")) : null,
      ),
    );
    read.scrollTop = 0;
  }

  // THE RECIPIENTS: chips — picked by name from whom mail can go to (`conversation.mail.addresses`: people known,
  // spaces whose mail is on), or typed (name#abc123, an id: resolved on sending). Enter, a comma or a pick adds one.
  let addresses = [];
  const toChips = [];
  const drawChips = () =>
    dlg.querySelector(".chips").replaceChildren(
      ...toChips.map((c, i) => {
        const chip = node("span", { className: "chip", textContent: c.label });
        chip.append(node("button", { type: "button", textContent: "×", ariaLabel: `Remove ${c.label}`, onclick: () => (toChips.splice(i, 1), drawChips()) }));
        return chip;
      }),
    );
  const addTo = text => {
    const t = String(text ?? "").trim().replace(/,$/, "").trim();
    if (!t) return;
    const known = addresses.find(a => a.label === t || a.ref === t);
    // Not a suggestion: as typed — an id shown by its name (a person's), named once the suggestions are read (a space's).
    const c = known ?? { ref: t, label: t.startsWith("did:") ? directory.shown(t) : t, typed: true };
    if (!toChips.some(x => x.ref === c.ref)) toChips.push(c);
    drawChips();
  };
  const toInput = dlg.querySelector("input[name=to]");
  toInput.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === ",") (e.preventDefault(), addTo(toInput.value), (toInput.value = ""));
    else if (e.key === "Backspace" && !toInput.value && toChips.length) (toChips.pop(), drawChips());
  });
  // A suggestion picked (its whole label now in the box): added at once.
  toInput.addEventListener("input", () => addresses.some(a => a.label === toInput.value) && (addTo(toInput.value), (toInput.value = "")));
  conversation.mail
    .addresses()
    .then(list => {
      addresses = list;
      dlg.querySelector("#ml-to").replaceChildren(...list.map(a => node("option", { value: a.label })));
      // Chips added before the list was read (a card's ✉ Mail, a reply): their names now.
      for (const c of toChips) c.label = list.find(a => a.ref === c.ref)?.label ?? c.label;
      drawChips();
    })
    .catch(e => ctx.failed("mail", e, `addresses: ${e.message}`));

  // COMPOSE (or reply to `re`; or to `to`, an address): the recipients resolved one by one, then one mail to them all.
  function compose(re = null, to = null) {
    const f = dlg.querySelector("form");
    const said = dlg.querySelector(".said");
    f.reset();
    said.hidden = true;
    toChips.length = 0;
    if (re) {
      addTo(re.from);
      f.elements.subject.value = /^re:/i.test(re.subject) ? re.subject : `Re: ${re.subject}`;
    }
    if (to) addTo(to);
    drawChips();
    dlg.querySelector("h2").textContent = re ? "Reply" : "New mail";
    dlg.onclose = null;
    // THE ONE EDITOR (`md-editor`): its media inline, any item inserted, files attached — sent as picked (sealed; the
    // mail's recipients read them).
    const pick = attachments.picker({ from: { app: "mail" }, media: true, room: attachments.SEALED_ROOM });
    const ed = mdEditor.create({ pick, placeholder: "Message", label: "Message" });
    f.querySelector(".message").replaceChildren(ed.el);
    // SENT ONCE (`theme.action`): the button locked and saying "Sending…" from the first press.
    const okBtn = f.querySelector('button[value="ok"]');
    const sendOnce = okBtn ? theme.action(okBtn, () => sendNow(), { busy: "Sending…", done: "Sent ✓" }) : () => sendNow();
    f.onsubmit = e => {
      if (e.submitter?.value !== "ok") return;
      e.preventDefault();
      ctx.background("mail: sendOnce", sendOnce());
    };
    async function sendNow() {
      said.hidden = true;
      try {
        if (ed.busy()) throw new Error("still sending the files: a moment");
        addTo(toInput.value);
        toInput.value = "";
        if (!toChips.length) throw new Error("to nobody: name a person or a space");
        const to = await Promise.all(toChips.map(c => (c.ref.startsWith("space:") || c.ref.startsWith("did:") ? c.ref : conversation.person(c.ref))));
        await src.send(to, f.elements.subject.value.trim(), ed.value(), re?.id ?? null, ed.files());
        dlg.close();
        if (box === "sent") draw();
        else location.hash = `${base}/sent`;
      } catch (err) {
        said.textContent = `Not sent: ${ctx.say(err)}`;
        said.hidden = false;
        throw err;
      }
    }
    dlg.showModal();
    if (re || to) ed.focus();
    else toInput.focus();
  }

  listView = ctx.view(list, {
    read: async () => ({ mails: await src.list(box), open: open?.id ?? null }),
    draw: drawList,
    empty: d => !d.mails.length,
    looks: { empty: () => theme.state(box === "sent" ? "Nothing sent yet." : "No mail yet.", { icon: "mail" }), loading: () => theme.loading(box === "sent" ? "Loading sent mail…" : "Loading your mail…") },
  });
  // WRITE TO someone named in the address (`…/mail/to/<did | space:id>`: a card's ✉ Mail): the composer opened to them.
  if (String(ctx.sub ?? "").startsWith("to/")) compose(null, decodeURIComponent(ctx.sub.slice(3)));
  if (box === "in") {
    // New mail pointed to in the inbox: opened and kept (the list redraws as it arrives).
    src
      .fetch()
      .catch(e => ctx.log("mail", { what: e?.message ?? String(e) }))
      .finally(() => el.isConnected && draw());
  }
}
