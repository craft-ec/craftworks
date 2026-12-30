// SITE JOBS, a part of `sites`: A WEBSITE IS PUBLISHED BEHIND WHAT THE PERSON DOES, as a video is uploaded (onlyabrak, 12-30:
// "there is no working on the background like a video upload?"). One at a time for each website, going on whatever window or app
// is open, in the header's list (`tasks`); a new version of Craftworks waits for it (`drafts.holds`).
//
// CUT OFF by a closed page, it is done again by the next one on this device: `<site>/go` in the table `sites` says how it was
// asked for, and goes in the very write that says it is published. Only for the draft as it was then: one changed since is
// the person's to publish.
//
//   const jobs = (await ctx.require("site-jobs"))({ table, textOf, nameOf, run })   // run(id, onProgress, how, over): the publishing
//   jobs.publish(id, onProgress, how)     jobs.underway(id, onProgress)   // …joined: null, none is
//   jobs.resume(t)                        // those an earlier page left
//   jobs.pictures(id, name, n, retry)  →  { left(n), over(left) }          // its large pictures on their way, in the list
//   jobs.own(id, name, n, retry)  →  { left(n), over(left, why) }          // …its draft's own pictures being saved
const LEFT_MS = 3 * 60e3; // (a page of this device may still be at it that long after it began)
const TRIES = 3;
export const start = async ctx => {
  const [tasks, drafts, space] = await Promise.all(["tasks", "drafts", "space"].map(n => ctx.require(n)));
  return ({ table, textOf, nameOf, run }) => {
    const going = new Map(); // website → { told, last, done }
    drafts.holds(() => going.size > 0);
    const keyOf = id => `${id}/go`;
    const place = id => ({ where: "In Builder", href: `#/builder/p/${id}` });
    // (Whoever looks never stops it: a window closed, an app left.)
    const tell = (f, x) => ctx.background("sites: how far it is", ctx.optional("sites: how far it is", async () => f(x), () => null));
    function join(job, onProgress) {
      if (onProgress) job.told.add(onProgress), job.last && tell(onProgress, job.last);
      return job.done.finally(() => job.told.delete(onProgress));
    }
    function publish(id, onProgress = null, how = {}, n = 0) {
      if (!going.has(id)) {
        const job = { told: new Set(), last: null };
        going.set(id, job);
        job.done = once(id, how, n, x => ((job.last = x), job.told.forEach(f => tell(f, x)))).finally(() => going.delete(id));
      }
      return join(going.get(id), onProgress);
    }
    async function once(id, how, n, say) {
      const t = await table("sites");
      const name = nameOf(t, id);
      const task = tasks.add({ id: `site|${id}`, what: `Publishing “${name}”`, ...place(id) });
      const { self } = await space.account.strict();
      const mark = t.put(keyOf(id), JSON.stringify({ how, n, by: self, at: Date.now(), of: textOf(t, id) }));
      try {
        const [done] = await Promise.all([run(id, x => (task.update({ p: x.p, step: x.said }), say(x)), how, [[keyOf(id), null]]), ctx.optional("sites: how to go on with it", mark, () => null)]);
        task.done({ what: `Published “${name}”` });
        return done;
      } catch (e) {
        task.fail((await ctx.say(e)) ?? "It was stopped.", { what: `Not published: “${name}”`, retry: () => publish(id, null, how) });
        ctx.background("sites: not gone on with", t.remove(keyOf(id)));
        throw e;
      }
    }
    async function resume(t) {
      const { self } = await space.account.strict();
      const left = () => t.rows().filter(r => r.value && /^\w{16}\/go$/.test(r.key)).map(r => ({ id: r.key.slice(0, 16), was: r.value, ...JSON.parse(r.value) }));
      for (const x of left().filter(y => y.by === self && !going.has(y.id))) ctx.background("sites: published after a closed page", goOn(t, x, () => left().some(y => y.id === x.id && y.was === x.was)));
    }
    const waited = new Set(); // (each once a page)
    async function goOn(t, x, still) {
      if (waited.has(x.was)) return;
      waited.add(x.was);
      await new Promise(r => setTimeout(r, Math.max(0, x.at + LEFT_MS - Date.now())));
      if (!still() || going.has(x.id)) return;
      if (x.n + 1 < TRIES && x.of === textOf(t, x.id)) return void (await ctx.optional("sites: published after a closed page", publish(x.id, null, x.how, x.n + 1), () => null));
      await t.remove(keyOf(x.id));
      const why = x.n + 1 < TRIES ? "The page was closed before it was done, and the draft was changed since. Open it and press Publish again." : "It was cut off several times. Open it and press Publish again.";
      tasks.add({ id: `site|${x.id}`, what: "", ...place(x.id) }).fail(why, { what: `Not published: “${nameOf(t, x.id)}”` });
    }
    function pictures(id, name, n, retry) {
      const words = k => (k === 1 ? "1 large picture" : `${k} large pictures`);
      const task = tasks.add({ id: `site-pictures|${id}`, what: `Sending ${words(n)} of “${name}”`, ...place(id) });
      return {
        left: k => task.update({ p: (n - k) / n }),
        over: k => (k ? task.fail("Visitors see a smaller copy until then. This goes on the next time you open Craftworks.", { what: `Not sent yet: ${words(k)} of “${name}”`, retry }) : task.done({ what: `Sent ${words(n)} of “${name}”` })),
        drop: task.drop,
      };
    }
    // THE DRAFT'S OWN, on their way to the account: lost with this page until they are there.
    function own(id, name, n, retry) {
      const words = k => (k === 1 ? "1 picture" : `${k} pictures`);
      const task = tasks.add({ id: `site-own|${id}`, what: `Saving ${words(n)} of “${name}”`, ...place(id) });
      const left = k => task.update({ p: Math.max(0, n - k) / n, where: "In Builder. Keep Craftworks open until this is done" });
      left(n);
      return { left, over: (k, why) => (k ? task.fail(why ?? "They were not saved.", { what: `Not saved: ${words(k)} of “${name}”`, retry }) : task.done({ what: `Saved the pictures of “${name}”`, where: "In Builder" })) };
    }
    return { publish, own, underway: (id, onProgress) => (going.has(id) ? join(going.get(id), onProgress) : null), resume, pictures };
  };
};
