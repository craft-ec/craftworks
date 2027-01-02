// ABOUT CRAFTWORKS, a page (`#/about`), open to anyone: what this is, who makes it, which version runs, where its source
// is; how to give to it; and whose work it is built with (`#/about/licences`: every licence, in full, as it is shipped —
// THIRD-PARTY-LICENSES.txt, by tools/licences.mjs). UI only: it reads nothing of anyone's.
//
// GIVING BRINGS NOTHING (owner 12-27: VIP by donation is for much later) and is asked for here alone.
const SOURCE = "https://github.com/craft-ec/craftworks";
// WHERE GIFTS GO, onlyabrak's own (12-28). One wrong character loses someone's money: tools/donation-check.mjs, in the
// build, knows each by its hash and refuses any other, here and in README.md. The last of each is its QR code: the bare
// address, its 33 × 33 squares as hex, made once and kept here; the same check reads it (tools/qr-read.mjs).
const GIVE = [
  ["Bitcoin", "bc1qsptxhanlx87tyawy0u5f9hlmtd5j6nc7v7qmd4", "fe6e44bfc154df506e9c25abb75675e5dbaf7422ec11c29907faaaaafe010802005eb46a6d20742cad3ba240fc6aa8c42beebcb4821623ddde0b7b66c1e9c167137c9e88e3ec9a156c1fefa1f5f6e9a80068e6b4271d4425cb5ae26eb8be5f3a359435c2fed0fd00521345bf991f6b905abd31fbae843f9dd692b686e9ef7f2f0540e47ffe3631fc0"],
  ["Ethereum", "0x16d9EABa25b2FA66dD8D851dc73DAfb06C8aB4fB", "fedb25bfc12523906ea690abb7585875dba5c91aec15314507faaaaafe019ebc0057a739f6e2ba9263cfdc561cb41afad41e78508ecb68fa3d4d6ca6163d7056a9022fb2ba21b20c2ab0198b9bbfbbac1dc6a37c3a7492a63cb3271a8d63f6fb395ca2b7076efc0062be44ffbeb82b105925b12ba4e7ef95d7e4a96ae817b23305967d38fe242fb90"],
  ["Solana", "3UUSUUyCfjvF7DRrbRRwRddRWrAVhvT79wwmGhqiDuNK", "fe23e73fc118c3506e985b0bb757f0c5dba3a7f2ec15555507faaaaafe01f12100625004345a72678ac88645eab4a95b31bcb6f59eaa4d165f896dfb6dd37b30b3ebc39061a7d48a4d5ab889b7eaab8b367e94f263963907b54f8fbc9bccee28a65358c68db1fa0079e6c4bf8d37aa304336718ba1895fadd197c6a6ebb16d3705a95368fe7d54ac8"],
];
const BUILT_WITH = [
  ["Freenet", "The network everything here is kept on and sent over. Its library, freenet-stdlib, is in the app under LGPL-3.0.", "AGPL-3.0", "https://github.com/freenet/freenet-core"],
  ["River", "Freenet's group chat: the River rooms in Chat.", "LGPL-3.0", "https://github.com/freenet/river"],
  ["Keyhive and BeeKEM", "How a space's members share its keys.", "Apache-2.0", "https://github.com/inkandswitch/keyhive"],
  ["Automerge", "Writing the same document together.", "MIT", "https://github.com/automerge/automerge"],
  ["PDF.js", "Reading PDF books.", "Apache-2.0", "https://github.com/mozilla/pdf.js"],
  ["mp4box.js", "Playing a video while it arrives.", "BSD-3-Clause", "https://github.com/gpac/mp4box.js"],
  ["Mediabunny", "Preparing a video for upload.", "MPL-2.0", "https://github.com/Vanilagy/mediabunny"],
  ["FFmpeg", "Reading Dolby Digital sound in a video, as part of @mediabunny/ac3.", "LGPL-2.1", "https://github.com/FFmpeg/FFmpeg"],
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
    .about .give li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-rows: 1fr auto auto 1fr; gap: 4px var(--cw-space-4); align-items: center; padding: var(--cw-space-3) 0; border-bottom: 1px solid var(--cw-line); }
    .about .give :is(b, code) { grid-column: 2; }
    .about .give b { grid-row: 2; }
    .about .give code { grid-row: 3; }
    .about .give .copy { grid-column: 3; grid-row: 2 / 4; }
    /* Black on white in every look, with its light edge: many cameras read no other. */
    .about .give svg { grid-column: 1; grid-row: 1 / -1; display: block; width: 164px; height: 164px; background: #fff; color: #000; border-radius: var(--cw-radius-sm); forced-color-adjust: none; }
    .about .give .show { display: none; }
    .about .give code { font-family: var(--cw-font-mono); font-size: var(--cw-text-sm); overflow-wrap: anywhere; user-select: all; }
    .about .with { list-style: none; margin: 0; padding: 0; }
    .about .with li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 1px var(--cw-space-4); align-items: baseline; padding: 10px 0; border-bottom: 1px solid var(--cw-line); }
    .about .with a { justify-self: start; color: inherit; font-weight: 600; }
    .about .with span { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .about pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--cw-font-mono); font-size: var(--cw-text-xs); line-height: 1.55; }
    @media (max-width: 640px) {
      /* A phone cannot scan its own screen: Copy first, the code when asked for (someone else's phone). */
      .about .give li { grid-template-columns: minmax(0, 1fr) auto auto; grid-template-rows: none; gap: var(--cw-space-2); }
      .about .give b { grid-column: 1; grid-row: 1; }
      .about .give .show { display: revert; grid-column: 2; grid-row: 1; }
      .about .give .copy { grid-column: 3; grid-row: 1; }
      .about .give code { grid-column: 1 / -1; grid-row: 2; }
      .about .give svg { grid-row: 3; grid-column: 1 / -1; justify-self: center; width: 205px; height: 205px; }
      .about .give li:not(.shown) svg { display: none; }
    }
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
  // One path of its dark squares, four squares of light around them.
  const qr = (coin, hex) => {
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), path = document.createElementNS(NS, "path");
    const dark = i => (parseInt(hex[i >> 2], 16) >> (3 - (i % 4))) & 1;
    path.setAttribute("d", Array.from({ length: 33 * 33 }, (_, i) => (dark(i) ? `M${(i % 33) + 4} ${Math.floor(i / 33) + 4}h1v1h-1z` : "")).join(""));
    path.setAttribute("fill", "currentColor");
    for (const [k, v] of [["viewBox", "0 0 41 41"], ["shape-rendering", "crispEdges"], ["role", "img"], ["aria-label", `QR code of the ${coin} address`]]) svg.setAttribute(k, v);
    svg.append(path);
    return svg;
  };
  const gift = ([coin, address, code]) => {
    const show = h("button", { type: "button", className: "cw-btn show", textContent: "QR code", ariaLabel: `Show the QR code of the ${coin} address`, ariaExpanded: "false", onclick: () => (show.ariaExpanded = String(li.classList.toggle("shown"))) });
    const copy = h("button", { type: "button", className: "cw-btn copy", textContent: "Copy", ariaLabel: `Copy the ${coin} address`, onclick: () => theme.copy(address).then(() => (copy.textContent = "Copied ✓"), e => (copy.textContent = ctx.say(e))) });
    const li = h("li", {}, h("b", { textContent: coin }), h("code", { textContent: address }), show, copy, qr(coin, code));
    return li;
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
      h("p", { className: "note", textContent: "Send only on the network named beside the address, and compare the address after you paste or scan it. A payment cannot be taken back, and anyone can see it on that network." })),
    h("section", {},
      h("h2", { textContent: "Built with" }),
      h("p", { textContent: "Craftworks stands on the work of other open source projects. Thank you to the people behind them." }),
      h("ul", { className: "with" }, ...BUILT_WITH.map(([name, what, licence, href]) => h("li", {}, out(href, {}, name), h("span", { textContent: licence }), h("span", { textContent: what })))),
      h("p", { className: "note" }, "Craftworks' own code is under MIT or Apache-2.0, at your choice; its River part is under LGPL-3.0. ", h("a", { href: "#/about/licences", textContent: "All licences" }))),
  );
}
