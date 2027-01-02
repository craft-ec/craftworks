// PASTE, an app IN ITS OWN FRAME (FOUNDATION.md §3: every app runs framed, reaching the system only through its API):
// a pastebin. A paste is an item of kind `paste` — the note family (its policy, search, votes, comments, history are a
// note's) — with its LANGUAGE and an EXPIRY in `meta`. Write one (a large monospace editor), choose who sees it —
// Public, UNLISTED (anyone with its link, never listed in Discover) or Private — and when it expires; Save opens its
// page (the system's item page, drawn under this frame); its RAW view (`r/<ref>`: the text alone). Its menu: Your
// pastes, Saved, Discover, ＋ New paste. Everything through `api` — no capability here, no page DOM.
export async function mount(api, el) {
  const { h, loading, action, back, state } = api.ui;
  const style = h("style", {
    textContent: `
      .pb { display: grid; gap: var(--cw-space-4); padding: var(--cw-space-3) var(--cw-gutter); }
      .pb header { display: flex; align-items: center; gap: var(--cw-space-3); }
      .pb header h1 { margin: 0; flex: 1; min-width: 0; }
      .pb .cw-make { max-width: none; }
      .pb .opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: var(--cw-space-3) var(--cw-space-4); }
      .pb textarea.code { box-sizing: border-box; min-height: 320px; width: 100%; font: 13.5px/1.6 var(--cw-font-mono); tab-size: 2; resize: vertical; white-space: pre; background: var(--cw-surface-2); padding: var(--cw-space-3); border-radius: var(--cw-radius); }
      /* EACH PASTE as a file: its name on top, its first lines under it, cut by a fade. */
      .pb .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr)); gap: var(--cw-space-4); align-items: start; }
      .pb a.file { display: grid; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); overflow: hidden; color: inherit; text-decoration: none; }
      .pb a.file:hover { border-color: var(--cw-accent); }
      .pb .file > div { display: flex; align-items: baseline; gap: var(--cw-space-3); padding: 9px 12px; border-bottom: 1px solid var(--cw-line); }
      .pb .file b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--cw-font-mono); font-size: var(--cw-text-sm); }
      .pb .file span { color: var(--cw-muted); font-size: var(--cw-text-xs); white-space: nowrap; }
      .pb .file pre { margin: 0; padding: 10px 12px; height: 9.6em; overflow: hidden; font: 12.5px/1.6 var(--cw-font-mono); tab-size: 2; background: var(--cw-surface-2);
        -webkit-mask-image: linear-gradient(#000 60%, transparent); mask-image: linear-gradient(#000 60%, transparent); }
      .pb .said { color: var(--cw-danger); margin: 0; }
      .pb .list > .cw-state { grid-column: 1 / -1; }
      .pb .tools { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
      .pb pre.raw { margin: 0; padding: var(--cw-space-3); overflow: auto; font: 13px/1.5 var(--cw-font-mono); white-space: pre; }`,
  });
  const root = h("div", { className: "pb" });
  el.replaceChildren(style, root);
  const LANGUAGES = (await api.lib("highlight").catch(() => null))?.LANGUAGES ?? [["plain", "Plain text"]];
  const EXPIRY = [
    ["", "Never"],
    [String(3600e3), "1 hour"],
    [String(86400e3), "1 day"],
    [String(7 * 86400e3), "1 week"],
    [String(30 * 86400e3), "1 month"],
  ];
  const select = (opts, value) => h("select", {}, ...opts.map(([v, t]) => h("option", { value: v, textContent: t, selected: v === value })));
  const expired = it => !!it.meta?.expires && it.meta.expires < Date.now();

  // A PASTE's page: Raw and Copy link here; the item page itself is the system's, under this frame.
  async function page(ref, base) {
    const said = h("span", { className: "said" });
    const copy = h("button", {
      type: "button",
      className: "cw-btn",
      textContent: "Copy link",
      onclick: async () => api.copy(await api.linkOf(ref)).then(() => (copy.textContent = "Copied"), async e => (said.textContent = await api.say(e))),
    });
    root.replaceChildren(h("div", { className: "tools" }, back(base, "Paste"), h("a", { className: "cw-btn", href: `#/paste/r/${encodeURIComponent(ref)}`, textContent: "Raw" }), copy, said));
  }

  // THE RAW VIEW: the text alone (to read, select, copy).
  async function raw(ref) {
    root.replaceChildren(loading("Getting the paste’s text…"));
    const it = await api.get(ref).catch(() => null);
    if (!it) return root.replaceChildren(state("This paste is not there, or not yours to read."));
    if (expired(it)) return root.replaceChildren(state("This paste has expired."));
    const copy = h("button", { type: "button", className: "cw-btn", textContent: "Copy", onclick: () => api.copy(it.body ?? "").then(() => (copy.textContent = "Copied")) });
    root.replaceChildren(h("div", { className: "tools" }, back(await api.pageOf(ref), "Back"), copy), h("pre", { className: "raw cw-box", textContent: it.body ?? "" }));
  }

  // NEW (`new`, the ＋ tab): the editor and its options.
  async function home() {
    // ("Anyone with the link", its own choice: public, and listed nowhere.)
    const who = await api.audience("paste", { also: ["unlisted", "Anyone with the link"], start: "unlisted" });
    const title = h("input", { type: "text", maxLength: 300 });
    const lang = select(LANGUAGES, "plain");
    const expiry = select(EXPIRY, "");
    const text = h("textarea", { className: "code", placeholder: "Paste or type here…", spellcheck: false, maxLength: 200000 });
    // A Tab types a tab (not leaving the editor).
    text.addEventListener("keydown", e => {
      if (e.key !== "Tab" || e.shiftKey) return;
      e.preventDefault();
      text.setRangeText("\t", text.selectionStart, text.selectionEnd, "end");
    });
    const said = h("p", { className: "said" });
    const save = h("button", { type: "submit", className: "cw-btn primary", textContent: "Save" });
    const said_ = () => (save.textContent = who.value() === "private" ? "Save" : "Publish");
    who.sel.addEventListener("change", said_);
    said_();
    const field = (name, input) => h("label", { className: "cw-field" }, h("b", { textContent: name }), input);
    // (The one layout of a page that makes something: `theme.make`, its own frame has only its look.)
    const form = h("form", { className: "cw-make" }, back("#/paste", "Pastes"), h("header", {}, h("h1", { textContent: "New paste" })), field("Title (optional)", title), field("Text", text), h("div", { className: "opts" }, field("Language", lang), field("Expires", expiry)), who.more,
      h("div", { className: "foot" }, who.seen, save, h("a", { className: "cw-btn", href: "#/paste", textContent: "Cancel" })), said);
    const saveOnce = action(save, async () => {
      said.textContent = "";
      try {
        const ttl = Number(expiry.value) || 0;
        const ref = await api.submit({
          kind: "paste",
          title: title.value,
          body: text.value,
          audience: who.value() === "unlisted" ? "public" : who.value(),
          write: who.write(),
          meta: { language: lang.value, ...(ttl ? { expires: Date.now() + ttl } : {}), ...(who.value() === "unlisted" ? { unlisted: true } : {}) },
        });
        await api.go(await api.pageOf(ref));
      } catch (err) {
        said.textContent = await api.say(err);
        throw err;
      }
    }, { busy: "Saving…", done: "Saved ✓" });
    form.onsubmit = e => {
      e.preventDefault();
      if (!text.value.trim()) return (said.textContent = "Nothing to save yet.");
      saveOnce().catch(() => {});
    };
    root.replaceChildren(form);
  }

  const day = api.ui.when;
  const file = (p, href) => {
    const lang = LANGUAGES.find(([v]) => v === p.meta?.language)?.[1];
    return h("a", { className: "file", href }, h("div", {}, h("b", { textContent: p.title || "untitled" }), h("span", { textContent: `${lang && p.meta.language !== "plain" ? `${lang} · ` : ""}${p.meta?.unlisted ? "unlisted · " : ""}${day(p.at)}` })), h("pre", { textContent: String(p.body ?? "").slice(0, 600) }));
  };

  // A PLACE's pastes (yours, Saved, Discover, a person's) — expired ones, and elsewhere unlisted ones, left out.
  async function place(w) {
    const list = h("div", { className: "list" }, loading("Pastes…"));
    const title = w.who === "person" ? "Their pastes" : w.others || w.shared ? w.title : "Your pastes";
    root.replaceChildren(h("header", {}, h("h1", { textContent: title }), h("a", { className: "cw-btn primary", href: "#/paste/new", textContent: "New paste" })), list);
    const all = (await api.read({ saved: w.saved }).catch(() => [])).filter(p => !expired(p) && !(w.others && p.meta?.unlisted));
    const none = w.saved ? "Nothing saved: “Save” on a paste keeps it here." : w.who === "discover" ? "No public pastes yet." : w.who === "person" ? "No pastes." : "No pastes yet.";
    // (Nothing yet: its one button is in the middle, not by the title too.)
    const make = all.length || w.shared || (w.others && w.who !== "discover") ? null : root.querySelector("header > a");
    list.replaceChildren(...(all.length ? all.map(p => file(p, `${w.base}/p/${encodeURIComponent(p.ref)}`)) : [state(none, { act: make })]));
  }

  async function draw(w) {
    w ??= await api.where();
    const s = w.sub;
    const home_ = w.who === "mine" || w.who === "discover";
    // (Yours, Saved and Discover are the system's — every app's, in one order; this app gives its extras and its create.)
    await api.tabs([], { create: { label: "New paste", href: "#/paste/new", on: s === "new" }, yoursOn: !s });
    if (s.startsWith("r/")) return raw(decodeURIComponent(s.slice(2)));
    const m = /(?:^|\/)p\/(.+)$/.exec(s);
    if (m) return page(decodeURIComponent(m[1]), w.base);
    if (s === "new") return home();
    return place(w);
  }
  api.onRoute(w => draw(w));
  await draw();
}
