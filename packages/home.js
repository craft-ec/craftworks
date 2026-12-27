// HOME: public and private in one page.
// - PUBLIC (nobody logged in): a welcome, and Log in / Register, which open auth's dialog.
// - PRIVATE (logged in): the DESKTOP: the site's apps as icons; the ones this account pinned are in the dock. Pins are the
//   account's (the `edge` capability's pins, made by dragging: `pin-drag`), so they are the same on every node of the account.
// - A PERSON's HOME (`#/u/<did>`: someone else's personal space, from the spaces panel): their name, what you can do
//   with them (the one `person` menu), and their apps that show someone's space (the manifest's `person` view).
// It asks auth quietly (`check`, never a dialog) which view to show, and switches when someone logs in or out.
export async function mount(ctx, el) {
  const [auth, login, theme] = await Promise.all([ctx.require("auth"), ctx.require("login"), ctx.require("theme")]);

  // The WELCOME: what Craftworks is, for someone who has not logged in (or never has).
  const publicView = () => {
    el.innerHTML = `
      <style>@layer apps {
        .welcome { display: grid; gap: calc(var(--cw-space-5) * 1.5); padding: calc(var(--cw-space-5) * 2) var(--cw-gutter); max-width: 1040px; margin-inline: auto; box-sizing: border-box; }
        .welcome .hero { display: grid; gap: var(--cw-space-2); }
        .welcome h1 { margin: 0; font-size: clamp(2.2rem, 7vw, 3.6rem); line-height: 1.02; letter-spacing: -.035em; max-width: 14ch; }
        .welcome .lead { margin: 0; font-size: var(--cw-text-lg); color: var(--cw-muted); max-width: 56ch; }
        .welcome .go { display: flex; gap: var(--cw-space-2); flex-wrap: wrap; margin-top: var(--cw-space-2); }
        .welcome .go button { padding: 10px 18px; font-weight: 600; }
        .welcome .apps { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: var(--cw-space-4) var(--cw-space-5); }
        .welcome .app { display: grid; grid-template-columns: auto 1fr; gap: 0 var(--cw-space-3); align-items: start; }
        .welcome .app > span { grid-row: span 2; }
        .welcome .app p, .welcome li { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
        .welcome h3 { margin: 0 0 var(--cw-space-2); font-size: 1rem; }
        .welcome ul { margin: 0; padding-left: 1.2em; display: grid; gap: var(--cw-space-1); }
      }</style>
      <div class="welcome">
        <div class="hero">
          <h1>Your apps, on nobody's server.</h1>
          <p class="lead">Craftworks is chat, mail, documents, files and more on the Freenet network itself: no server in between, no company holding your data.</p>
          <div class="go"><button type="button" class="main" data-tab="register">Create an account</button>
            <button type="button" data-tab="login">Log in</button></div>
        </div>
        <div>
          <h3>What is here</h3>
          <div class="apps"></div>
        </div>
        <div>
          <h3>How it works</h3>
          <ul>
            <li>Your account is yours: twelve recovery words make it, and bring it back on any machine.</li>
            <li>Your data is sealed for your account and kept on Freenet, on whichever of your nodes you use.</li>
            <li>Every part of this app is fetched from Freenet and checked by its hash before it runs.</li>
            <li>You are shown as <code>name#abc123</code>. Someone new reaches you by your full id (on your Card page), never by a phone number or email.</li>
          </ul>
        </div>
      </div>`;
    // The site's own apps, as its manifest describes them.
    el.querySelector(".apps").replaceChildren(
      ...ctx.apps.map(a => {
        const card = document.createElement("div");
        card.className = "app";
        card.innerHTML = "<b></b><p></p>";
        card.prepend(theme.appIcon(a, 40));
        card.querySelector("b").textContent = a.name;
        card.querySelector("p").textContent = a.about ?? "";
        return card;
      }),
    );
    for (const b of el.querySelectorAll("[data-tab]")) b.onclick = () => login.session({ tab: b.dataset.tab });
  };

  const desktop = async () => {
    el.innerHTML = `
      <style>@layer apps {
        .cw-lost { max-width: 1040px; margin: var(--cw-space-4) auto 0; padding: 0 var(--cw-gutter); color: var(--cw-muted); }
        .space-pins { max-width: 1040px; margin-inline: auto; padding: 0 var(--cw-gutter) var(--cw-space-5); }
        .space-pins h3 { font-size: var(--cw-text-sm); color: var(--cw-muted); }
      }</style>
      <div class="desk"></div><section class="space-pins" hidden></section>`;
    // THE DESK (`app-icons`: the same layout as a space's Home): the PERSONAL space's apps (those with a personal view;
    // a shared space's are on its own Home), each with its pill (what is new: `activity`) and pinned as `app:<route>`.
    let activity = null;
    const icons = await ctx.require("app-icons");
    // Only the apps INSTALLED (`installed`: the App Store's; every app until it is removed).
    const installed = await ctx.require("installed");
    // Drawn AT ONCE with every app; the removed ones leave when the list is read (never a blank Home while it is —
    // 10-13: the desk waited for the installed list, up to its table's long read).
    let have = new Set(ctx.apps.map(a => a.route));
    ctx.background("home: installed.list", installed.list().then(l => ((have = new Set(l.map(a => a.route))), desk.redraw())));
    const personal = () => ctx.apps.filter(a => (a.views ?? ["personal"]).includes("personal") && have.has(a.route));
    const desk = icons.desk(el.querySelector(".desk"), {
      items: () => personal().map(a => ({ app: a, href: ctx.entryOf(a), count: a.counts && activity ? activity.total(a.counts) : 0 })),
      pinKey: a => `app:${a.route}`,
    });
    addEventListener("craftworks:installed", async () => ((have = new Set((await installed.list()).map(a => a.route))), desk.redraw()), { signal: ctx.signal });
    // PINNED IN A SPACE (the spaces' own Homes, which kept these pins — `app:/s/<space>/<route>` — went with the
    // desktop; audit 10-13): each still opens that app in that space.
    // A VIEW (`ctx.view`): read, drawn, drawn again when the pins or the spaces change.
    const [edge, space] = await Promise.all([ctx.require("edge"), ctx.require("space")]);
    const box = el.querySelector(".space-pins");
    box.hidden = false;
    ctx.view(box, {
      read: async () => {
        const pins = await edge.pins();
        const list = [...(pins.refs?.("app:/s/") ?? [])].map(k => /^app:\/s\/([0-9a-f]{64})(\/[^/]+)/.exec(k)).filter(Boolean);
        if (!list.length) return [];
        const mine = await space.mine();
        return list.map(([, id, route]) => {
          const app = ctx.apps.find(x => x.route === route);
          const sp = mine.find(x => x.id === id);
          return { href: `#/s/${id}${route}`, text: `${app?.name ?? route.slice(1)} · ${sp ? space.shown(sp) : `a space #${id.slice(0, 6)}`}` };
        });
      },
      draw: list => {
        const ul = document.createElement("ul");
        for (const x of list) ul.append(Object.assign(document.createElement("li")).appendChild(Object.assign(document.createElement("a"), { href: x.href, textContent: x.text })).parentNode);
        const wrap = document.createElement("div");
        wrap.append(Object.assign(document.createElement("h3"), { textContent: "Pinned in your spaces" }), ul);
        return wrap;
      },
      // (None pinned in a space: nothing shown — not a line saying so.)
      looks: { empty: () => document.createTextNode(""), loading: () => document.createTextNode(""), failed: () => document.createTextNode("") },
    });
    // What is new in each app: its badge, kept current.
    ctx.background("home: ctx.require", ctx.require("activity").then(a => {
      activity = a;
      a.onChange(desk.redraw);
      desk.redraw();
    }));
  };

  // A PERSON's Home: theirs, seen from outside.
  // Who they are, Follow and Message, then WHAT THEY POSTED, newest first, and the apps they have something in. (Drawn
  // for a visitor too: Follow and Message ask for the login first.)
  const personHome = async did => {
    const [directory, person, icons, items, kinds, cards, press, edge, space, theme] = await Promise.all(["directory", "person", "app-icons", "items", "kinds", "cards", "blog-press", "edge", "space", "theme"].map(n => ctx.require(n)));
    const { h } = theme;
    el.innerHTML = `
      <style>@layer apps {
        .them { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-5); max-width: 1040px; margin-inline: auto; padding: var(--cw-space-5) var(--cw-gutter); }
        .them .top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-4); }
        .them .words { flex: 1 1 240px; min-width: 0; display: grid; gap: var(--cw-space-1); }
        .them h1 { margin: 0; overflow-wrap: anywhere; }
        .them .acts { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); }
        .them h2 { margin: 0 0 var(--cw-space-3); font-size: var(--cw-text-lg); }
        .them .wall { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: var(--cw-space-4); align-items: start; }
        .them .said { margin: 0; color: var(--cw-danger); font-size: var(--cw-text-sm); }
        .them .said:empty { display: none; }
      }</style>`;
    const said = h("p", { className: "said", role: "alert" });
    const title = h("h1", {}, ...theme.named(directory.shown(did)));
    ctx.background("home: directory.handle", directory.handle(did).then(n => title.replaceChildren(...theme.named(directory.shown(did, n)))));
    // Someone logged in, or the login asked for: null while there is nobody.
    const someone = async () => (await space.account()) ?? ((await login.session()) ? space.account() : null);
    const follow = h("button", { type: "button", className: "cw-btn primary", textContent: "Follow" });
    const message = h("button", { type: "button", className: "cw-btn", textContent: "Message" });
    const more = h("button", { type: "button", className: "cw-btn", textContent: "More", onclick: async e => {
      const at = e.currentTarget;
      if (await someone()) person.open(at, did);
    } });
    const does = (button, run) => (button.onclick = async () => {
      button.disabled = true;
      said.textContent = "";
      try {
        if (await someone()) await run();
      } catch (e) {
        said.textContent = ctx.say(e);
      }
      button.disabled = false;
    });
    does(message, () => person.message(did));
    does(follow, async () => {
      const people = await edge.people();
      await people.set("follow", did, !people.is("follow", did));
      await drawFollow();
    });
    const drawFollow = async () => {
      const on = (await space.account()) ? (await edge.people()).is("follow", did) : false;
      follow.textContent = on ? "Following ✓" : "Follow";
      follow.classList.toggle("primary", !on);
    };
    ctx.background("home: follow", drawFollow());
    const has = h("section");
    const latest = h("section");
    el.append(h("div", { className: "them" },
      h("header", { className: "top" }, directory.faceEl(did, 88), h("div", { className: "words" }, title, person.standing(did)), h("div", { className: "acts" }, follow, message, more)),
      said, has, latest));
    // (One read for both: their public posts of every kind, and what they share with this person.)
    const SHOWN = 12;
    const none = new Set(["channel", "folder", "delegation", "request", "comment"]);
    ctx.view(latest, {
      read: () => items.feed.strict({ person: did }, { kinds: kinds.all().filter(k => !none.has(k)), sort: "new", window: "all" }),
      draw: list => {
        const holds = new Set(list.map(it => items.appOf(it.kind)));
        if (list.some(it => press.isArticle(it))) holds.add("blog");
        const grid = h("div");
        icons.grid(grid, ctx.apps.filter(a => (a.views ?? []).includes("person") && holds.has(a.route.slice(1))).map(a => ({ app: a, href: `#${a.route}/u/${did}` })));
        has.replaceChildren(h("h2", { textContent: "Look in" }), grid);
        return h("div", {}, h("h2", { textContent: "Latest" }), h("div", { className: "wall" }, ...list.slice(0, SHOWN).map(it => cards.card(it, { by: false, tile: true }))));
      },
      looks: { empty: () => (has.replaceChildren(), theme.state("Nothing here that you can see yet.")), loading: () => theme.loading("Reading what they posted…"), failed: "Could not read what they posted" },
    });
  };
  const show = async s => {
    if (!s) return publicView();
    const who = (await ctx.require("where")).personOf();
    if (who && who !== s.did) return personHome(who);
    await desktop();
    // AN ADDRESS NO PAGE HAS opens Home (the loader's rule): said, never as if it had been asked for.
    if (ctx.sub && !who) el.querySelector(".desk").before(Object.assign(document.createElement("p"), { className: "cw-lost", role: "status", textContent: "There is no page at that address, so this is your Home. The link may be old or incomplete." }));
  };
  // Home again at another address (yours ↔ a person's): drawn for it.
  let drawnFor = ctx.sub ?? "";
  const onRoute = () => {
    if (!el.isConnected) return removeEventListener("craftworks:route", onRoute);
    if (ctx.route !== "/" || (ctx.sub ?? "") === drawnFor) return;
    drawnFor = ctx.sub ?? "";
    ctx.background("home: auth.check", auth.check().then(show));
  };
  addEventListener("craftworks:route", onRoute);
  const onAuth = e => (el.isConnected ? show(e.detail) : removeEventListener("craftworks:auth", onAuth));
  addEventListener("craftworks:auth", onAuth);
  await show(await auth.check());
}
