// BUILDER AGENT, a part of `builder-editor`: AN AI AGENT LET INTO THIS DRAFT, while the person watches. It may read how a
// site is written, read this one, and change it — nothing else has a name here: not the account, not another item, not
// publishing. A change is taken over only if all of it is right (`site-text`), and is one step of Undo. It asks from the
// command line (`site-agent`: the connector, by a code used once) or, an agent in the browser, in the command box.
// Let in by the person, for this draft, until Stop or the draft is closed.
export const start = async ctx => {
  const [B, text, line] = await Promise.all(["site-build", "site-text", "site-agent"].map(n => ctx.require(n)));
  const { esc } = B;
  return our => {
    const { $, change, dialog } = our;
    let done = ""; // what it did last

    // WHAT CHANGED, and where: for the person, and for the agent.
    const flat = (site, by = new Map()) => {
      const go = (n, where, g) => (our.M.inheritedSame(site, g, n) || by.set(n.id, [text.canon(n), where]), n.kids?.forEach(k => go(k, where, g)));
      for (const p of [site.master, ...site.layouts, ...site.pages]) p.kids.forEach(k => go(k, p.name, p)), by.set(`page ${p.id}`, [JSON.stringify([p.name, p.under ?? "", p.menu ?? "", p.about ?? "", p.cat ?? "", p.tags ?? [], text.canon({ s: p.s ?? {} }), p.css ?? ""]), p.name]);
      for (const p of Object.values(site.parts)) go(p.root, p.name);
      by.set("the site", [JSON.stringify([site.name, site.colors, site.fonts, site.css, site.styles, site.listing]), "the whole site"]);
      return by;
    };
    function changed(site) {
      const [a, b] = [flat(our.site), flat(site)];
      const ids = [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k)?.[0] !== b.get(k)?.[0]);
      return { n: ids.length, where: [...new Set(ids.map(k => (b.get(k) ?? a.get(k))[1]))], first: ids.find(k => /^n\d/.test(k) && b.has(k)) };
    }
    function edited(edits) {
      let s = text.toText(our.site);
      const wrong = [];
      edits.forEach((e, i) => {
        const at = typeof e?.old === "string" && e.old ? s.split(e.old).length - 1 : 0;
        if (at !== 1) wrong.push(`edits[${i}]: its "old" is there ${at === 0 ? "nowhere, read the site again" : `${at} times, give more of what is around it`}`);
        else s = s.replace(e.old, () => String(e.new ?? ""));
      });
      return { s, wrong };
    }
    const ASKED = {
      hello: () => ({ done: `Let into “${our.site.name}”` }),
      guide: async () => ({ guide: new TextDecoder().decode(await ctx.require("site-guide")) }),
      read: () => ({ site: text.toText(our.site) }),
      change(q) {
        const { s, wrong } = Array.isArray(q.edits) ? edited(q.edits.slice(0, 200)) : { s: String(q.site ?? ""), wrong: q.site ? [] : ['give "edits", or the whole "site"'] };
        if (wrong.length) return { wrong };
        const r = text.fromText(s, our.site);
        if (r.wrong.length) return { wrong: r.wrong.slice(0, 40), notes: r.notes.slice(0, 40) };
        const c = changed(r.site);
        if (!c.n) return { done: "Nothing is different", notes: r.notes };
        change(() => {
          our.site = r.site;
          our.cur = our.page().id;
          if (our.sel && !our.find(our.sel)) our.sel = null;
        });
        done = `Changed ${c.n} ${c.n === 1 ? "thing" : "things"} on ${c.where.slice(0, 3).join(", ")}${c.where.length > 3 ? " and more" : ""}`;
        bar();
        if (c.first) our.at(c.first)?.scrollIntoView({ block: "nearest" });
        return { done, notes: r.notes.slice(0, 40) };
      },
    };
    async function answer(q) {
      if (!our.agentIn) return { wrong: ["The person has not let an agent in, or has stopped it"] };
      if (!q || !Object.hasOwn(ASKED, q.do)) return { wrong: [`There is no “${q?.do}”. There is: guide, read, change. Only the person can publish`] };
      if (our.writing) return { wrong: ["The person is writing on the page right now. Try again in a moment"] };
      try {
        return await ASKED[q.do](q);
      } catch (e) {
        return { wrong: [`Builder could not do that: ${await ctx.say(e)}`] };
      }
    }

    // ── SAID ON THE PAGE for as long as it is let in ──
    function bar() {
      let b = our.root.querySelector(".agent");
      if (!our.agentIn) return b?.remove();
      if (!b) {
        b = Object.assign(document.createElement("div"), { className: "agent" });
        b.setAttribute("role", "status");
        our.root.append(b);
      }
      b.innerHTML = `<span>${esc(done || "An agent may change this draft")}</span>${done ? '<button data-do="agentundo">Undo</button>' : ""}<button data-do="agentlet">Code</button><button data-do="agentstop">Stop</button>`;
    }
    const agentIntro = () =>
      dialog(`<h2>Let an agent help</h2><p>An AI agent, such as Claude, can read this site and change it while you watch. You can undo each change.</p><p>It can’t publish. It never gets your account, your keys or your other things.</p><div class="acts"><button class="go" data-do="agentlet">Let it in</button><button data-do="close">Not now</button></div>`);
    const agentUndo = () => ((done = ""), bar(), our.step(our.past, our.future));
    async function agentLet() {
      if (!our.agentIn) {
        our.agentIn = await line.letIn(({ id, q }) => {
          ctx.background("builder: an agent's question", answer(q).then(a => line.replyAgent(id, a)));
          return !our.gone.aborted;
        });
        done = "";
        bar(), our.left();
      }
      dialog(`<h2>An agent may change this draft</h2><h3>From the command line</h3><p>Give the agent this code. It works for this draft only, until you press Stop.</p><code>${esc(our.agentIn)}</code><div class="acts" style="margin:0 0 12px"><button class="go" data-do="agentcode">Copy the code</button></div>
        <p class="note">The first time, save the connector and add it to Claude Code, on the computer where Freenet runs:</p><code>claude mcp add builder -- node ~/Downloads/builder-connector.mjs</code><div class="acts" style="margin:0 0 12px"><button data-do="agentfile">Save the connector</button></div>
        <h3>In the browser</h3><p class="note">An agent that uses your browser can work through a box on this page.</p><div class="acts" style="margin:0"><button data-do="agentbox">Open the command box</button><button data-do="close">Close</button></div>`);
    }
    async function agentOut() {
      if (!our.agentIn) return;
      our.agentIn = null;
      done = "";
      bar();
      if (!our.gone.aborted) our.left(), $(".dlg").open && $(".dlg").close();
      await line.letOut();
    }
    async function agentFile(b) {
      b.disabled = true;
      await ctx.save("builder-connector.mjs", await line.connector());
      Object.assign(b, { disabled: false, textContent: "Saved" });
    }
    const agentBox = () =>
      dialog(`<h2>Command box for an agent</h2><p class="note">Write one command as JSON, then press Run. Start with {"do": "guide"}. Then {"do": "read"} and {"do": "change", "edits": [{"old": "…", "new": "…"}]}.</p><label for="cmd"><b>Command</b></label><textarea id="cmd" class="code" rows="5" spellcheck="false"></textarea><div class="acts" style="margin:8px 0"><button class="go" data-do="agentrun">Run</button><button data-do="close">Close the box</button></div><label for="ans"><b>Answer</b></label><textarea id="ans" class="code" rows="9" readonly></textarea>`);
    async function agentRun() {
      const [cmd, ans] = [$("#cmd"), $("#ans")];
      let q = null;
      try {
        q = JSON.parse(cmd.value);
      } catch (e) {
        return void (ans.value = `Not JSON: ${await ctx.say(e)}`);
      }
      const a = await answer(q);
      ans.value = a.guide ?? a.site ?? JSON.stringify(a, null, 1);
    }
    Object.assign(our, { agentIn: null, agentIntro, agentUndo, agentLet, agentOut, agentFile, agentBox, agentRun });
  };
};
