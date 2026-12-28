// RIVER ROOMS, Chat's page of them (`#/chat/river`): each room as it is kept, one added by its identity, its identity
// saved again, one taken out. UI only: the rooms are `river`'s.
//
//   const v = (await ctx.require("river-page")).show(box, { back })   // `v.stop()` when another is shown
export async function start(ctx) {
  const [theme, river] = await Promise.all(["theme", "river"].map(n => ctx.require(n)));
  const { h } = theme;
  const STATE = {
    looking: "Looking for the room…",
    missing: "Not found on the network right now. Craftworks keeps looking.",
    waiting: "River has a new version. The room moves to it as soon as River's new program can be read.",
  };
  const people = n => `${n} ${n === 1 ? "person" : "people"}`;
  function facts(r) {
    if (r.state !== "here") return STATE[r.state];
    return [r.private ? "Private" : "Public", r.members && people(r.members), r.messages != null && `${r.messages} message${r.messages === 1 ? "" : "s"}`, r.bytes && theme.size(r.bytes)].filter(Boolean).join(" · ");
  }
  function show(box, { back }) {
    const said = h("p", { className: "said", role: "status", hidden: true });
    const say = t => ((said.textContent = t), (said.hidden = !t));
    const failed = e => say(ctx.say(e));
    // ADD ONE: the text River's own app gives ("Export identity").
    const text = h("textarea", { rows: 6, spellcheck: false, autocomplete: "off", placeholder: "-----BEGIN RIVER IDENTITY-----" });
    const go = h("button", { type: "submit", className: "cw-btn primary", textContent: "Add the room" });
    const dialog = h("dialog", { className: "river-add" });
    const form = theme.make({
      title: "Add a River room",
      sub: "In River, open the room, choose Export identity, and paste the text here.",
      parts: [theme.field("Identity", text, "This text is your key to the room. Craftworks keeps it encrypted with your account.")],
      go,
      cancel: () => dialog.close(),
      said: h("p", { className: "said", role: "alert", hidden: true }),
      submit: async () => {
        const wrong = form.querySelector(".said");
        wrong.hidden = true;
        go.disabled = true;
        try {
          await river.add(text.value);
          text.value = "";
          dialog.close();
        } catch (e) {
          wrong.textContent = ctx.say(e);
          wrong.hidden = false;
        } finally {
          go.disabled = false;
        }
      },
    });
    dialog.append(form);
    // (Closed, the key does not stay in the page.)
    dialog.onclose = () => (text.value = "");
    // (No value given back: `false` from a handler stops the click, and with it the form.)
    dialog.onclick = e => void (e.target === dialog && dialog.close());
    const add = () => (dialog.showModal(), text.focus());

    const licence = h("details", {}, h("summary", { textContent: "About River's code" }), h("p", {}, "River rooms use River's own code, © the Freenet Project, under the LGPL-3.0 licence. Its source is at ", h("a", { href: "https://github.com/freenet/river", target: "_blank", rel: "noopener noreferrer", textContent: "github.com/freenet/river" }), ", and how it is built into Craftworks at ", h("a", { href: "https://github.com/craft-ec/craftworks/tree/main/river", target: "_blank", rel: "noopener noreferrer", textContent: "github.com/craft-ec/craftworks" }), "."), h("pre", {}));
    licence.ontoggle = async () => {
      const pre = licence.querySelector("pre");
      if (licence.open && !pre.textContent) pre.textContent = await river.licence();
    };
    const list = h("div", { className: "river-list" });
    const one = r => {
      const name = r.name ?? "A River room";
      const save = h("button", { type: "button", className: "cw-btn", textContent: "Copy identity" });
      save.onclick = async () => {
        if (!(await theme.ask(save, { text: "This text is your key to the room. Anyone who has it can write as you there. Copy it?", ok: "Copy" }))) return;
        await river.token(r.owner).then(t => theme.copy(t)).then(() => say(`Your identity in ${name} is copied. Paste it somewhere safe, or in River under Import identity.`), failed);
      };
      const out = h("button", { type: "button", className: "cw-btn danger", textContent: "Remove" });
      out.onclick = async () => {
        if (!(await theme.ask(out, { text: `Remove ${name} from Craftworks? Your key to it is deleted here. Unless you have it in River or saved, you lose your place in the room${r.mine ? ", and as its owner nobody else can run it" : ""}.`, ok: "Remove" }))) return;
        await river.remove(r.owner).then(() => say(`${name} is removed.`), failed);
      };
      return h("article", { className: "river-room" },
        theme.face(name, r.owner, { size: 40, square: true }),
        h("div", { className: "what" },
          h("b", { textContent: name }),
          h("p", { textContent: [r.mine ? "You own it" : null, r.nick ? `You are ${r.nick}` : null].filter(Boolean).join(" · ") }),
          h("p", { textContent: facts(r) }),
          r.out ? h("p", { className: "bad", textContent: "You were removed from this room." }) : null,
          h("p", { textContent: r.copied ? "Your identity is with your account, and this device keeps a copy of the room." : "Your identity is with your account. The room is not copied on this device yet." })),
        h("div", { className: "acts" }, save, out));
    };
    box.replaceChildren(
      h("style", { textContent: `@layer apps {
        .river { height: 100%; box-sizing: border-box; overflow-y: auto; padding: var(--cw-space-4); display: grid; align-content: start; gap: var(--cw-space-4); }
        .river p { margin: 0; }
        .river-list { display: grid; gap: var(--cw-space-3); }
        .river-room { display: flex; flex-wrap: wrap; gap: var(--cw-space-3); align-items: flex-start; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); padding: var(--cw-space-3); }
        .river-room .what { flex: 1 1 220px; min-width: 0; display: grid; gap: 4px; overflow-wrap: anywhere; }
        .river-room .what p { color: var(--cw-muted); font-size: var(--cw-text-sm); }
        .river-room .what .bad { color: var(--cw-danger); }
        .river-room .acts { display: flex; gap: var(--cw-space-2); }
        .river details { color: var(--cw-muted); font-size: var(--cw-text-sm); }
        .river pre { white-space: pre-wrap; max-height: 40vh; overflow: auto; }
        .river .said { font-size: var(--cw-text-sm); }
        .river .up { display: none; }
        dialog.river-add { border: 0; border-radius: var(--cw-radius); padding: var(--cw-space-4); width: min(520px, calc(100vw - 32px)); box-shadow: var(--cw-shadow-lg); }
        dialog.river-add textarea { font-family: var(--cw-font-mono); font-size: var(--cw-text-xs); }
        @media (max-width: 760px) { .river .up { display: block; } }
      }` }),
      h("div", { className: "river" },
        h("div", { className: "up" }, h("a", { className: "cw-back", href: "#/chat", onclick: e => (e.preventDefault(), back()) }, theme.icon("back"), "Chat")),
        theme.head("River rooms", { sub: "River is Freenet's group chat. Rooms you add here are backed up with your account.", acts: [h("button", { type: "button", className: "cw-btn primary", onclick: add }, theme.icon("plus"), "Add a River room")] }),
        said, list, licence, dialog),
    );
    const view = ctx.view(list, {
      read: () => river.rooms(),
      looks: { empty: "No River rooms yet. Add one with its identity, and you no longer have to back it up by hand." },
      draw: rs => h("div", { className: "river-list" }, ...rs.map(one)),
    });
    const off = river.onChange(() => view.refresh());
    ctx.background("river-page: the rooms looked at", river.look());
    return { close: () => (off(), view.stop()) };
  }
  return { show };
}
