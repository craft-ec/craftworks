// HOME: public and private in one page.
// - PUBLIC (nobody logged in): the same desktop, each app opening its public side, under a welcome with Log in / Create an account.
// - PRIVATE (logged in): the DESKTOP: the site's apps as icons; the ones this account pinned are in the dock. Pins are the
//   account's (the `edge` capability's pins, made by dragging: `pin-drag`), so they are the same on every node of the account.
// - A PERSON's HOME (`#/u/<did>`: someone else's personal space, from the spaces panel): their name, what you can do
//   with them (the one `person` menu), and their apps that show someone's space (the manifest's `person` view).
// It asks auth quietly (`check`, never a dialog) which view to show, and switches when someone logs in or out.
export async function mount(ctx, el) {
  const [auth, login] = await Promise.all([ctx.require("auth"), ctx.require("login")]);

  // A VISITOR's Home (nobody logged in): THE SAME DESK as anyone's (owner 12-27: "the home when logout need to be change
  // the same as logged in layout with login / register because current logged out home can't navigate to public pages of
  // each app"), under a few words on what this is. Each app opens its public side; one that has none says so itself
  // (`login-page`).
  const visitor = async () => {
    el.innerHTML = `
      <style>@layer apps {
        .welcome { max-width: 1040px; margin-inline: auto; padding: var(--cw-space-5) var(--cw-gutter) 0; display: grid; gap: var(--cw-space-2); }
        .welcome h1 { margin: 0; font-size: clamp(1.7rem, 5vw, 2.4rem); line-height: 1.08; letter-spacing: -.03em; }
        .welcome .lead { margin: 0; color: var(--cw-muted); max-width: 64ch; }
        /* (On a computer both buttons are in the top bar already.) */
        @media (min-width: 641px) { .welcome .login-go { display: none !important; } }
        .how { max-width: 1040px; margin-inline: auto; padding: 0 var(--cw-gutter) var(--cw-space-5); color: var(--cw-muted); font-size: var(--cw-text-sm); }
        .how h3 { margin: 0 0 var(--cw-space-2); font-size: 1rem; color: var(--cw-fg); }
        .how ul { margin: 0; padding-left: 1.2em; display: grid; gap: var(--cw-space-1); }
      }</style>
      <div class="welcome">
        <h1>Your apps, on nobody's server.</h1>
        <p class="lead">Craftworks is chat, mail, documents, videos and more on the Freenet network itself: no server in between, no company holding your data. Open any app to look around. You need an account only to post, upload or keep something of your own.</p>
      </div>
      <div class="desk"></div>
      <section class="how">
        <h3>How it works</h3>
        <ul>
          <li>Your account is yours: twelve recovery words make it, and bring it back on any machine.</li>
          <li>Your data is sealed for your account and kept on Freenet, on whichever of your nodes you use.</li>
          <li>Every part of this app is fetched from Freenet and checked by its hash before it runs.</li>
        </ul>
        <p><a href="#/about">About Craftworks</a>: who makes it, and its source code.</p>
      </section>`;
    el.querySelector(".welcome").append(login.buttons());
    const icons = await ctx.require("app-icons");
    icons.desk(el.querySelector(".desk"), {
      items: () => ctx.apps.filter(a => (a.views ?? ["personal"]).includes("personal")).map(a => ({ app: a, href: ctx.entryOf(a, { guest: true }) })),
      pinKey: a => `app:${a.route}`,
    });
  };

  // THE FIRST STEPS, over the apps of someone who is in no space yet (the audit, 12-27: a new account met 24 icons and
  // nothing to begin with): a name if none was chosen, a space to join or to make, a first post. Each goes once it is
  // done; all of them once they are in a space, or put away (`edge.prefs` "stepsDone").
  const firstSteps = async host => {
    const [{ h, icon }, space, edge, directory, items, kinds] = await Promise.all(["theme", "space", "edge", "directory", "items", "kinds"].map(n => ctx.require(n)));
    const prefs = await edge.prefs();
    const me = await space.account();
    if (!me) return;
    const none = () => document.createTextNode("");
    const view = ctx.view(host, {
      // (Decided reads only: an old account on a new device has its spaces still arriving, and is not new. Not read:
      // nothing is shown, until the next change is.)
      read: () => ctx.optional("home: first steps read", async () => {
        if (prefs.get("stepsDone") || (await space.mine.strict()).some(s => s.kind === "server")) return [];
        const [name, posts] = await Promise.all([directory.handle(me.id), items.list.strict({ person: me.id }, "new", kinds.all().filter(k => !["channel", "folder", "delegation", "request", "comment"].includes(k)), { window: "all" })]);
        return [
          !name && { pic: "person", name: "Choose your name", note: "What people see beside what you write.", href: "#/settings" },
          { pic: "search", name: "Join a space", note: "Look through the open ones.", href: "#/discover/chat", also: { href: "#/spaces", textContent: "I have an invite code" } },
          { pic: "spaces", name: "Make a space", note: "For a club, a team or a family.", href: "#/spaces" },
          !posts.length && { pic: "edit", name: "Write a post", note: "On your own board, for anyone or only for you.", href: "#/board/submit" },
        ].filter(Boolean);
      }, () => []),
      draw: steps => h("section", { className: "steps" },
        h("style", { textContent: `@layer apps {
          .steps { max-width: 1040px; margin-inline: auto; padding: var(--cw-space-5) var(--cw-gutter) 0; }
          .steps header { display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--cw-space-3); }
          .steps h2 { margin: 0; font-size: var(--cw-text-lg); }
          .steps ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: var(--cw-space-3); }
          .steps li { position: relative; display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 2px var(--cw-space-3); align-content: start; background: var(--cw-chrome); border-radius: var(--cw-radius); padding: var(--cw-space-4); }
          .steps li:hover { background: var(--cw-hover); }
          .steps li > .cw-i { width: 22px; height: 22px; color: var(--cw-accent); grid-row: 1; }
          .steps li > :not(.cw-i) { grid-column: 2; }
          .steps li .to { color: inherit; font-weight: 600; text-decoration: none; }
          .steps li .to::after { content: ""; position: absolute; inset: 0; border-radius: inherit; }
          .steps li p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
          .steps li .also { position: relative; z-index: 1; justify-self: start; font-size: var(--cw-text-sm); padding-block: 4px; }
        }` }),
        h("header", {}, h("h2", { textContent: "First steps" }),
          h("button", { type: "button", className: "cw-flat", title: "Hide the first steps", ariaLabel: "Hide the first steps", onclick: () => ctx.background("home: steps hidden", prefs.set("stepsDone", true).then(() => view.refresh())) }, icon("close"))),
        h("ul", {}, ...steps.map(x => h("li", {}, icon(x.pic), h("a", { className: "to", href: x.href, textContent: x.name }), h("p", { textContent: x.note }), x.also ? h("a", { className: "also", ...x.also }) : null)))),
      looks: { empty: none, loading: none, notRead: none, failed: none },
    });
    addEventListener("craftworks:named", () => view.refresh(), { signal: ctx.signal });
  };

  const desktop = async () => {
    el.innerHTML = `
      <style>@layer apps {
        .cw-lost { max-width: 1040px; margin: var(--cw-space-4) auto 0; padding: 0 var(--cw-gutter); color: var(--cw-muted); }
        .space-pins { max-width: 1040px; margin-inline: auto; padding: 0 var(--cw-gutter) var(--cw-space-5); }
        .space-pins h3 { font-size: var(--cw-text-sm); color: var(--cw-muted); }
      }</style>
      <div class="first"></div><div class="desk"></div><section class="space-pins" hidden></section>`;
    ctx.background("home: first steps", firstSteps(el.querySelector(".first")));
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
    const who = (await ctx.require("where")).personOf();
    if (who && who !== s?.did) return personHome(who); // (a visitor too: a person's page is public)
    await (s ? desktop() : visitor());
    // AN ADDRESS NO PAGE HAS opens Home (the loader's rule): said, never as if it had been asked for.
    if (ctx.sub && !who) el.querySelector(".desk").before(Object.assign(document.createElement("p"), { className: "cw-lost", role: "status", textContent: "There is no page at that address, so this is Home. The link may be old or incomplete." }));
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
