// ABOUT CRAFTWORKS, a page (`#/about`), open to anyone: what this is, who makes it, which version runs, where its source
// is; how to give to it; and whose work it is built with (`#/about/licences`: every licence, in full, as it is shipped —
// THIRD-PARTY-LICENSES.txt, by tools/licences.mjs). UI only: it reads nothing of anyone's.
//
// GIVING BRINGS NOTHING (owner 12-27: VIP by donation is for much later) and is asked for here alone.
const SOURCE = "https://github.com/craft-ec/craftworks";
// WHERE GIFTS GO, onlyabrak's own (12-28). One wrong character loses someone's money: tools/donation-check.mjs, in the
// build, knows each by its hash and refuses any other, here and in README.md.
const GIVE = [
  ["Bitcoin", "bc1qsptxhanlx87tyawy0u5f9hlmtd5j6nc7v7qmd4"],
  ["Ethereum", "0x16d9EABa25b2FA66dD8D851dc73DAfb06C8aB4fB"],
  ["Solana", "3UUSUUyCfjvF7DRrbRRwRddRWrAVhvT79wwmGhqiDuNK"],
];
const BUILT_WITH = [
  ["Freenet", "The network everything here is kept on and sent over. Its library, freenet-stdlib, is in the app under LGPL-3.0.", "AGPL-3.0", "https://github.com/freenet/freenet-core"],
  ["River", "Freenet's group chat: the River rooms in Chat.", "LGPL-3.0", "https://github.com/freenet/river"],
  ["Keyhive and BeeKEM", "How a space's members share its keys.", "Apache-2.0", "https://github.com/inkandswitch/keyhive"],
  ["Automerge", "Writing the same document together.", "MIT", "https://github.com/automerge/automerge"],
  ["PDF.js", "Reading PDF books.", "Apache-2.0", "https://github.com/mozilla/pdf.js"],
  ["mp4box.js", "Playing a video while it arrives.", "BSD-3-Clause", "https://github.com/gpac/mp4box.js"],
  ["Mediabunny", "Preparing a video for upload.", "MPL-2.0", "https://github.com/Vanilagy/mediabunny"],
];

export async function mount(ctx, el) {
  const theme = await ctx.require("theme");
  const { h, icon } = theme;
  const style = h("style", { textContent: `@layer apps {
    .about { padding: var(--cw-space-4) var(--cw-gutter) var(--cw-space-5); display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-5); max-width: 760px; margin-inline: auto; }
    .about section { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-2); }
    .about :is(h2, p) { margin: 0; }
    .about .lead { font-size: 1.0625rem; max-width: 60ch; }
    .about .note { color: var(--cw-muted); font-size: var(--cw-text-sm); max-width: 70ch; }
    .about .facts { display: flex; flex-wrap: wrap; gap: 4px var(--cw-space-4); color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .about .facts code { font-family: var(--cw-font-mono); }
    .about .links { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); padding-top: var(--cw-space-2); }
    .about .give { list-style: none; margin: 0; padding: 0; }
    .about .give li { display: grid; grid-template-columns: 6rem minmax(0, 1fr) auto; gap: 4px var(--cw-space-3); align-items: center; padding: 12px 0; border-bottom: 1px solid var(--cw-line); }
    .about .give code { font-family: var(--cw-font-mono); font-size: var(--cw-text-sm); overflow-wrap: anywhere; user-select: all; }
    .about .with { list-style: none; margin: 0; padding: 0; }
    .about .with li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 1px var(--cw-space-4); align-items: baseline; padding: 10px 0; border-bottom: 1px solid var(--cw-line); }
    .about .with a { justify-self: start; color: inherit; font-weight: 600; }
    .about .with span { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .about pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--cw-font-mono); font-size: var(--cw-text-xs); line-height: 1.55; }
    @media (max-width: 640px) { .about .give li { grid-template-columns: minmax(0, 1fr) auto; } .about .give code { grid-column: 1 / -1; grid-row: 2; } }
  }` });
  const page = h("div", { className: "about" });
  el.replaceChildren(style, page);
  const out = (href, props, ...kids) => h("a", { href, target: "_blank", rel: "noopener noreferrer", ...props }, ...kids);

  if (ctx.sub === "licences") {
    const text = h("div");
    page.append(theme.back("#/about", "About Craftworks"), theme.head("Licences", { sub: "Everything Craftworks is built with, and the licence of each." }), text);
    ctx.view(text, {
      read: async () => new TextDecoder().decode(await ctx.require("licences")),
      draw: t => h("pre", { textContent: t }),
      looks: { loading: "Getting the licences…", failed: "Could not get the licences" },
    });
    return;
  }

  const report = h("button", { type: "button", className: "cw-btn", textContent: "Report a problem", onclick: () => ctx.background("about: report", ctx.require("report").then(r => r.open({ from: "menu" }))) });
  const gift = ([coin, address]) => {
    const copy = h("button", { type: "button", className: "cw-btn", textContent: "Copy", ariaLabel: `Copy the ${coin} address`, onclick: () => theme.copy(address).then(() => (copy.textContent = "Copied ✓"), e => (copy.textContent = ctx.say(e))) });
    return h("li", {}, h("b", { textContent: coin }), h("code", { textContent: address }), copy);
  };
  page.append(
    h("section", {},
      theme.head("About Craftworks"),
      h("p", { className: "lead", textContent: "Chat, mail, documents, videos and more, on the Freenet network itself: no server in between, and no company holding your data." }),
      h("p", { className: "facts" }, h("span", { textContent: "Made by onlyabrak" }), ctx.siteV ? h("span", {}, "Version ", h("code", { textContent: ctx.siteV })) : null),
      h("div", { className: "links" },
        out(SOURCE, { className: "cw-btn" }, icon("code"), "Source code on GitHub"),
        out(theme.RELY_ON, { className: "cw-btn" }, icon("shield"), "Privacy and reliability"),
        report)),
    h("section", {},
      h("h2", { textContent: "Support Craftworks" }),
      h("p", { textContent: "Craftworks is free. If you want to help pay for the work on it, you can send a donation. It unlocks nothing: everyone gets the same app." }),
      h("ul", { className: "give" }, ...GIVE.map(gift)),
      h("p", { className: "note", textContent: "Send only on the network named beside the address, and compare the address after you paste it. A payment cannot be taken back, and anyone can see it on that network." })),
    h("section", {},
      h("h2", { textContent: "Built with" }),
      h("p", { textContent: "Craftworks stands on the work of other open source projects. Thank you to the people behind them." }),
      h("ul", { className: "with" }, ...BUILT_WITH.map(([name, what, licence, href]) => h("li", {}, out(href, {}, name), h("span", { textContent: licence }), h("span", { textContent: what })))),
      h("p", { className: "note" }, "Craftworks' own code is under MIT or Apache-2.0, at your choice; its River part is under LGPL-3.0. ", h("a", { href: "#/about/licences", textContent: "All licences" }))),
  );
}
