// A SPACE opened by itself (`#/s/<id>`: its name in search, on a card, in your list, after joining): its CONTENT, in the
// app people start in there — Chat, else the first of its apps that is on. No app on, or not in it: the Space app's page
// (`#/spaces/<id>`: its settings, or what joining needs). This page only sends there (owner 10-13: never a second Home).
const FIRST = ["chat", "board", "blog", "wiki"];
export async function mount(ctx) {
  const id = ctx.space;
  if (!id || id === "discover") return location.replace("#/");
  const app = await ctx.optional("space-home: its apps", async () => {
    const [space, roles] = await Promise.all(["space", "roles"].map(n => ctx.require(n)));
    const sp = (await space.mine.strict()).find(s => s.id === id && s.kind === "server");
    if (!sp) return null;
    const r = await roles.of.strict(sp);
    await r.settled;
    const on = r.apps().filter(a => ctx.apps.some(x => x.route === `/${a}` && (x.views ?? []).includes("shared")));
    return FIRST.find(a => on.includes(a)) ?? on[0] ?? null;
  }, () => null);
  if (ctx.route !== "/space" || ctx.space !== id) return; // (left meanwhile)
  location.replace(app ? `#/s/${id}/${app}` : `#/spaces/${id}`);
}
