// BUILDER SAVE, a part of `builder-editor`: EACH CHANGE IS KEPT in the account a moment after it is made (`sites`), and the
// line at the top says how that stands.
export const start = async ctx => {
  const sites = await ctx.require("sites");
  return our => {
    const { $, id, partsOf } = our;
    // ── SAVED A MOMENT LATER, only what is different; one save at a time ──
    let safe = partsOf(our.site);
    let timer = null;
    let saving = null;
    let late = null; // why the last save failed: the page sends it again (`sites.keepDraft`), and here it is asked how it went
    let left = our.info.left; // its pictures still on their way to the account…
    let lost = null; // …and those that could not be saved: { wrong, said }
    const NOT_YET = "Not saved yet, trying again";
    const count = n => (n === 1 ? "1 picture" : `${n} pictures`);
    const status = (text, bad = false) => (($(".kept").textContent = text), $(".kept").classList.toggle("bad", bad));
    // (What it says once nothing is being done.)
    function rest() {
      waits();
      if (late) return status(NOT_YET, true);
      if (lost) {
        status(`${count(lost.wrong)} not saved `, true);
        const again = Object.assign(document.createElement("button"), { type: "button", textContent: "Try again", title: lost.said ?? "" });
        again.onclick = () => ctx.background("builder: its pictures kept", keeping(true));
        return $(".kept").append(again);
      }
      status(our.publishing ? `Publishing: ${our.publishing.said}…` : timer || saving ? "Saving…" : left ? `Saving ${count(left)}…` : !our.info.live ? "Saved" : our.info.changed ? "Saved, not published yet" : coming ? `Published, sending ${coming === 1 ? "1 large picture" : `${coming} large pictures`}…` : "Published");
    }
    // ITS PICTURES are kept behind the editor (`sites`): said here until they are, and what could not be.
    let looking = false;
    async function keeping(again = false) {
      if (looking) return;
      looking = true;
      lost = null;
      const last = await sites.saved(id, n => ((left = n), rest()), { again }).finally(() => ((left = 0), (looking = false)));
      if (last.wrong) lost = last;
      rest();
    }
    // PUBLISH IS OFF while they are on their way, and what to do meanwhile is said (onlyabrak, 12-30): what the account does
    // not hold yet is lost with the page. (They are saved by the page, not by this window: another app can be opened.)
    let slow = left > 0; // (one saved in a moment moves nothing on the screen)
    let wait = null;
    function waits() {
      const n = left || lost?.wrong || 0;
      $("[data-do=publish]").disabled = n > 0 && !our.publishing;
      if (!n) slow = false;
      else if (!slow) wait ??= setTimeout(() => ((wait = null), (slow = left > 0), waits()), 1500);
      const at = $(".wait");
      at.hidden = !n || !(slow || lost);
      if (at.hidden) return;
      const [head, more] = left
        ? [`Saving this draft’s pictures and fonts: ${left} left.`, "You can go on here, or open other apps in this tab. Don’t close or reload the tab, or what isn’t saved is lost. Publish comes on by itself when everything is saved."]
        : [`${count(n)} not saved.`, "Press Try again above. Don’t close or reload the tab before, or what isn’t saved is lost. Publish comes on when everything is saved."];
      at.replaceChildren(Object.assign(document.createElement("b"), { textContent: head }), ` ${more}`);
    }
    // (Its large pictures follow a published website: `sites.arrived`.)
    let coming = 0;
    let following = false;
    async function sending() {
      if (following) return;
      following = true;
      await sites.arrived(id, n => n !== coming && ((coming = n), rest())).finally(() => (following = false));
    }
    function save() {
      our.info.changed = true;
      status("Saving…");
      clearTimeout(timer);
      timer = setTimeout(() => ctx.background("builder: saving", flush()), 700);
    }
    async function flush() {
      clearTimeout(timer);
      timer = null;
      if (saving) await ctx.optional("builder: the save before", saving, () => null);
      const now = partsOf(our.site);
      const units = Object.fromEntries(Object.entries(now).filter(([k, v]) => safe[k] !== v));
      const gone_ = Object.keys(safe).filter(k => !Object.hasOwn(now, k));
      if (!Object.keys(units).length && !gone_.length && !late) return rest();
      // (No answer for a while: said before the node gives up.)
      const slow = setTimeout(() => status(NOT_YET, true), 15_000);
      saving = sites.keepDraft(id, { units, gone: gone_ });
      try {
        await saving;
        [safe, late] = [now, null];
        $(".kept").title = "";
      } catch (e) {
        [safe, late, saving] = [now, e, null];
        status(NOT_YET, true);
        $(".kept").title = (await ctx.say(e)) ?? ""; // (why: on the line, as Docs has it; no window over the page for what goes on by itself)
        // (Closed: the page goes on by itself.)
        if (!our.gone.aborted && !timer) timer = setTimeout(() => ctx.optional("builder: saved again", flush(), () => null), 5000);
        throw e;
      } finally {
        clearTimeout(slow);
      }
      saving = null;
      rest();
    }

    // (Publishing saves what each page's file is called: that is no change of the person's. What they changed meanwhile is.)
    function resaved(names) {
      const before = partsOf(our.site).site;
      our.site.names = names;
      const now = partsOf(our.site);
      if (safe.site === before) safe = { ...safe, site: now.site };
      if ([...new Set([...Object.keys(now), ...Object.keys(safe)])].some(k => now[k] !== safe[k])) our.info.changed = true;
      rest();
    }
    Object.assign(our, { save, flush, status, rest, resaved, keeping, sending });
  };
};
