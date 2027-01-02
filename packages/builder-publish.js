// BUILDER PUBLISH, a part of `builder-editor`: PUBLISHING, by the person's own press. What it does is said first; then done,
// its address is there to open and to give. Where to is chosen each time (onlyabrak, 12-30): one of this draft's addresses,
// a new one, or a permanent copy, which nobody can change after (`sites`). What is there already: `builder-versions`.
export const start = async ctx => {
  const [B, sites, theme] = await Promise.all(["site-build", "sites", "theme"].map(n => ctx.require(n)));
  const { esc } = B;
  return our => {
    const { $ } = our;
    const dlg = $(".dlg");
    const choice = (value, on, name, about) => `<label class="choice"><input type="radio" name="to" value="${value}"${on ? " checked" : ""}><span><b>${esc(name)}</b><small>${esc(about)}</small></span></label>`;
    const normal = () => our.info.versions.filter(v => v.kind === "normal");
    const pinned = () => our.info.versions.find(v => v.pinned) ?? null;
    function places() {
      const last = normal().sort((a, b) => b.at - a.at)[0];
      return [
        ...normal().map(v => choice(v.id, v === last, v.name, `Replace what is there now. Published ${theme.when(v.at)}${v.pinned ? ", your pinned version" : ""}.`)),
        choice("normal", !last, last ? "A new address" : "At an address of its own", "Publish again whenever you change it: the address stays the same."),
        choice("permanent", false, "A permanent copy", "It stays exactly as it is now. Nobody can change it, not even you."),
      ].join("");
    }
    async function publish() {
      if (our.publishing) return window_(our.publishing);
      const listed = !!our.info.listed && (await ctx.optional("builder: is it listed", sites.isShown(our.id), () => true));
      const pages = our.site.pages.length;
      const lists = B.everyPage(our.site).length - pages; // (made at Publish, one for each category and tag)
      our.dialog(`<h2>Publish ${esc(our.site.name)}</h2><div class="choices" role="radiogroup" aria-label="Where to">${places()}</div>
        <div class="new"><div class="f"><label for="vn">Name</label><input id="vn" maxlength="60" value="Version ${our.info.versions.length + 1}"></div><p class="note">Only you see this name, for example “Test” or “Main”.</p></div>
        <div class="forever"><p class="bad">This can’t be undone. A permanent copy can’t be changed or taken down, and anyone with its address can read it. Look through every page first.</p><label class="tick"><input type="checkbox" id="sure"> I understand</label></div>
        <label class="tick"><input type="checkbox" id="pin"> Pin it as my main version</label>
        <label class="tick"><input type="checkbox" id="listed"${listed ? " checked" : ""}> Show this website on Builder’s Everyone page</label><p class="note">People see it there with your name, and can vote and comment. It opens your pinned version.</p>
        <div class="weight" role="status"><p class="note">Making the pages once, to work out its size…</p></div><p class="note">${pages} ${pages === 1 ? "page" : "pages"}${lists ? ` and ${lists} ${lists === 1 ? "list" : "lists"} of pages, one for each category and tag` : ""}. Each has “Built with Craftworks” at its foot.</p>
        <div class="acts"><button class="go" data-do="publishnow">Publish</button><button data-do="close">Not now</button></div>`);
      chosen();
      const at = dlg.querySelector(".weight");
      // (Not known, it says why: a picture that is gone stops the publishing too.)
      const unknown = async e => ((at.innerHTML = `<p class="bad" role="alert">${esc((await ctx.say(e)) ?? "Its size could not be worked out.")}</p>`), Promise.reject(e));
      ctx.background("builder: its size", weight().then(html => (at.innerHTML = html), unknown));
    }
    // WHAT IS CHOSEN says what else is asked. (Everyone opens the pinned version: with none, this one is pinned for it.)
    const to = () => dlg.querySelector("[name=to]:checked")?.value;
    function chosen(by = null) {
      const [pin, listed] = [$("#pin"), $("#listed")];
      const is = normal().find(v => v.id === to());
      dlg.querySelector(".new").hidden = !!is;
      dlg.querySelector(".forever").hidden = to() !== "permanent";
      if (is?.pinned) pin.checked = true;
      else if (pin.disabled) pin.checked = false;
      pin.disabled = !!is?.pinned;
      if (!pinned() && listed.checked && !pin.checked) (by === "pin" ? (listed.checked = false) : (pin.checked = true));
      dlg.querySelector("[data-do=publishnow]").disabled = to() === "permanent" && !$("#sure").checked;
    }
    dlg.addEventListener("change", e => (e.target.name === "to" || ["pin", "listed", "sure"].includes(e.target.id)) && chosen(e.target.id));

    // WHAT IT WEIGHS: a visitor's node downloads the whole site before its first page shows. (Freenet's own advice: 500 KB
    // is a good size, 3 MB the most.)
    async function weight() {
      await our.flush();
      const { bytes, of, pictures, missing } = await sites.weigh(our.id);
      const kb = n => (n < 1e6 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
      const parts = [[pictures === 1 ? "1 picture" : `${pictures} pictures`, of.pictures], ["fonts", of.fonts], ["showing films, songs and large pictures from Craftworks", of.reader], ["the pages", of.pages]];
      const most = parts.filter(p => p[1] > 1024).sort((a, b) => b[1] - a[1]).map(([what, n]) => `${what} ${kb(n)}`).join(", ");
      const hint = bytes > 500 * 1024 ? `<p>It opens faster under 500 KB. Use fewer or smaller ${of.fonts > of.pictures ? "fonts" : "pictures"}.</p>` : "";
      const less = missing ? `<p class="bad">${esc(our.absent(missing))} Published now, it is without them.</p>` : "";
      return `${less}<p><b>${kb(bytes)}</b> to download for each visitor.</p><p class="note">${most[0].toUpperCase()}${most.slice(1)}.</p>${hint}`;
    }
    // (Published is published: a list that could not be changed is said, no more.)
    const listSaid = (was, { listed, unsaid }) =>
      unsaid ? `<p class="bad" role="alert">${esc(`Its place on the Everyone page was not changed. ${unsaid} Publish again to try once more.`)}</p>`
        : listed ? '<p>It is on <a href="#/discover/builder">Builder’s Everyone page</a> too.</p>' : was ? "<p>It is no longer on Builder’s Everyone page.</p>" : "";
    const comingSaid = n => (n ? `<p>${n === 1 ? "One large picture is" : `${n} large pictures are`} still on ${n === 1 ? "its" : "their"} way. Visitors see a smaller copy until then. This goes on while Craftworks is open, and the next time you open it.</p>` : "");
    // ONE GOING ON, behind what the person does: its window can be closed, and opened again with Publish. How it ended is said
    // there while it is open, else in the line at the top and the header's list (`site-jobs`).
    const window_ = ({ said, p, on = true }) =>
      our.dialog(`<h2>Publishing ${esc(our.site.name)}</h2><p role="status">${esc(said)}</p><progress max="1" value="${p}"></progress>${on ? '<p class="note">You can close this window and go on, here or in another app. It shows in the list at the top, with your uploads.</p><div class="acts"><button data-do="close">Close this window</button></div>' : ""}`);
    const watched = () => dlg.open && !!dlg.querySelector("progress");
    const shown = x => {
      our.publishing = x;
      if (watched()) dlg.querySelector(".acts") ? ((dlg.querySelector("p").textContent = x.said), (dlg.querySelector("progress").value = x.p)) : window_(x);
      our.rest();
    };
    function doneSaid(done) {
      const is = done.versions.find(v => v.id === done.version);
      const about = is.kind === "permanent" ? "A permanent copy. Its exact content is kept in your account, and you can save it as a file too." : "Opened right after a change, it can show the version before for up to half a minute.";
      return `<h2>${esc(our.site.name)} is published</h2><p>The address of “${esc(is.name)}”:</p><code>${esc(done.url)}</code><p class="note">${(done.bytes / 1024).toFixed(0)} KB. ${about}</p>${comingSaid(done.coming) + listSaid(our.info.listed, done)}<div class="acts"><a class="cw-btn primary" href="${esc(done.url)}">Open it</a><button data-do="close">Close</button></div>`;
    }
    async function ends(run) {
      try {
        const done = await run();
        our.publishing = null;
        if (!done) return;
        const html = doneSaid(done);
        our.info = { ...our.info, ...done };
        our.resaved(done.names);
        ctx.background("builder: its large pictures", our.sending());
        if (watched()) our.dialog(html);
        our.left();
      } catch (e) {
        our.publishing = null;
        const text = await ctx.say(e);
        our.rest();
        if (watched()) our.dialog(`<h2>Not published</h2><p class="bad" role="alert">${esc(text ?? "It was stopped.")}</p><div class="acts"><button data-do="close">Close</button></div>`);
        else our.status("Not published", true);
      }
    }
    async function publishnow() {
      const old = normal().find(v => v.id === to());
      const how = { ...(old ? { to: old.id } : { kind: to(), name: $("#vn").value }), pin: $("#pin").checked, list: $("#listed").checked };
      window_({ said: "Saving your last changes", p: 0.05, on: false });
      await ends(async () => {
        await our.refreshNewest();
        await our.flush();
        shown({ said: "Saving your last changes", p: 0.05 });
        return sites.publish(our.id, shown, how);
      });
    }
    // (One an open page of the person's is at already, this draft opened again.)
    const goOn = () => ends(() => sites.underway(our.id, shown));
    Object.assign(our, { publish, publishnow, goOn });
  };
};
