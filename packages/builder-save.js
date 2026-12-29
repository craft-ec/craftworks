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
    let left = our.info.left; // its pictures still on their way to the account…
    let lost = null; // …and those that could not be saved: { wrong, said }
    const count = n => (n === 1 ? "1 picture" : `${n} pictures`);
    const status = (text, bad = false) => (($(".kept").textContent = text), $(".kept").classList.toggle("bad", bad));
    // (What it says once nothing is being done.)
    function rest() {
      if (lost) {
        status(`${count(lost.wrong)} not saved `, true);
        const again = Object.assign(document.createElement("button"), { type: "button", textContent: "Try again", title: lost.said ?? "" });
        again.onclick = () => ctx.background("builder: its pictures kept", keeping(true));
        return $(".kept").append(again);
      }
      status(timer || saving ? "Saving…" : left ? `Saving ${count(left)}…` : !our.info.live ? "Saved" : our.info.changed ? "Saved, not published yet" : "Published");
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
      if (!Object.keys(units).length && !gone_.length) return rest();
      saving = sites.keepDraft(id, { units, gone: gone_ });
      try {
        await saving;
        safe = now;
      } catch (e) {
        status("Not saved", true);
        saving = null;
        await our.say(e);
        throw e;
      }
      saving = null;
      rest();
    }

    // (Publishing saves what each page's file is called: that is no change of the person's.)
    const resaved = () => ((safe = partsOf(our.site)), rest());
    Object.assign(our, { save, flush, status, rest, resaved, keeping });
  };
};
