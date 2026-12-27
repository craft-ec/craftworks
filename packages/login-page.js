// LOGIN PAGE, a component: what stands in a page's place for a visitor where only someone logged in has something to see
// — their documents, a private space — said on the page itself, with Log in and Create an account beside it. Never the
// dialog by itself: that opens when it is asked for (owner 12-27: "the popup for login is obstructive … Login only to
// post / upload"). Logged in, the page starts again at the same address.
// Mounted by the loader: a page whose access is "login", and an answer that being logged in could change (`ctx.refusal`).
export async function mount(ctx, el) {
  const [login, theme] = await Promise.all(["login", "theme"].map(n => ctx.require(n)));
  const { h } = theme;
  const why = ctx.refusal;
  ctx.refusal = null;
  const app = ctx.apps.find(a => a.route === ctx.route);
  const inSpace = ctx.space && ctx.space !== "discover";
  // What is kept there, in the app's own words ("Your documents" → "your documents").
  const what = { "/chat": "your messages", "/contact": "your contacts", "/store": "the App Store", "/usage": "your usage" }[ctx.route] ?? (app?.yours ? app.yours.replace(/^Y/, "y") : app ? `your ${app.name.toLowerCase()}` : "this page");
  const text = why ?? (inSpace ? `${app?.name ?? "This page"} in a space is for its members. If you are one, log in to open it.` : /^u\//.test(ctx.sub ?? "") ? `Log in to see what this person shares with you in ${app?.name ?? "this app"}.` : `Log in to open ${what}.`);
  // WHERE A VISITOR CAN GO INSTEAD: the space's own page, or the app's public side.
  const pub = (app?.views ?? []).includes("public");
  const other = inSpace
    ? !ctx.route.startsWith("/space") && { href: `#/spaces/${ctx.space}`, textContent: "About this space" }
    : pub && { href: `#/discover${app.route}`, textContent: { "/chat": "Find spaces to chat in", "/contact": "See people who can be found" }[app.route] ?? `See public ${app.name}` };
  el.replaceChildren(
    h("style", { textContent: `@layer components {
      .cw-login-page { display: grid; justify-items: center; align-content: center; gap: var(--cw-space-3); min-height: min(60vh, 460px); padding: var(--cw-space-5) var(--cw-gutter); text-align: center; }
      .cw-login-page h1 { margin: 0; font-size: var(--cw-text-xl); max-width: 26ch; line-height: 1.3; }
      .cw-login-page p { margin: 0; color: var(--cw-muted); max-width: 46ch; }
    }` }),
    h("div", { className: "cw-login-page" },
      app ? theme.appIcon(app, 56) : null,
      h("h1", { textContent: text }),
      !why && !inSpace && app?.about ? h("p", { textContent: app.about }) : null,
      login.buttons(),
      other ? h("a", other) : null),
  );
}
