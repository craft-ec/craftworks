// BUILDER VERSIONS, a part of `builder-editor`: WHAT WAS PUBLISHED FROM THIS DRAFT, the pinned version first — each with its
// name, for the person alone, its address to open and to give; pinned as the main one, taken down, or a permanent copy's
// file saved — and whether the website is on Builder's Everyone page, which opens the pinned one (`sites`).
export const start = async ctx => {
  const [B, sites, theme] = await Promise.all(["site-build", "sites", "theme"].map(n => ctx.require(n)));
  const { esc } = B;
  return our => {
    const { $ } = our;
    const dlg = $(".dlg");
    const of = id => our.info.versions.find(v => v.id === id);
    const about = v => `${v.kind === "permanent" ? "Permanent copy, made" : "Published"} ${theme.when(v.at)}${v.changed && v.kind === "normal" ? ", without your latest changes" : ""}`;
    // (On the Site tab: the few last, and the way to all of them.)
    function published() {
      const all = our.info.versions;
      if (!all.length) return "";
      const row = v => `<a class="row" href="${esc(v.url)}"><span>${esc(v.name)}</span><span class="badge">${v.pinned ? "Pinned" : v.kind === "permanent" ? "Permanent" : ""}</span></a>`;
      return `<h3>Published</h3>${all.slice(0, 4).map(row).join("")}<button data-do="versions">${all.length > 4 ? `All ${all.length} versions…` : "Manage…"}</button>`;
    }
    const one = v => `<section class="ver"><div class="pair"><input class="vname" data-of="${v.id}" value="${esc(v.name)}" maxlength="60" aria-label="Its name">${v.pinned ? '<b class="badge">Pinned</b>' : `<button data-ver="pin ${v.id}">Pin</button>`}</div>
      <p class="note">${esc(about(v))}</p><code>${esc(v.url)}</code>
      <div class="acts"><a class="cw-btn" href="${esc(v.url)}">Open</a><button data-link="${esc(v.url)}">Copy the address</button>${v.kind === "permanent" ? `<button data-ver="file ${v.id}">Save its file</button>` : `<button data-ver="down ${v.id}">Take down…</button>`}</div></section>`;
    function versions() {
      const all = our.info.versions;
      if (!all.length) return our.tell("Nothing is published from this draft now.");
      our.dialog(`<h2>Published from this draft</h2><p class="note">Pin your main version: it stays first here, and it is the one Everyone opens. Only you see the names.</p>${all.map(one).join("")}
        <label class="tick"><input type="checkbox" id="everyone"${our.info.listed ? " checked" : ""}> Show this website on Builder’s Everyone page</label><div class="acts"><button data-do="close">Close</button></div>`);
    }
    // (Shown as they are after what was done; what it says of the draft itself stays the editor's.)
    const took = (now, again = true) => (Object.assign(our.info, { versions: now.versions, listed: now.listed, url: now.url, address: now.address, live: now.live }), our.left(), our.rest(), again && versions());
    const waits = text => our.dialog(`<p role="status">${esc(text)}</p>`);
    const everyone = async (on, id = null) => {
      if (on && !id && !our.info.versions.some(v => v.pinned))
        return our.dialog(`<h2>Which one should everyone open?</h2><p class="note">It becomes your pinned version.</p><div class="choices">${our.info.versions.map(v => `<button class="row" data-ver="everyone ${v.id}"><span>${esc(v.name)}</span><span class="badge">${esc(about(v))}</span></button>`).join("")}</div><div class="acts"><button data-do="versions">Back</button></div>`);
      waits(on ? "Putting it on the Everyone page…" : "Taking it off the Everyone page…");
      if (id) await sites.pin(our.id, id);
      took(await sites.show(our.id, on));
    };
    function down(id) {
      const v = of(id);
      const rest = our.info.versions.filter(x => x !== v);
      const next = v.pinned && rest.length ? `<div class="f"><label for="next">Pin instead</label><select id="next">${rest.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}<option value="">None${our.info.listed ? ", take it off Everyone" : ""}</option></select></div>${our.info.listed ? '<p class="note">Its votes and comments on the Everyone page stay with the website.</p>' : ""}` : "";
      const off = v.pinned && our.info.listed && !rest.length ? "<p>The website leaves the Everyone page, with its votes and comments.</p>" : "";
      our.dialog(`<h2>Take down “${esc(v.name)}”?</h2><p>Its address will show that the site was taken down. This can’t be undone. Your draft and the other versions stay.</p>${next}${off}<div class="acts"><button class="cw-btn danger" data-ver="downnow ${id}">Take it down</button><button data-do="versions">Back</button></div>`);
    }
    const VER = {
      pin: async id => (waits("Pinning it…"), took(await sites.pin(our.id, id))),
      everyone: id => everyone(true, id),
      down,
      downnow: async id => {
        const pin = $("#next")?.value || null;
        waits("Taking it down…");
        took(await sites.takeDown(our.id, id, { pin }));
      },
      file: async (id, b) => {
        const was = b.textContent;
        b.textContent = "Getting the copy from your account…";
        const { name, blob } = await sites.copyFile(our.id, id).finally(() => (b.textContent = was));
        await ctx.save(name, blob);
      },
    };
    const version = (what, b) => (([does, id]) => VER[does](id, b))(what.split(" "));
    dlg.addEventListener("change", e => {
      const { id, checked, value, classList, dataset } = e.target;
      if (id === "everyone") ctx.background("builder: everyone", everyone(checked).then(null, our.say));
      if (classList.contains("vname")) ctx.background("builder: a version's name", sites.rename(our.id, dataset.of, value).then(now => took(now, false), our.say));
    });
    Object.assign(our, { published, versions, version });
  };
};
