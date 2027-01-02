// FORMS, an app (`#/form`, a space's `#/s/<space>/form`): collecting information — surveys, sign-ups, applications
// (ARCHITECTURE §7; polls are Vote's, never here). UI only, over the shared parts:
// - A FORM is an item of kind `form` (`items`, `kinds`): its title, its description (the body), and in `meta` its
//   FIELDS (`form-fields`: short and long text, number, email, date, single and multiple choice, checkbox, file
//   upload; required flags; choices), `open` (accepting responses; `closedAt` when it closed), `once` (one response
//   per account), `editable` (a response may be changed while open).
//   Who sees it — and so who may answer it — is its AUDIENCE (`audience`: public, followers, friends; a space's
//   members, a role, the admins, chosen people); who may MAKE one in a space is the space's policy (`form` domain,
//   `post`); answering is the form's `comment` action (`roles.mayWrite`: its own rule, else the space's).
// - A RESPONSE is a MAIL (`conversation.mail`, nothing of its own): to the SPACE's own address (`space:<id>`, space
//   mail) where the form is in a space, else to its MAKER (`form-fields.responseTo`; a circle's form — friends,
//   followers — is personal: its maker's). Its subject the form's title, its body structured (`form-fields`:
//   `{ kind: "form-response", form, by, at, answers }`). Who answered is who SENT it (mail's proof: whose tail it was
//   in); `responseOf` checks the body names this form and its sender — a body copied into another's mail is nothing.
// - WHO READS THEM is who reads that mail: a space's owner and admins (space mail: an admin added later reads all its
//   mail, one removed nothing new — as Mail does), a personal form's maker. A space form needs the space's mail ON
//   (its owner turns it on, here or in Mail); until then the builder says so and makes none.
// - The respondent KEEPS what they sent: their SENT mail (no table of Forms' own). Changing a response (where the form
//   allows, one per account, while open) sends a new one; the newest of each account counts.
// - RESULTS (who reads them): the mailbox's responses to this form — a table, per-field summaries (counts for
//   choices), CSV export (`form-fields`).
// Telemetry is the loader's collector's: nothing of its own here.
export async function mount(ctx, el) {
  const [items, theme, F, directory, space, conversation, roles] = await Promise.all(["items", "theme", "form-fields", "directory", "space", "conversation", "roles"].map(n => ctx.require(n)));
  const mail = conversation.mail;
  const { h, icon, row, back, head } = theme;
  el.innerHTML = `
    <style>@layer apps {
      .fm { padding: var(--cw-space-3) var(--cw-gutter); display: grid; gap: var(--cw-space-4); }
      .fm h2 { margin: 0; font-size: var(--cw-text-lg); }
      /* ONE FORM, answered or built: a reading column. */
      .fm .page { display: grid; gap: var(--cw-space-5); max-width: 680px; }
      .fm .page h1 { margin: 0; overflow-wrap: anywhere; }
      .fm .chip { display: inline-flex; align-items: center; border-radius: var(--cw-radius-pill); padding: 2px 10px; font-size: var(--cw-text-xs); font-weight: 600; background: var(--cw-hover); color: var(--cw-muted); white-space: nowrap; }
      .fm .chip.open { background: var(--cw-accent-soft); color: var(--cw-accent); }
      .fm .by { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: center; color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 6px 0 0; }
      .fm .about { white-space: pre-wrap; margin: var(--cw-space-3) 0 0; }
      .fm .s, .fm .none, .fm .help { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; }
      .fm .said, .fm .err { color: var(--cw-danger); margin: 0; font-size: var(--cw-text-sm); }
      .fm .said:empty, .fm .err:empty { display: none; }
      .fm .tools { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
      .fm .tools .cw-back { margin-right: auto; }
      .fm .answer { display: grid; gap: var(--cw-space-5); }
      .fm .q { display: grid; gap: 8px; }
      .fm .q .label { font-weight: 600; font-size: 1.0625rem; }
      .fm .q .req { color: var(--cw-danger); }
      .fm .q.bad :is(input, textarea) { border-color: var(--cw-danger); }
      .fm :is(.q, .ed) :is(input:not([type=checkbox], [type=radio], [type=file]), textarea, select) { width: 100%; box-sizing: border-box; padding: 10px 12px; }
      .fm .opt { display: flex; gap: 10px; align-items: center; }
      .fm .opt input { width: 18px; height: 18px; margin: 0; accent-color: var(--cw-accent); flex: none; }
      /* A CHOICE in a question: the whole row chooses it. */
      .fm .q .opt { padding: 11px 14px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); cursor: pointer; }
      .fm .q .opt:hover, .fm .q .opt:has(input:checked) { border-color: var(--cw-accent); }
      .fm .q .opt:has(input:checked) { background: var(--cw-accent-soft); }
      .fm .ed { display: grid; gap: 10px; padding: var(--cw-space-4); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); }
      .fm .ed .row { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
      .fm .ed .row > input[type=text] { flex: 1 1 240px; width: auto; font-weight: 600; }
      .fm .ed .row > select { flex: 0 1 190px; width: auto; }
      .fm .ed .row .end { margin-left: auto; display: flex; gap: 2px; }
      .fm .ed textarea { min-height: 5em; }
      .fm .add { justify-self: start; }
      .fm .asks, .fm .asks > div:first-child { display: grid; gap: var(--cw-space-3); }
      .fm .rules { display: grid; gap: var(--cw-space-3); padding-top: var(--cw-space-4); border-top: 1px solid var(--cw-line); }
      .fm .sums { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: var(--cw-space-4); }
      .fm .sums .q { padding: var(--cw-space-4); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); align-content: start; }
      .fm .scroll { overflow-x: auto; }
      .fm table { border-collapse: collapse; font-size: var(--cw-text-sm); }
      .fm table { width: 100%; }
      .fm th { color: var(--cw-muted); font-weight: 600; }
      .fm th, .fm td { border: 0; border-bottom: 1px solid var(--cw-line); padding: 9px 12px 9px 0; text-align: left; vertical-align: top; }
      .fm .bar { display: grid; grid-template-columns: minmax(80px, 30%) 1fr auto; gap: 8px; align-items: center; font-size: var(--cw-text-sm); }
      .fm .bar i { display: block; height: 8px; border-radius: 4px; background: var(--cw-accent); min-width: 2px; }
    }</style>
    <div class="fm"></div>`;
  const outer = el.querySelector(".fm");
  // Where a page draws: the view's box being built (`ctx.view` render), or the page itself for one drawn once.
  let root = outer;
  const me = await space.me();
  const refIn = s => decodeURIComponent(s.slice(2));
  const metaOf = form => ({ fields: [], open: true, once: false, editable: true, ...(form?.meta ?? {}) });
  const fail = (said, e) => (said.textContent = ctx.say(e));

  // ONE FORM, read where it is: a space this person is in, or from outside (a public space's, a person's).
  async function getForm(ref) {
    const sid = items.spaceIdOf(ref);
    const inside = !sid || (await space.mine()).some(s => s.id === sid);
    const outside = inside ? null : await items.outsideOf(ref);
    const it = await items.get.strict(ref, { outside }).catch(e => {
      if (["not-yet", "transient"].includes(e?.kind)) throw e; // (not answered yet is not "not there": looked for again, 12-30)
      ctx.failed("form", e, `reading ${ref.slice(0, 40)}… failed: ${e?.message ?? e}`);
      return null;
    });
    return it && it.kind === "form" ? { ...it, outside } : null;
  }
  // ITS PLACE: the space it is in (this person's, or the public one read from outside), or null (a person's own).
  async function placeOf(form) {
    const sid = items.spaceIdOf(form.ref);
    if (!sid) return null;
    return form.outside ?? (await space.mine()).find(s => s.id === sid) ?? null;
  }
  // WHO READS ITS RESPONSES — who reads the mail they are: a space's owner and admins (space mail's rule), else the maker.
  async function reads(form, place) {
    if (!F.toSpace(place)) return form.by === me;
    if (form.outside) return false;
    const r = await (await ctx.require("roles")).of(place);
    await r.settled;
    return r.isAdmin(me);
  }
  // The MAILBOX its responses arrive in: the space's (space mail), else this person's own.
  const mailboxOf = async place => (F.toSpace(place) ? mail.of(place) : mail);
  // ITS RESPONSES in a mailbox's `which` ("in": received, "sent": this person's own), each checked (`responseOf`).
  // (`to`: only mail addressed to the form's mailbox counts.)
  const responsesIn = async (box, which, form, to = null) => (await box.list(which)).map(x => F.responseOf(x, form.ref, to)).filter(Boolean);
  // MAY `did` ANSWER this form: the form's `comment` rule, the one check (`roles.mayWrite`: its own rule within its
  // space's, a circle by the credential it cited) — mail is open to anyone, so who may answer is checked where the
  // answers are read (and before sending, for the respondent's sake). A rule not read yet: not counted yet.
  async function mayAnswer(form, place, did, cred = null) {
    return (await roles.allows({ action: "comment", item: form, writer: did, cred, place: F.toSpace(place) ? place : null })) === true;
  }

  // A RESPONSE sent: a mail to the space (a space's form) or to the maker — a change of answer is a new one (the
  // newest of each account counts).
  async function respond(form, answers) {
    const m = metaOf(form);
    if (!m.open) throw new Error("this form is closed");
    const v = F.validate(m.fields, answers);
    if (!v.ok) return v;
    const place = await placeOf(form);
    if (F.toSpace(place) && !(await mail.accepts(place.id))) throw new Error(`${space.shown(place)}'s mail is off, so its forms take no responses yet: its owner turns it on (Mail)`);
    // WHO MAY ANSWER: the form's rule (its readers who may comment); a circle's credential cited, as a comment does.
    const cred = F.toSpace(place) ? null : await ctx.optional("form: roles.credToCite", roles.credToCite(form, "comment"), () => null);
    // (The respondent's own check is the one comments use — `items.mayWriteOn`: a rule not read yet passes here and is
    // checked where the answers are read; measured on fx: a strict check here refused a public form.)
    if (!(await items.mayWriteOn(form, "comment", { outside: F.toSpace(place) ? place : null }))) {
      // WHY, measured (owner 10-11: "measure, don't assume"): what the one check saw — in the trace and the health bag
      // (a failure line: the loader's collector), the person told plainly.
      const verdict = await roles.allows({ action: "comment", item: form, writer: me, cred });
      const domain = (await ctx.require("kinds")).policyDomain(form.kind);
      const pol = F.toSpace(place) ? null : await roles.personalPolicy(form.by, domain, "comment");
      ctx.log("form", { what: `could not answer ${form.ref}: rule ${verdict}; its own ${JSON.stringify(form.meta?.write ?? null)}; ${pol ? `its maker's ${pol.who} (read: ${pol.loaded})` : "a space's"}; cited ${cred ? "a credential" : "none"}` });
      throw new Error("this form is not open to you");
    }
    const x = F.responseMail(form, place, me, v.clean, Date.now(), cred);
    const sent = await mail.send(x.to, x.subject, x.body);
    return { ...v, ref: sent.id };
  }
  // This person's own response to a form: the newest in their Sent mail.
  async function myResponse(form) {
    return F.latestPerAccount(await responsesIn(mail, "sent", form))[0] ?? null;
  }

  // ONE QUESTION as an input, and how its answer is read back.
  async function question(f, value) {
    const box = h("div", { className: "q" }, h("div", { className: "label" }, f.label, f.required ? h("span", { className: "req", textContent: " *" }) : null));
    if (f.help) box.append(h("p", { className: "help", textContent: f.help }));
    let read;
    const input = props => h("input", { ...props, required: !!f.required });
    switch (f.type) {
      case "short":
      case "email":
      case "number":
      case "date": {
        const i = input({ type: f.type === "short" ? "text" : f.type, value: value ?? "", ...(f.type === "number" ? { step: "any" } : {}), maxLength: F.LIMITS.short });
        box.append(i);
        read = () => i.value;
        break;
      }
      case "long": {
        const t = h("textarea", { value: value ?? "", rows: 5, maxLength: F.LIMITS.long });
        box.append(t);
        read = () => t.value;
        break;
      }
      case "single": {
        const name = `${f.id}-${Math.random().toString(36).slice(2)}`;
        const rs = f.choices.map(c => h("input", { type: "radio", name, value: c, checked: value === c }));
        box.append(...f.choices.map((c, i) => h("label", { className: "opt" }, rs[i], c)));
        read = () => rs.find(r => r.checked)?.value ?? "";
        break;
      }
      case "multiple": {
        const cs = f.choices.map(c => h("input", { type: "checkbox", value: c, checked: Array.isArray(value) && value.includes(c) }));
        box.append(...f.choices.map((c, i) => h("label", { className: "opt" }, cs[i], c)));
        read = () => cs.filter(c => c.checked).map(c => c.value);
        break;
      }
      case "checkbox": {
        const c = h("input", { type: "checkbox", checked: value === true });
        box.append(h("label", { className: "opt" }, c, "Yes"));
        read = () => c.checked;
        break;
      }
      case "file": {
        // THE ONE FILES PATH (`attachments`: sealed, coded, listed in Drive): uploaded into the RESPONDENT's own space
        // (never the form's: a space's Drive lists its files to every member), its reference — with its key — riding
        // in the sealed answers, so who opens the response reads the file, nobody else.
        const pick = (await ctx.require("attachments")).picker({ space: null, public: false, room: 0 });
        if (Array.isArray(value) && value.length) pick.preset(value);
        box.append(pick.el);
        read = () => pick.files();
        box.busy = () => pick.busy();
        break;
      }
    }
    const err = h("p", { className: "err" });
    box.append(err);
    box.read = read;
    box.say = why => ((err.textContent = why ?? ""), box.classList.toggle("bad", !!why));
    return box;
  }

  // THE FORM's PAGE: answer it (or change an answer, where allowed); its owners' and maker's links.
  async function openForm(ref, at) {
    root.replaceChildren(theme.loading("Opening the form…"));
    const form = await getForm(ref);
    if (!form) return root.replaceChildren(theme.state("This form is not there, or not yours to see."));
    const m = metaOf(form);
    const page = h("div", { className: "page" });
    root.replaceChildren(page);
    const tools = h("div", { className: "tools" }, back(at.base, "Forms"));
    const said = h("p", { className: "said" });
    const place = await placeOf(form);
    if (await ctx.optional("form: reads", reads(form, place), () => false)) tools.append(h("a", { className: "cw-btn", href: at.href(`r/${encodeURIComponent(ref)}`), textContent: "Results" }));
    if (form.by === me) {
      tools.append(h("a", { className: "cw-btn", href: at.href(`e/${encodeURIComponent(ref)}`), textContent: "Edit" }));
      const flip = h("button", { type: "button", className: "cw-btn", textContent: m.open ? "Close responses" : "Reopen" });
      const run = theme.action(flip, () => items.editItem(ref, form.body ?? "", { meta: { ...m, open: !m.open, ...(m.open ? { closedAt: Date.now() } : { closedAt: null }) } }), { busy: "Saving…" });
      flip.onclick = () => run().then(() => openForm(ref, at), e => fail(said, e));
      tools.append(flip);
    }
    tools.append(h("button", { type: "button", className: "cw-btn", textContent: "Copy link", onclick: e => theme.copy(items.linkOf(ref, "form")).then(() => (e.target.textContent = "Copied"), x => fail(said, x)) }));
    const top = h("div", {}, h("h1", { textContent: form.title || "Untitled form" }), h("p", { className: "by" }, h("span", { className: `chip${m.open ? " open" : ""}`, textContent: m.open ? "Open" : "Closed" }), directory.nameEl(form.by), m.once ? h("span", { textContent: "One response per account" }) : null));
    if (form.body) top.append(h("p", { className: "about", textContent: form.body }));
    page.replaceChildren(tools, said, top);
    tools.append((await ctx.require("item-stats")).button(form));
    ctx.background("form: its use", ctx.require("usage").then(u => u.onPage(page, ref, { kind: form.kind, title: form.title ?? null })));
    const mine = await ctx.optional("form: myResponse", myResponse(form), () => null);
    if (!m.open) return page.append(theme.state(mine ? "This form is closed. Your response is kept (Sent)." : "This form is closed."));
    // ANSWERED already, one per account: changed where the form allows, else said. (Not one per account: each send a
    // further response.)
    if (mine && m.once && !m.editable) return page.append(theme.state("You answered this form. It does not allow changing a response."));
    // A VISITOR: said before anything is typed (the login starts the page again).
    if (!me) return page.append(theme.state("Log in to answer this form.", { act: h("button", { type: "button", className: "cw-btn primary", textContent: "Log in", onclick: () => void space.loginNeeded() }) }));
    const had = mine && m.once && m.editable ? mine : null;
    const qs = await Promise.all(m.fields.map(f => question(f, had?.answers?.[f.id])));
    const send = h("button", { type: "submit", className: "cw-btn primary", textContent: had ? "Update response" : "Send" });
    const fsaid = h("p", { className: "said" });
    const fm = h("form", { className: "answer" }, had ? h("p", { className: "s", textContent: `You answered on ${theme.at(had.at)}; sending again replaces it (the newest counts).` }) : null, ...qs, h("div", { className: "tools" }, send), fsaid);
    const go = theme.action(send, async () => {
      fsaid.textContent = "";
      if (qs.some(q => q.busy?.())) throw new Error("a file is still uploading");
      const answers = Object.fromEntries(m.fields.map((f, i) => [f.id, qs[i].read()]));
      const v = await respond(form, answers);
      m.fields.forEach((f, i) => qs[i].say(v.errors[f.id]));
      if (!v.ok) throw new Error("some answers need a look");
      return v;
    }, { busy: "Sending…", done: "Sent ✓" });
    fm.onsubmit = e => {
      e.preventDefault();
      go().then(() => page.replaceChildren(tools, top, h("p", { textContent: F.toSpace(place) ? `Thank you. Your response was sent as mail to ${space.shown(place)}. It is in your Sent mail.` : "Thank you. Your response was sent as mail to the form's maker. It is in your Sent mail." })), e => fail(fsaid, e));
    };
    page.append(fm);
  }

  // THE BUILDER: a new form (in this place) or one of this person's own, edited.
  async function builder(at, ref = null) {
    root.replaceChildren(theme.loading(ref ? "Opening your form…" : "Reading where you can post a form…"));
    const was = ref ? await getForm(ref) : null;
    if (ref && (!was || was.by !== me)) return root.replaceChildren(theme.state("Only its maker edits a form."));
    const sp = at.space ?? null;
    if (!was && sp) {
      const r = await (await ctx.require("roles")).of(sp);
      await r.settled;
      if (!(await r.allowsIn("post", me, "form"))) return root.replaceChildren(theme.state(`${space.shown(sp)} does not let you make forms here (its policy).`));
      // ITS RESPONSES ARE SPACE MAIL: none made while the space's mail is off — its owner turns it on (here, or Mail).
      if (F.toSpace(sp) && !(await mail.accepts(sp.id))) {
        const off = theme.state(`A form's responses here arrive as ${space.shown(sp)}'s mail (its owner and admins read them), and its mail is off.`);
        if ((await r.role(me)) !== "owner") return root.replaceChildren(off, theme.state("Ask its owner to turn its mail on; then forms can be made here."));
        const said = h("p", { className: "said" });
        const on = h("button", { type: "button", className: "cw-btn primary", textContent: "Turn on this space's mail" });
        const run = theme.action(on, async () => (await mail.of(sp)).enable(), { busy: "Turning on…" });
        on.onclick = () => run().then(() => builder(at, ref), e => fail(said, e));
        return root.replaceChildren(off, h("div", { className: "tools" }, on), said);
      }
    }
    const m = metaOf(was);
    const place = was ? await placeOf(was) : sp;
    const title = h("input", { type: "text", name: "title", maxLength: 300, value: was?.title ?? "" });
    const about = h("textarea", { name: "about", rows: 3, value: was?.body ?? "" });
    const open = h("input", { type: "checkbox", checked: m.open !== false });
    const once = h("input", { type: "checkbox", checked: !!m.once });
    const editable = h("input", { type: "checkbox", checked: m.editable !== false });
    const who = was ? null : await (await ctx.require("audience")).picker({ space: sp, kind: "form" });
    let fields = m.fields.map(f => ({ ...f }));
    // (A new form starts with its first question to write.)
    if (!was && !fields.length) fields.push({ type: "short", label: "", required: false });
    const list = h("div", {});
    const drawFields = () =>
      list.replaceChildren(
        ...fields.map((f, i) => {
          const type = h("select", { ariaLabel: `Kind of answer to question ${i + 1}` }, ...F.TYPES.map(t => h("option", { value: t.type, textContent: t.label, selected: t.type === f.type })));
          const label = h("input", { type: "text", placeholder: "Question", ariaLabel: `Question ${i + 1}`, value: f.label ?? "", maxLength: F.LIMITS.label, oninput: e => (f.label = e.target.value) });
          const req = h("input", { type: "checkbox", checked: !!f.required, onchange: e => (f.required = e.target.checked) });
          const help = h("input", { type: "text", placeholder: "Help text (optional)", ariaLabel: `Help text for question ${i + 1}`, value: f.help ?? "", oninput: e => (f.help = e.target.value) });
          const choices = h("textarea", { placeholder: "One option per line", ariaLabel: `Options of question ${i + 1}`, value: (f.choices ?? []).join("\n"), oninput: e => (f.choices = e.target.value.split("\n")) });
          const hasChoices = () => !!F.TYPES.find(t => t.type === f.type)?.choices;
          choices.hidden = !hasChoices();
          type.onchange = () => ((f.type = type.value), (choices.hidden = !hasChoices()));
          const move = d => () => {
            const j = i + d;
            if (j < 0 || j >= fields.length) return;
            [fields[i], fields[j]] = [fields[j], fields[i]];
            drawFields();
          };
          return h(
            "div",
            { className: "ed" },
            h("div", { className: "row" }, label, type),
            help,
            choices,
            h("div", { className: "row" }, h("label", { className: "opt" }, req, "Required"), h("span", { className: "end" }, h("button", { type: "button", className: "cw-btn icon", title: "Move up", ariaLabel: "Move up", disabled: !i, onclick: move(-1) }, icon("arrowup")), h("button", { type: "button", className: "cw-btn icon", title: "Move down", ariaLabel: "Move down", disabled: i === fields.length - 1, onclick: move(1) }, icon("arrowdown")), h("button", { type: "button", className: "cw-btn icon", title: "Remove", ariaLabel: "Remove", onclick: () => ((fields = fields.filter(x => x !== f)), drawFields()) }, icon("trash")))),
          );
        }),
      );
    drawFields();
    const add = h("button", { type: "button", className: "cw-btn add", onclick: () => (fields.push({ type: "short", label: "", required: false }), drawFields()) }, icon("plus"), " Add a question");
    const save = h("button", { type: "submit", className: "cw-btn primary", textContent: "Save" });
    const words = was ? { busy: "Saving…", done: "Saved ✓" } : theme.publishes(save, who);
    const said = h("p", { className: "said" });
    const run = theme.action(
      save,
      async () => {
        said.textContent = "";
        const clean = F.normalize(fields.filter(f => String(f.label ?? "").trim() || f.choices?.length));
        if (!clean.length) throw new Error("a form needs at least one question");
        const meta = { fields: clean, open: open.checked, once: once.checked, editable: editable.checked, closedAt: open.checked ? null : was && m.open === false ? (m.closedAt ?? Date.now()) : Date.now() };
        if (!title.value.trim()) throw new Error("a form needs a title");
        if (was) {
          await items.editItem(ref, about.value, { title: title.value.trim(), meta });
          return ref;
        }
        return items.submit({ board: sp?.id ?? null, kind: "form", title: title.value, body: about.value, meta, audience: who.value(), write: who.write() });
      },
      words,
    );
    const form = theme.make({
      back: [at.base, "Forms"],
      title: was ? "Edit form" : "New form",
      sub: !was && sp ? `In ${space.shown(sp)}` : null,
      parts: [
        theme.field("Title", title),
        theme.field("Description (optional)", about),
        theme.field("Questions", h("div", { className: "asks" }, list, add)),
        h("div", { className: "rules" }, h("label", { className: "opt" }, open, "Accepting responses"), h("label", { className: "opt" }, once, "One response per account"), h("label", { className: "opt" }, editable, "People may change their response while the form is open"), h("p", { className: "help", textContent: F.toSpace(place) ? `Responses arrive as ${space.shown(place)}'s mail: its owner and admins read them (an admin added later reads them all).` : "Responses arrive as mail to you (in Mail too)." })),
      ],
      who,
      go: save,
      cancel: was ? at.href(`p/${encodeURIComponent(ref)}`) : at.base,
      said,
      submit: () => run().then(r => (location.hash = at.href(`p/${encodeURIComponent(r)}`)), err => fail(said, err)),
    });
    root.replaceChildren(form);
  }

  // RESULTS (who reads them): the mailbox's responses to this form — fetched first (as Mail does), checked — a table,
  // per-field summaries, CSV.
  async function results(ref, at) {
    root.replaceChildren(theme.loading("Opening the responses…"));
    const form = await getForm(ref);
    if (!form) return root.replaceChildren(theme.state("This form is not there, or not yours to see."));
    const place = await placeOf(form);
    if (!(await reads(form, place))) return root.replaceChildren(theme.state(F.toSpace(place) ? `Only ${space.shown(place)}'s owner and admins read its forms' responses (its mail).` : "Only the form's maker reads its responses."));
    const m = metaOf(form);
    const box = await mailboxOf(place);
    // (A new response — mail — is a data change: the results' view draws it in.)
    await box.fetch().catch(e => ctx.failed("form", e, `fetching mail: ${e.message}`));
    // Only mail addressed to this form's mailbox, from someone the form's rule lets answer.
    const addressed = await responsesIn(box, "in", form, F.responseTo(form, place));
    const allowed = await Promise.all(addressed.map(x => mayAnswer(form, place, x.by, x.cred)));
    const opened = addressed.filter((_, i) => allowed[i]);
    if (opened.length < addressed.length) ctx.log("form", { what: `${addressed.length - opened.length} response(s) from people the form is not open to: not counted` });
    const all = m.once ? F.latestPerAccount(opened) : opened;
    // Sent after the form closed: shown apart, never counted.
    const late = m.closedAt ? all.filter(r => (r.edited ?? r.at) > m.closedAt) : [];
    const counted = all.filter(r => !late.includes(r)).sort((a, b) => (a.edited ?? a.at) - (b.edited ?? b.at));
    const handles = new Map(await Promise.all([...new Set(counted.map(r => r.by))].map(async d => [d, await ctx.optional("form: directory.name", directory.name(d), () => directory.shown(d))])));
    const csv = h("button", {
      type: "button",
      className: "cw-btn",
      textContent: "Export CSV",
      onclick: () => ctx.background("form: its answers saved", ctx.save(`${(form.title || "form").replace(/[^\w.-]+/g, "_")}.csv`, new Blob([F.toCSV(m.fields, counted, { name: d => handles.get(d) ?? d })], { type: "text/csv" }))),
    });
    const summary = F.summarize(m.fields, counted).map(s => {
      const box = h("div", { className: "q" }, h("div", { className: "label", textContent: s.label }), h("p", { className: "s", textContent: `${s.answered} of ${s.of} answered` }));
      if (s.counts) {
        const max = Math.max(1, ...Object.values(s.counts));
        box.append(...Object.entries(s.counts).map(([c, n]) => h("div", { className: "bar" }, h("span", { textContent: c }), h("i", { style: `width:${(100 * n) / max}%` }), h("span", { textContent: String(n) }))));
      } else if (s.type === "checkbox") box.append(h("p", { className: "s", textContent: `Yes ${s.yes} · No ${s.no}` }));
      else if (s.type === "number" && s.mean != null) box.append(h("p", { className: "s", textContent: `Least ${s.min} · most ${s.max} · mean ${Math.round(s.mean * 100) / 100}` }));
      return box;
    });
    const attachments = m.fields.some(f => f.type === "file") ? await ctx.require("attachments") : null;
    const table = h(
      "table",
      {},
      h("thead", {}, h("tr", {}, h("th", { textContent: "Submitted" }), h("th", { textContent: "Respondent" }), ...m.fields.map(f => h("th", { textContent: f.label })))),
      h(
        "tbody",
        {},
        ...counted.map(r =>
          h(
            "tr",
            {},
            h("td", {}, theme.time(r.edited ?? r.at, theme.at)),
            h("td", {}, directory.nameEl(r.by)),
            ...m.fields.map(f => {
              const v = r.answers[f.id];
              if (f.type === "file" && Array.isArray(v) && v.length && attachments) return h("td", {}, attachments.show(v));
              return h("td", { textContent: String(F.cellOf(f, v)) });
            }),
          ),
        ),
      ),
    );
    root.replaceChildren(...[
      h("div", { className: "tools" }, back(at.href(`p/${encodeURIComponent(ref)}`), "The form"), csv),
      head(form.title || "Untitled form", { sub: `${counted.length} response${counted.length === 1 ? "" : "s"}${m.once ? " (one per account: each person's newest)" : ""}${late.length ? ` · ${late.length} sent after it closed, not counted` : ""}` }),
      counted.length ? h("div", { className: "sums" }, ...summary) : null,
      counted.length ? h("div", { className: "scroll" }, table) : theme.state("No responses yet."),
    ].filter(Boolean));
  }

  // SENT: what this person answered — their Sent mail's responses (each mail's body names its form; one sent by them).
  async function sent() {
    const rows = (await mail.list("sent"))
      .map(x => {
        const r = F.responseOf(x);
        return r ? { ...r, title: x.subject.replace(/^🗒 /, "") } : null;
      })
      .filter(Boolean);
    root.replaceChildren(
      head("Your responses", { sub: "Forms you answered" }),
      rows.length
        ? h("div", { className: "cw-rows" }, ...rows.map(x => row({ pic: icon("form"), name: x.title || "Untitled form", sub: `${Object.keys(x.answers ?? {}).length} answers`, end: [h("span", { textContent: theme.when(x.at) })], href: items.pageOf(x.form, "form") })))
        : theme.state("You have not answered a form yet.", { icon: "form" }),
    );
  }

  // A PLACE's forms (`where`): yours (and those for your followers or friends: your circles' places), a space's, a
  // person's, Discover, Saved.
  async function place(at) {
    const list = h("div", { className: "cw-rows" }, theme.loading("Forms…"));
    const title = at.saved || at.shared || at.following || at.friends || at.who === "discover" ? at.title : at.who === "person" ? "Their forms" : at.who === "space" ? space.shown(at.space) : "Your forms";
    root.replaceChildren(head(title, { sub: at.who === "space" ? "Forms" : at.who === "discover" ? "Public forms" : null, acts: (at.who === "mine" && !at.others && !at.shared) || (at.who === "space" && !at.outside) ? [h("a", { className: "cw-btn primary", href: at.who === "space" ? at.href("new") : "#/form/new" }, icon("plus"), "New form")] : [] }), list);
    let all = await at.read({ kinds: ["form"] });
    if (at.who === "mine" && !at.others && !at.shared) {
      const circles = (await space.mine()).filter(s => s.circle && space.madeBy(s, me));
      if (circles.length) all = [...all, ...(await items.inPlaces({ spaces: circles }, "form", { withVotes: false }))];
    }
    const seen = new Set();
    all = all.filter(f => f.kind === "form" && !seen.has(f.ref) && seen.add(f.ref));
    if (!at.saved) all.sort((await ctx.require("kinds")).newer);
    const none = at.saved ? "Nothing saved." : at.who === "discover" ? "No public forms yet." : at.who === "space" || (at.who === "mine" && !at.others && !at.shared) ? "No forms yet." : "No forms.";
    const make = all.length || at.saved ? null : root.querySelector(".cw-head > a.cw-btn.primary")?.cloneNode(true);
    list.replaceChildren(
      ...(all.length
        ? all.map(f => {
            const m = metaOf(f);
            return row({ pic: icon("form"), name: f.title || "Untitled form", sub: [`${m.fields.length} question${m.fields.length === 1 ? "" : "s"}`, at.others ? h("span", {}, " · ", directory.nameEl(f.by)) : null].filter(Boolean), end: [h("span", { className: `chip${m.open ? " open" : ""}`, textContent: m.open ? "Open" : "Closed" })], href: at.href(`p/${encodeURIComponent(f.ref)}`) });
          })
        : [theme.state(none, { icon: "form", act: make })]),
    );
  }

  let drawing = 0; // which draw is the last (another address opened meanwhile: the one before draws nothing)
  async function draw() {
    const was = ++drawing;
    let at;
    try {
      at = await (await ctx.require("where")).of({ kind: "form", app: "form" });
    } catch (e) {
      return outer.replaceChildren(theme.state(ctx.say(e), { failed: true }));
    }
    const s = at.sub;
    const mayMake = at.who === "mine" || at.who === "space";
    // (Sent: always there, whichever page is open — owner 10-22.)
    at.tabs([{ label: "Sent", icon: "send", href: "#/form/sent", on: at.who === "mine" && s === "sent" }], { yoursOn: !s, ...(mayMake || at.who === "discover" ? { create: { label: "New form", href: at.who === "space" ? at.href("new") : "#/form/new", on: s === "new" } } : {}) });
    view?.stop();
    view = null;
    // A FORM BEING ANSWERED or BUILT: drawn once — never again under its writer.
    const once = s.startsWith("p/") ? () => openForm(refIn(s), at) : s.startsWith("e/") ? () => builder(at, refIn(s)) : s === "new" && mayMake ? () => builder(at) : null;
    const drawOnce = into => ((root = into), once().catch(e => into.replaceChildren(h("p", { className: "said", textContent: ctx.say(e) }))));
    if (s === "new" && once) return void (await drawOnce(outer));
    if (once) {
      // (By its address: still looking until every place it may be in has answered, `where.opening`; then drawn as it is read.)
      outer.replaceChildren(theme.loading("Opening the form…"));
      const page = await (await ctx.require("where")).opening(async () => {
        if (!(await getForm(refIn(s)))) return (await ctx.require("where")).missing("This form is not there, or not yours to see.");
        const box = h("div", { style: "display:contents" });
        if (was === drawing) ctx.background("form: opened", drawOnce(box));
        return box;
      }).catch(e => h("p", { className: "said", textContent: ctx.say(e) }));
      if (was === drawing) outer.replaceChildren(page);
      return;
    }
    // THE RESULTS, SENT and the LISTS: a VIEW (`ctx.view`, render form) — built again when a response (mail) or a form
    // changes, put in place only when it differs.
    view = ctx.view(outer, {
      render: async () => {
        const box = h("div", { style: "display:contents" });
        root = box;
        if (s.startsWith("r/")) await results(refIn(s), at);
        else if (s === "sent") await sent();
        else await place(at);
        return box;
      },
    });
  }
  let view = null;
  await draw();
  (await ctx.require("where")).onMove(el, () => draw());
}
