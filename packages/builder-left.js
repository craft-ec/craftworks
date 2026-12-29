// BUILDER LEFT, a part of `builder-editor`: from the whole to its parts — Site (its name and pages), Page (one of them),
// Layers (what is on it, dragged into order) and Blocks (what can be put there, dragged onto the page or pressed).
export const start = async ctx => {
  const [B, kit] = await Promise.all(["site-build", "site-kit"].map(n => ctx.require(n)));
  const { esc, HOLDS, under, inOrder, above, same, asTags, lists } = B;
  const TABS = [
    ["site", "Site", "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17"],
    ["page", "Page", "M6 3h8l4.5 4.5V21H6zM14 3v5h4.5"],
    ["layers", "Layers", "M12 3.5l9 5-9 5-9-5zM3.5 13.5l8.5 4.7 8.5-4.7"],
    ["blocks", "Blocks", "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13.5v6M13.5 16.5h6"],
  ];
  const TAB = "\u2003";
  return our => {
    const { $, page, find, node, partOf, nameOf, val, change, icon, drag } = our;
    const field = (id, label, control) => `<div class="f"><label for="${id}">${label}</label>${control}</div>`;
    const input = (id, value, more = "") => `<input id="${id}" value="${esc(value)}" ${more}>`;

    // ── SITE ──
    function row({ p, d }, now) {
      const beside = under(our.site, p.under ?? "");
      const first = beside.indexOf(p) === 0;
      return `<div class="pair"><button class="row" data-page="${p.id}" aria-current="${p === now}" style="padding-left:${7 + d * 16}px"><span>${esc(p.name)}</span></button><button data-pageup="${p.id}" ${first ? "disabled" : ""} aria-label="Move ${esc(p.name)} up">${icon("M6 15l6-6 6 6")}</button></div>`;
    }
    function siteTab(g, real) {
      const { site } = our;
      const made = lists(site).map(l => `<button class="row" data-page="${esc(l.id)}" aria-current="${l.id === g.id}"><span>${esc(l.name)}</span></button>`).join("");
      const address = our.info.url ? `<h3>Its address</h3><p class="note"><a href="${esc(our.info.url)}">Open the published site</a></p><button data-do="copyaddress">Copy its address</button>` : "";
      const agent = our.agentIn ? `<p class="note">An agent may change this draft now.</p><button data-do="agentstop">Stop it</button>` : `<p class="note">Let an agent, such as Claude, work on this draft while you watch. Only you can publish.</p><button data-do="agent">Let an agent help…</button>`;
      return `${field("sn", "Site name", input("sn", site.name, 'maxlength="100"'))}<h3>Pages</h3>${inOrder(site).map(x => row(x, g)).join("")}
        <div class="acts" style="margin-top:10px"><button data-do="newpage">Add a page</button>${real ? '<button data-do="copypage">Copy this one</button>' : ""}</div>
        ${our.mastersTab(g)}<h3>Lists made for you</h3><p class="note">Every category and tag in use gets a page that lists what is in it, made again at each publish.</p>${made}${field("sl", "Their layout", `<select id="sl">${our.layoutOptions(site.listing)}</select>`)}${address}<h3>Template</h3>${site.template ? '<p class="note">This is the draft of one of your templates. Save it to change the template for everyone who sees it.</p><button class="go" data-do="savesite">Save the template…</button>' : '<p class="note">Keep this site as a template: to start others from, or for anyone you choose to use.</p><button data-do="savesite">Save as a template…</button>'}<h3>AI agent</h3>${agent}`;
    }

    // ── PAGE ──
    function pageTab(g, real) {
      const { site } = our;
      if (our.M.isMaster(site, g)) return our.masterTab(g, field, input);
      if (!real) return `<h3>${esc(g.name)}</h3><p class="note">This page is made at each publish. It lists what is in ${esc(g.name)}.</p>`;
      const inside = q => q === g || above(site, q).includes(g);
      const homes = inOrder(site).filter(x => !inside(x.p) && x.p !== site.pages[0]).map(({ p, d }) => `<option value="${p.id}"${p.id === g.under ? " selected" : ""}>${TAB.repeat(d)}${esc(p.name)}</option>`).join("");
      const cats = [...new Set(site.pages.map(p => p.cat).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join("");
      const where = g === site.pages[0] ? '<p class="note">This is the first page: it opens at the site’s address.</p>' : field("pu", "Under", `<select id="pu"><option value="">Nothing, top level</option>${homes}</select>`);
      return `<h3>${esc(g.name)}</h3>${field("pn", "Name", input("pn", g.name, 'maxlength="100"'))}${field("pl", "Layout", `<select id="pl">${our.layoutOptions(g.layout)}</select>`)}${our.pageDiffers(g)}${where}
        ${field("pm", "In the menu", `<select id="pm"><option value="">Yes</option><option value="no"${g.menu === "no" ? " selected" : ""}>No</option></select>`)}
        ${field("pa", "In one line", input("pa", g.about, 'maxlength="300" placeholder="Shown in lists"'))}
        ${field("pc", "Category", `${input("pc", g.cat, 'maxlength="60" list="cats"')}<datalist id="cats">${cats}</datalist>`)}
        ${field("pt", "Tags", input("pt", (g.tags ?? []).join(" "), 'placeholder="winter wheels"'))}${site.pages.length > 1 ? '<button data-do="delpage">Delete this page</button>' : ""}`;
    }

    // ── LAYERS AND BLOCKS ──
    function layersTab(g) {
      const inPart = node() && partOf(node());
      const on = n => n.id === our.sel || (!!inPart && n.type === "part" && our.site.parts[n.ref] === inPart);
      const own = our.M.isMaster(our.site, g);
      function go(n, d) {
        if (n.type === "slot") return `<div class="pair"><button class="row place" draggable="${own}" data-layer="${n.id}" aria-current="${on(n)}"><span>${esc(nameOf(n))}</span></button></div>${n.kids.map(k => go(k, d)).join("")}`;
        const at = `<button class="row" draggable="true" data-layer="${n.id}" aria-current="${on(n)}" style="padding-left:${7 + d * 15}px"><span>${esc(nameOf(n))}</span>${our.badge(n)}</button>`;
        return `<div class="pair${val(n, "hide") === "yes" ? " off" : ""}">${at}${our.rowTools(n)}</div>${(n.kids ?? []).map(k => go(k, d + 1)).join("")}`;
      }
      return `<h3>${esc(g.name)}</h3>${our.layersNote(g)}${g.kids.map(k => go(k, 0)).join("")}<p class="note">Drag to reorder, or to put one inside another.</p>`;
    }
    const tiles = (l, k) => l.map((e, i) => `<button data-add="${k}${i}">${e[1] ? icon(e[1]) : ""}${e[0]}</button>`).join("");
    const blocksTab = () =>
      `<button class="go wide" data-do="insert">Insert from Craftworks</button><button class="wide" data-do="newest" style="margin:6px 0">Your newest posts</button><button class="wide" data-do="sectionfrom" style="margin:0 0 14px">From a template…</button>
      <h3>Drag onto the page, or press</h3><div class="tiles">${tiles(kit.ELEMENTS, "e")}</div><h3>Whole sections</h3><div class="tiles two">${tiles(kit.SECTIONS, "s")}</div>
      <h3>Your parts</h3>${Object.entries(our.site.parts).map(([k, p]) => `<button class="row" data-add="p:${esc(k)}">${icon(TABS[3][2])}<span>${esc(p.name)}</span></button>`).join("")}<p class="note">Change a part anywhere and it changes everywhere it is used. To make one, select something and press “Make it a part”.</p>`;

    function left() {
      $(".tabs").innerHTML = TABS.map(([id, name, lines]) => `<button data-tab="${id}" aria-pressed="${id === our.tab}">${icon(lines)}${name}</button>`).join("");
      const g = page();
      const real = our.site.pages.includes(g);
      $(".lp").innerHTML = { site: siteTab, page: pageTab, layers: layersTab, blocks: blocksTab }[our.tab](g, real);
    }

    // ── WHAT IS WRITTEN THERE ──
    const g = () => page();
    const WRITTEN = {
      sn: v => (our.site.name = v.trim() || "My site"),
      sl: v => (our.site.listing = v),
      pl: v => our.M.relay(our.site, g(), v),
      pn: v => (g().name = v.trim() || "Page"),
      pu: v => (v ? (g().under = v) : delete g().under),
      pm: v => (g().menu = v),
      pa: v => (g().about = v.trim()),
      // (A category as another page wrote it: "repairs" and "Repairs" are one.)
      pc: v => {
        const c = v.trim().replace(/\s+/g, " ");
        g().cat = our.site.pages.find(p => p !== g() && p.cat && same(p.cat, c))?.cat ?? c;
      },
      pt: v => (g().tags = asTags(v)),
    };
    $(".left").addEventListener("change", e => {
      const { id, value } = e.target;
      if (Object.hasOwn(WRITTEN, id)) change(() => WRITTEN[id](value));
    });

    // ── DRAGGED ONTO THE PAGE, or pressed ──
    $(".left").addEventListener("pointerdown", e => {
      const b = e.target.closest("[data-add]");
      if (!b) return;
      e.preventDefault();
      const n = our.make(b.dataset.add);
      let t = null;
      drag(e, v => {
        const s = $(".stage").getBoundingClientRect();
        t = v.clientX > s.left && v.clientX < s.right && v.clientY > s.top ? our.target(v.clientX, v.clientY, n) : null;
        our.dropLine = t?.line ?? null;
        our.showGhost(v, b.textContent);
        our.over();
      }, (on, v) => {
        our.endGhost();
        our.root.classList.remove("l");
        if (!on) our.add(n);
        else if (t) our.land(n, t, v);
      });
    });
    $(".left").addEventListener("keydown", e => {
      const b = e.target.closest("[data-add]");
      if (b && (e.key === "Enter" || e.key === " ")) e.preventDefault(), our.add(our.make(b.dataset.add));
    });

    // ── LAYERS, dragged among themselves ──
    let lay = null;
    function zone(b, y) {
      const r = b.getBoundingClientRect();
      const q = (y - r.top) / r.height;
      const { n } = find(b.dataset.layer);
      if (n.type === "slot" && !our.M.isMaster(our.site, page())) return "in";
      return HOLDS(n) && q > 0.3 && q < 0.7 ? "in" : q < 0.5 ? "before" : "after";
    }
    const unmark = () => our.root.querySelectorAll(".drop-in,.drop-before,.drop-after").forEach(x => x.classList.remove("drop-in", "drop-before", "drop-after"));
    $(".left").addEventListener("dragstart", e => ((lay = e.target.dataset?.layer), e.dataTransfer?.setData("text", lay)));
    $(".left").addEventListener("dragover", e => {
      const b = e.target.closest?.("[data-layer]");
      unmark();
      if (!b || !lay || find(b.dataset.layer, find(lay).n)) return;
      e.preventDefault();
      b.classList.add(`drop-${zone(b, e.clientY)}`);
    });
    $(".left").addEventListener("drop", e => {
      const b = e.target.closest?.("[data-layer]");
      unmark();
      if (!b || !lay || find(b.dataset.layer, find(lay).n)) return;
      e.preventDefault();
      const [z, id, on] = [zone(b, e.clientY), lay, b.dataset.layer];
      lay = null;
      change(() => {
        const stood = our.isRoot(find(id).parent);
        const m = our.takeOut(id);
        const f = find(on);
        // (A thing at the root of a part, or of the page, has the page beside it.)
        const holder = f.parent ?? page();
        if (z === "in") our.put(m, f.n);
        else if (holder.kids.includes(f.n)) our.put(m, holder, holder.kids.indexOf(f.n) + (z === "after" ? 1 : 0), null, stood);
      });
    });
    Object.assign(our, { left });
  };
};
