// THE MODERATORS' MENU, a component: the side panel of their two pages, Moderation (`moderation-page`) and Statistics
// (`statistics-page`), one list for both. Shown only by a page that has asked who is one (`moderators.am`).
//
//   (await ctx.require("moderation-menu")).show(tab, { waiting })     // "open" | "decided" | "moderators" | "statistics"
export async function start(ctx) {
  const where = await ctx.require("where");
  const ENTRIES = [
    ["open", "To decide", "inbox", "#/moderation"],
    ["decided", "Decided", "check", "#/moderation/decided"],
    ["moderators", "Moderators", "people", "#/moderation/moderators"],
    ["statistics", "Statistics", "chart", "#/statistics"],
  ];
  const show = (tab, { waiting = null } = {}) =>
    where.menu(ENTRIES.map(([id, label, icon, href]) => ({ label: id === "open" && waiting ? `${label} (${waiting})` : label, icon, href, on: tab === id })), tab === "statistics" ? "/statistics" : "/moderation");
  return { show };
}
