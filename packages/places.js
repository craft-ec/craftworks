// PLACES, a service (ARCHITECTURE §1, "The desktop"): WHERE an app can be — You (your personal space, where it has a
// personal view), each of your spaces that enables what the app needs (`roles.apps()`), and Home (where it has a
// public view) — kept here, once, and drawn once: the SIDE PANEL, every app's one navigation.
//
//   const places = await ctx.require("places");
//   await places.list("/chat")          // [{ id, label, href, on, count }]
//   places.side(host)                   // the side panel for the app open, kept current
export async function start(ctx) {
  const [space, roles] = await Promise.all([ctx.require("space"), ctx.require("roles")]);
  const activity = await ctx.optional("places: ctx.require", ctx.require("activity"), () => null);
  const mute = await ctx.require("mute");
  const appOf = route => (ctx.apps ?? []).find(a => a.route === route);

  // (`now`: for the panel, drawn while it grows — the spaces known so far, and of those the ones whose rules are read
  // (`rulesRead`); `arriving`: more may come, and `now` is called when it has. 01-02, live v531: the panel, and so every
  // app's way to its conversations and spaces, waited for every device's list and then for each space's rules in turn.)
  const rulesRead = new Map(); // space id → its roles here
  const reading = new Set();
  const readRules = (sp, then) => {
    if (reading.has(sp.id)) return;
    reading.add(sp.id);
    ctx.background("places: a space's rules", roles.of(sp).then(r => {
      const first = !rulesRead.has(sp.id);
      (rulesRead.set(sp.id, r), reading.delete(sp.id));
      if (first || r) then();
    }));
  };
  // (THE WHOLE LIST: nothing else says so where no space was missing.)
  let whole = null;
  const onWhole = then => (whole ??= space.mine().then(l => ((whole = null), l.complete !== false && then())));
  async function list(route = ctx.route, { now = null } = {}) {
    // SETTINGS and the Space app: every space of yours, each to its own settings.
    if (route === "/settings" || route === "/spaces") {
      const open = route === "/spaces" ? (ctx.sub ?? "").split("/")[0] : "";
      return !(await space.account()) ? [] : (await space.mine({ here: !!now })).filter(s => s.kind === "server" && !space.isGroup(s)).map(sp => ({ id: sp.id, label: space.shown(sp), href: `#/spaces/${sp.id}`, on: open === sp.id, count: 0 }));
    }
    const app = appOf(route);
    if (!app) return [];
    const key = app.route.slice(1);
    const views = app.views ?? [];
    const out = Object.assign([], { arriving: false });
    if (views.includes("personal")) out.push({ id: "", label: "You", short: "Me", href: `#${app.route}`, on: !ctx.space });
    if (views.includes("shared") && (await space.account())) {
      // (A GROUP — a circle, an audience, a shared item's: `space.isGroup` — is never a space of the panel.)
      const mine = await space.mine({ here: !!now });
      out.arriving = !!now && mine.complete === false;
      if (out.arriving) ctx.background("places: the whole list", onWhole(now));
      for (const sp of mine.filter(s => s.kind === "server" && !space.isGroup(s))) {
        const r = now ? rulesRead.get(sp.id) : await roles.of(sp);
        if (now && !rulesRead.has(sp.id)) (out.arriving = true);
        if (now && !r) readRules(sp, now); // (one that could not be read: again, whenever the panel is drawn)
        // (The open one is there whatever is read of it: it is open.)
        if (!(now && !r && ctx.space === sp.id) && !r?.apps().includes(key)) continue;
        out.push({ id: sp.id, label: space.shown(sp), short: space.shown(sp), href: `#/s/${sp.id}${app.route}`, on: ctx.space === sp.id, count: activity && ["chat", "board"].includes(key) ? activity.of(sp.id, key) : 0 });
      }
    }
    if (views.includes("public")) out.push({ id: "discover", label: "Everyone", short: "🌐", href: `#/discover${app.route}`, on: ctx.space === "discover" });
    return out;
  }

  const theme = await ctx.require("theme");
  const { h, named, icon, face } = theme;

  // THE SIDE PANEL — THE APP's ONE NAVIGATION (owner 10-15: "remove the top navigation and maintain only side
  // navigation and load discover by default. also separate the spaces with you/discover into its own section. show join /
  // follow"). Three sections, a VIEW (`ctx.view`: drawn when read, again when the app's entries, its places or the
  // spaces change):
  // THE SAME IN EVERY APP (onlyabrak 12-24: "rework on the sidebar navigation so that it is consistent across"):
  //   EVERYONE (the public items; "Home" is the desktop alone); YOU — what is yours in this app; SPACES — each of yours that has the app, the open one with its own lines
  //   beneath it (channels, Delegation …, its Settings last), then Find spaces and Join or make one; at the foot, your Settings (a guest: Log in).
  // An app gives only its lines (`ctx.actions`, through `where`): { label, href | run, on, icon, count, role, section, menu, muted }.
  //   role: "home" | "find" (public spaces to join) | "you" (default) | "here" (the open space's) | "add" (makes a line of the panel:
  //     a conversation, a channel) | "foot" | "create" (making an item is the page's own button: not drawn here)
  //   section: the heading of a section of their own, after You, for the lines that name it (Chat's River rooms)
  //   menu: lines beneath it, shown while it or one of them is open     who: a person's id, for their face and name
  const ICONS = { home: "globe", find: "search", Following: "follow", Friends: "people", Saved: "bookmark", Shared: "shared", Archive: "archive", Sent: "send", Inbox: "inbox", Manage: "list", Settings: "settings", Delegation: "reply", Graph: "shared" };
  function side(host) {
    host.classList.add("cw-side");
    const entry = a => ({ label: a.label, href: a.href ?? null, on: !!a.on, role: a.role ?? (a.end ? "create" : "you"), icon: a.icon ?? null, who: a.who ?? null, face: a.face ?? null, count: a.count ?? 0, section: a.section ?? null, muted: !!a.muted, menu: a.menu ? a.menu.map(entry) : null });
    let runs = new Map(); // label → the line's own run (one that is not a link)
    const v = ctx.view(host, {
      read: async () => {
        const ps = await list(ctx.route, { now: () => host.isConnected && v.refresh() });
        const acts = ctx.actions?.[ctx.route] ?? [];
        runs = new Map(acts.filter(a => a.run && !a.href).map(a => [a.label, a.run]));
        const own = acts.map(entry);
        const me = await space.account();
        // (Chat's public side is its Find spaces: its Home is your messages.)
        const finds = appOf(ctx.route)?.entry === "personal";
        const app = own.some(a => a.role !== "here" && a.role !== "foot") ? own : [...ps.filter(p => (p.id === "" && me) || p.id === "discover").map(p => entry(p.id !== "discover" ? { label: p.label, href: p.href, on: p.on } : finds ? { label: "Find spaces", href: p.href, on: p.on, role: "find" } : { label: "Everyone", href: p.href, on: p.on, role: "home" })), ...own];
        const of = (...roles) => app.filter(a => roles.includes(a.role));
        const inIt = ps.filter(p => p.id && p.id !== "discover").map(p => ({ label: p.label, id: p.id, href: p.href, on: p.on, count: p.count ?? 0, muted: mute.own(p.id) === "none" }));
        const open = inIt.find(p => p.on);
        // THE OPEN SPACE's own lines, then its settings (the Space app's page, at this app's own section where it has one).
        const within = open ? of("here") : [];
        if (open && !ctx.route.startsWith("/spaces")) within.push(entry({ label: "Settings", href: await settingsOf(open.id) }));
        // A SPACE SEEN FROM OUTSIDE (in it nowhere: Discover's, a link): Join / Follow there.
        const here = ctx.space && ctx.space !== "discover" && !open && !ps.arriving ? ctx.space : null;
        if (app.length + inIt.length + (here ? 1 : 0) < 2 && !here) return [];
        // (A VISITOR's foot, the same in every app: Log in.)
        const foot = of("foot").length ? of("foot") : [me ? entry({ label: "Settings", href: "#/settings" }) : entry({ label: "Log in", icon: "person", run: true })];
        if (!me) runs.set("Log in", () => ctx.require("login").then(l => l.enter("login")));
        const shared = ctx.route === "/settings" || ctx.route === "/spaces" || (appOf(ctx.route)?.views ?? []).includes("shared");
        return { shared, main: of("home"), find: of("find"), you: of("you", "add").filter(a => !a.section), own: [...Map.groupBy(app.filter(a => a.section), a => a.section)], spaces: inIt, arriving: ps.arriving, within, here, foot, guest: !me };
      },
      empty: d => Array.isArray(d) && !d.length,
      draw: async ({ shared, main, find, you, own: sectioned, spaces, arriving, within, here, foot, guest }) => {
        const directory = you.some(x => x.who) ? await ctx.require("directory") : null;
        const own = theme.has(ctx.route.slice(1)) ? ctx.route.slice(1) : "file";
        const pic = x => (x.who ? directory.faceEl(x.who, 20) : x.face ? face(x.label, x.face, { size: 20, square: true }) : icon(x.role === "add" ? "plus" : (x.icon ?? ICONS[x.role] ?? ICONS[x.label] ?? own)));
        const line = (x, cls = "") => {
          const a = h(x.href ? "a" : "button", { className: ["line", cls, x.role === "add" ? "add" : "", x.on ? "on" : "", x.count ? "unread" : ""].filter(Boolean).join(" ") },
            h("span", { className: "pic" }, pic(x)), h("span", { className: "what" }, ...(x.who ? [directory.nameEl(x.who, "span")] : x.id ? named(x.label) : [x.label])));
          if (x.href) a.href = x.href;
          else (a.type = "button"), (a.onclick = () => runs.get(x.label)?.());
          if (x.on) a.setAttribute("aria-current", "page");
          if (x.count) a.append(h("span", { className: "cw-badge", textContent: String(x.count) }));
          if (x.muted) a.append(h("span", { className: "quiet", title: "Muted", role: "img", ariaLabel: "Muted" }, icon("mute")));
          return a;
        };
        const lines = xs => h("ul", {}, ...xs.map(x => h("li", {}, line(x.menu?.some(m => m.on) ? { ...x, on: false } : x, x.menu?.some(m => m.on) ? "open" : ""), x.menu && (x.on || x.menu.some(m => m.on)) ? lines(x.menu) : null)));
        const sections = [];
        if (main.length) sections.push(h("section", { ariaLabel: "Main" }, lines(main)));
        if (you.length) sections.push(h("section", { ariaLabel: "You" }, h("h4", { textContent: "You" }), lines(you)));
        for (const [name, xs] of sectioned) sections.push(h("section", { ariaLabel: name }, h("h4", { textContent: name }), lines(xs)));
        if (here) {
          const join = await ctx.optional("places: join", (async () => {
            const items = await ctx.require("items");
            const d = await items.publicSpace(here);
            if (!d) return null;
            const pr = await (await ctx.require("roles")).ofPublic(d);
            await pr.settled;
            const ctl = await (await ctx.require("join-button")).control(d, { open: `#/spaces/${d.id}`, policy: pr.policy("", "join") });
            const it = line({ label: space.shown(d), id: d.id, face: d.id, href: `#/s/${d.id}${ctx.route}`, on: true });
            return h("section", { ariaLabel: "This space" }, h("h4", { textContent: "This space" }), it, h("div", { className: "ctl" }, ctl));
          })(), null);
          if (join) sections.push(join);
        }
        // SPACES: the open one lit itself only where none of its own lines is.
        // (A guest has none, and nothing to make: Find spaces alone.)
        if (guest ? find.length : shared || spaces.length)
          sections.push(h("section", { ariaLabel: "Spaces" }, h("h4", { textContent: "Spaces" }), h("ul", {},
            ...spaces.map(s => {
              const inner = s.on ? within : [];
              return h("li", {}, line({ ...s, face: s.id, on: s.on && !inner.some(x => x.on) }, s.on ? "open" : ""), inner.length ? lines(inner) : null);
            }),
            arriving ? h("li", { className: "ctl" }, theme.loading("Your node has not sent the whole list of your spaces yet…", 1)) : null,
            ...find.map(x => h("li", {}, line(x))),
            guest ? null : h("li", {}, line({ label: "Join or make a space", href: "#/spaces", role: "add" })))));
        if (foot.length) sections.push(h("section", { className: "foot", ariaLabel: "Settings" }, lines(foot)));
        return h("nav", { ariaLabel: "Places" }, ...sections);
      },
      looks: { empty: () => document.createTextNode(""), loading: () => document.createTextNode(""), failed: () => document.createTextNode("") },
    });
    for (const e of ["craftworks:actions", "craftworks:route", "craftworks:address", "craftworks:auth"]) addEventListener(e, () => (host.isConnected ? v.refresh() : null));
    mute.onChange(() => (host.isConnected ? v.refresh() : null));
    return v;
  }
  // A SPACE's SETTINGS, from the app open: its own section there where it has one (`app-settings`), else the first.
  async function settingsOf(id) {
    const key = ctx.route.slice(1);
    const S = await ctx.require("app-settings");
    return S.has(key) ? S.href({ id }, key) : `#/spaces/${id}`;
  }

  return { list, side };
}
