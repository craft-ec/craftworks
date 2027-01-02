// VOTE, an app (`#/vote`, a space's `#/s/<space>/vote`): collective decisions (ARCHITECTURE §7, Vote). UI only, over
// the shared parts — its records and their one tally are `vote-tally`'s, every record an ITEM (`items`, `kinds`):
// - POLLS: one question, its options (single or multiple choice), open or closed, results shown live or after it
//   closes. Yours (who may answer = its audience and its `vote` rule: `audience`, `roles.mayWrite`), or a space's
//   (its members, as the space's `vote` policy for the `vote` domain allows).
// - PROPOSALS (a space's): Yes / No / Abstain; each member votes directly or DELEGATES (to another member, global per
//   space in v1, transitive — `vote-tally.resolve`); a direct vote overrides one's delegation. FINALIZED by the
//   proposer or an admin: the result and a snapshot of what it counted; later records change nothing. An OUTCOME (a
//   role granted or assigned, a policy set) is applied, once passed, as the space's own act by a member who may do that
//   act — by the first such member whose page opens it (or presses Apply); nobody with that right online: it waits,
//   shown "passed — waiting to be applied", until one opens Vote (no delegate does it with no page open).
// - THE DELEGATION screen (your delegate in this space: change, revoke) and the DELEGATION GRAPH (who delegates to whom,
//   ending at each direct vote; a proposal's, with its choices).
// PERSONAL view (`#/vote`): your polls, and the open proposals of every space you are in that uses Vote, with your part
// in each. Telemetry is the loader's collector's.
export async function mount(ctx, el) {
  const [items, theme, V, directory, space, roles] = await Promise.all(["items", "theme", "vote-tally", "directory", "space", "roles"].map(n => ctx.require(n)));
  const { h, icon, row, back, head } = theme;
  el.innerHTML = `
    <style>@layer apps {
      .vt { padding: var(--cw-space-3) var(--cw-gutter); display: grid; gap: var(--cw-space-5); }
      .vt h2, .vt h3 { margin: 0; }
      .vt section { display: grid; gap: var(--cw-space-1); }
      .vt section > h2, .vt h3 { font-size: var(--cw-text-lg); }
      /* ONE VOTE's page, and a maker: a reading column. */
      .vt .page { display: grid; gap: var(--cw-space-4); max-width: 680px; }
      .vt .page h1 { margin: 0; overflow-wrap: anywhere; }
      .vt .chip { display: inline-flex; align-items: center; border-radius: var(--cw-radius-pill); padding: 2px 10px; font-size: var(--cw-text-xs); font-weight: 600; background: var(--cw-hover); color: var(--cw-muted); white-space: nowrap; }
      .vt .chip.open { background: var(--cw-accent-soft); color: var(--cw-accent); }
      .vt .by { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: center; color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 6px 0 0; }
      .vt .s, .vt .none, .vt .help { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; }
      .vt .said { color: var(--cw-danger); margin: 0; font-size: var(--cw-text-sm); }
      .vt .said:empty { display: none; }
      .vt .you { padding: 10px var(--cw-space-3); border-radius: var(--cw-radius-sm); background: var(--cw-accent-soft); margin: 0; }
      .vt .tools { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
      .vt .tools .cw-back { margin-right: auto; }
      .vt .opt { display: flex; gap: 10px; align-items: center; }
      .vt .opt input { width: 18px; height: 18px; margin: 0; accent-color: var(--cw-accent); flex: none; }
      .vt .box { display: grid; gap: var(--cw-space-3); padding-top: var(--cw-space-4); border-top: 1px solid var(--cw-line); }
      /* A CHOICE: the whole row chooses it; its share of the votes fills it. */
      .vt .choices { display: grid; gap: var(--cw-space-2); }
      .vt .choice { position: relative; isolation: isolate; display: flex; align-items: center; gap: 12px; padding: 13px var(--cw-space-4); border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); overflow: hidden; }
      .vt .choice > i { position: absolute; z-index: -1; inset: 0 auto 0 0; background: var(--cw-accent-soft); }
      .vt .choice > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
      .vt .choice > b { font-variant-numeric: tabular-nums; }
      .vt .choice > small { color: var(--cw-muted); font-size: var(--cw-text-sm); min-width: 3.5em; text-align: right; }
      .vt .choice input { width: 18px; height: 18px; margin: 0; accent-color: var(--cw-accent); flex: none; }
      .vt label.choice { cursor: pointer; }
      .vt label.choice:hover, .vt .choice:has(input:checked) { border-color: var(--cw-accent); }
      .vt .cast { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--cw-space-2); }
      .vt .box > select, .vt .parts label > select { width: 100%; box-sizing: border-box; padding: 9px 12px; }
      .vt .parts { display: grid; gap: var(--cw-space-3); } .vt .parts:empty { display: none; }
      .vt .graph { overflow-x: auto; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); }
      .vt .graph svg text { font: 12px var(--cw-font); fill: var(--cw-fg); }
      .vt .graph .n rect { fill: var(--cw-bg); stroke: var(--cw-line); }
      .vt .graph .n.dead rect { stroke-dasharray: 4 3; }
      .vt .graph .c rect { fill: var(--cw-accent); } .vt .graph .c text { fill: var(--cw-accent-fg); font-weight: 600; }
      .vt .graph path { stroke: var(--cw-muted); fill: none; }
    }</style>
    <div class="vt"></div>`;
  const outer = el.querySelector(".vt");
  // Where a page draws: the view's box being built (`ctx.view` render), or the page itself for a maker.
  let root = outer;
  const me = await space.me();
  const refIn = s => decodeURIComponent(s.slice(2));
  const fail = (said, e) => (said.textContent = ctx.say(e));
  const WORD = { yes: "Yes", no: "No", abstain: "Abstain" };
  // NAMES, read once per draw (the graph and the sentences are text, not elements).
  const names = new Map();
  const learnNames = dids => Promise.all([...new Set(dids)].filter(d => !names.has(d)).map(async d => names.set(d, await ctx.optional("vote: directory.name", directory.name(d), () => directory.shown(d)))));
  const nameOf = d => (d === me ? "you" : (names.get(d) ?? directory.shown(d)));
  // CHOICES with what each has (`counts` null: not shown yet), each led by its input where one is given.
  const choices = (names, counts, of, inputs = null) =>
    h("div", { className: "choices" }, ...names.map((c, i) => {
      const k = counts?.[c] ?? 0;
      const share = Math.round((100 * k) / Math.max(1, of ?? 0));
      return h(inputs ? "label" : "div", { className: "choice" }, counts ? h("i", { style: `width:${share}%` }) : null, inputs?.[i] ?? null, h("span", { textContent: c }), counts ? h("b", { textContent: String(k) }) : null, counts ? h("small", { textContent: `${share}%` }) : null);
    }));
  const chip = (text, open = false) => h("span", { className: `chip${open ? " open" : ""}`, textContent: text });
  const people = (n, does) => `${n} ${n === 1 ? "person" : "people"} ${does}`;

  // ONE ITEM read where it is: a space this person is in, or from outside (a person's).
  async function getItem(ref) {
    const it = await items.get.strict(ref); // (not answered yet: the view says so and reads again)
    return it && ["poll", "proposal"].includes(it.kind) ? it : null;
  }

  // ── POLLS ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  // ITS NUMBERS, and its use counted (`usage`), as any item's page.
  async function used(page, it, tools) {
    tools.append((await ctx.require("item-stats")).button(it));
    ctx.background("vote: its use", ctx.require("usage").then(u => u.onPage(page, it.ref, { kind: it.kind, title: it.title ?? null })));
  }
  async function pollPage(poll, at) {
    const v = await V.pollView(poll);
    const said = h("p", { className: "said" });
    const m = v.meta;
    const page = h("div", { className: "page" });
    const tools = h("div", { className: "tools" }, back(at.base, "Votes"));
    if (poll.by === me) {
      const flip = h("button", { type: "button", className: "cw-btn", textContent: m.open ? "Close the poll" : "Reopen" });
      const run = theme.action(flip, () => V.setOpen(poll, !m.open), { busy: "Saving…" });
      flip.onclick = () => run().then(() => draw(), e => fail(said, e));
      tools.append(flip);
    }
    tools.append(h("button", { type: "button", className: "cw-btn", textContent: "Copy link", onclick: e => theme.copy(items.linkOf(poll.ref, "poll")).then(() => (e.target.textContent = "Copied"), x => fail(said, x)) }));
    const t = v.tally;
    // RESULTS: live, or once closed (a display rule — every record is readable by the poll's readers: transparent v1).
    const shown = !(m.results === "after" && m.open);
    const counts = shown ? t.counts : null;
    page.append(
      tools,
      said,
      h("div", {}, h("h1", { textContent: poll.title }), h("p", { className: "by" }, chip(m.open ? "Open" : "Closed", m.open), directory.nameEl(poll.by), h("span", { textContent: m.multiple ? "Choose any" : "Choose one" }), !m.open && m.closedAt ? h("span", { textContent: `closed ${theme.at(m.closedAt)}` }) : null)),
    );
    root.replaceChildren(page);
    await used(page, poll, tools);
    if (m.open && v.may) {
      const name = `o-${Math.random().toString(36).slice(2)}`;
      const ins = m.options.map(o => h("input", { type: m.multiple ? "checkbox" : "radio", name, value: o, checked: !!v.mine?.includes(o) }));
      const send = h("button", { type: "submit", className: "cw-btn primary", textContent: v.mine?.length ? "Change my vote" : "Vote" });
      const clear = v.mine?.length ? h("button", { type: "button", className: "cw-btn", textContent: "Withdraw my vote" }) : null;
      const fsaid = h("p", { className: "said" });
      if (!me) (send.type = "button"), (send.textContent = "Log in to vote"), (send.onclick = () => void space.loginNeeded());
      const go = theme.action(send, () => V.vote(poll, ins.filter(i => i.checked).map(i => i.value)), { busy: "Voting…", done: "Voted ✓" });
      const f = h("form", {}, choices(m.options, counts, t.voters, ins), h("div", { className: "tools" }, send, clear), fsaid);
      f.onsubmit = e => (e.preventDefault(), go().then(() => draw(), x => fail(fsaid, x)));
      if (clear) clear.onclick = () => V.vote(poll, []).then(() => draw(), x => fail(fsaid, x));
      page.append(f);
    } else page.append(choices(m.options, counts, t.voters), h("p", { className: "s", textContent: v.mine?.length ? `You voted: ${v.mine.join(", ")}.` : m.open ? "This poll is not open to you." : "You did not vote." }));
    page.append(
      h("p", {
        className: "s",
        textContent: shown
          ? `${people(t.voters, "voted")}${m.open && v.may ? "; your newest vote is the one that counts" : ""}${t.late ? ` · ${t.late} vote(s) after it closed, not counted` : ""}${t.ineligible ? ` · ${t.ineligible} from people it is not open to, not counted` : ""}${t.pending ? ` · ${t.pending} still being checked` : ""}${t.invalid ? ` · ${t.invalid} not valid choices` : ""}`
          : "Results are shown when the poll closes.",
      }),
    );
  }
  async function pollMaker(at) {
    const sp = at.space ?? null;
    if (sp) {
      const r = await roles.of(sp);
      await r.settled;
      if (!(await r.allowsIn("post", me, "vote"))) return root.replaceChildren(theme.state(`${space.shown(sp)} does not let you make polls here (its policy).`));
    }
    const q = h("input", { type: "text", name: "question", maxLength: 300 });
    const opts = h("textarea", { rows: 5, name: "options" });
    const multiple = h("input", { type: "checkbox" });
    const results = h("select", {}, h("option", { value: "live", textContent: "Results shown live" }), h("option", { value: "after", textContent: "Results shown after it closes" }));
    const who = await (await ctx.require("audience")).picker({ space: sp, kind: "poll" });
    const save = h("button", { type: "submit", className: "cw-btn primary" });
    const words = theme.publishes(save, who);
    const said = h("p", { className: "said" });
    const run = theme.action(save, () => V.createPoll({ board: sp?.id ?? null, question: q.value, options: opts.value.split("\n"), multiple: multiple.checked, results: results.value, audience: who.value(), write: who.write() }), words);
    root.replaceChildren(theme.make({
      back: [at.base, "Votes"],
      title: "New poll",
      sub: sp ? `In ${space.shown(sp)}` : null,
      parts: [theme.field("Question", q), theme.field("Options", opts, "One on each line, two or more."), h("label", { className: "opt" }, multiple, "Let people choose several"), theme.field("Results", results), h("p", { className: "help", textContent: "Whoever can see it and interact with it may vote. One vote per account; the newest counts." })],
      who,
      go: save,
      cancel: at.base,
      said,
      submit: () => run().then(ref => (location.hash = at.href(`p/${encodeURIComponent(ref)}`)), x => fail(said, x)),
    }));
  }

  // ── PROPOSALS ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const spaceOfRef = async ref => (await V.spaceOf(ref)) ?? null;
  async function proposalPage(p, at) {
    const sp = await spaceOfRef(p.ref);
    if (!sp) return root.replaceChildren(theme.state("A proposal is a space's: you are not in this one."));
    const S = await V.inSpace(sp);
    let v = await S.proposalView(p);
    await learnNames([...S.members, p.by, ...(v.final ? [v.final.by] : []), ...(v.outcome?.did ? [v.outcome.did] : [])]);
    // THE OUTCOME applied by the first page of one who may (`mayApply`) — once finalized PASSED and checked.
    if (v.outcome && v.final?.final.result.passed && !v.applied && v.mayApply && !["forged", "mismatch"].includes(v.verified?.status)) {
      await S.applyOutcome(p).catch(e => ctx.failed("vote", e, `applying ${p.ref}'s outcome: ${e.message}`));
      v = await (await V.inSpace(sp)).proposalView(p);
    }
    const said = h("p", { className: "said" });
    const res = v.result;
    const status = v.final ? (res.passed ? "Passed" : "Not passed") : "Open";
    const page = h("div", { className: "page" });
    root.replaceChildren(page);
    page.append(...[
      h("div", { className: "tools" }, back(at.base, "Votes"), h("a", { className: "cw-btn", href: at.href(`g/${encodeURIComponent(p.ref)}`), textContent: "Who votes through whom" }), h("a", { className: "cw-btn", href: at.href("delegation"), textContent: "Your delegation" })),
      said,
      h("div", {}, h("h1", { textContent: p.title }), h("p", { className: "by" }, chip(status, !v.final || res.passed), directory.nameEl(p.by), h("span", { textContent: `${people(v.electorate.length, "may vote")}, at least ${res.quorum} must` }))),
      p.body ? h("p", { textContent: p.body, style: "white-space:pre-wrap" }) : null,
      h("p", { className: "s", textContent: `If it passes: ${V.outcomeText(v.outcome, nameOf)}.` }),
      h("p", { className: "you", textContent: v.tally.resolution.has(me) ? V.participation(me, v.tally.resolution, nameOf) : "You may not vote on this proposal." }),
    ].filter(Boolean));
    await used(page, p, page.firstElementChild);
    if (v.mayVote) {
      const cast = h("div", { className: "cast" });
      let withdraw = null;
      for (const c of [...V.CHOICES, null]) {
        if (c === null && !v.mine) continue;
        const b = h("button", { type: "button", className: `cw-btn${c ? " big" : ""}${v.mine === c ? " primary" : ""}`, textContent: c ? WORD[c] : "Withdraw my vote" });
        const run = theme.action(b, () => V.vote(p, c), { busy: "Voting…" });
        b.onclick = () => run().then(() => draw(), e => fail(said, e));
        if (c) cast.append(b);
        else withdraw = b;
      }
      page.append(h("div", { className: "box" }, h("h3", { textContent: v.mine ? "Your vote" : "Vote" }), cast, h("p", { className: "help", textContent: "Voting yourself overrides your delegation here. You may change it until the result is final." }), withdraw ? h("div", {}, withdraw) : null));
    }
    const counts = { [WORD.yes]: res.yes, [WORD.no]: res.no, [WORD.abstain]: res.abstain };
    const box = h("div", { className: "box" }, h("h3", { textContent: v.final ? "Final result" : "So far" }), choices(Object.keys(counts), counts, res.electorate));
    if (v.final) {
      const st = { verified: "checked here: the same result from the records it names", partial: `not all its records are here yet (${v.verified?.missing} missing) — shown as recorded`, mismatch: "DOES NOT CHECK: its records give another result", forged: "DOES NOT CHECK: its hash does not match what it says" }[v.verified?.status] ?? "";
      box.append(h("p", { className: "s" }, "Finalized by ", directory.nameEl(v.final.by), ` on ${theme.at(v.final.at)} over ${v.final.final.inputs.length} record(s) of ${v.final.final.electorate.length} member(s) · snapshot ${v.final.final.hash.slice(0, 16)}… · ${st}`));
      const liveRes = v.tally.result;
      if (liveRes.yes !== res.yes || liveRes.no !== res.no || liveRes.abstain !== res.abstain) box.append(h("p", { className: "s", textContent: `Written since (not counted): today it would be ${liveRes.yes} yes · ${liveRes.no} no · ${liveRes.abstain} abstain.` }));
    } else box.append(h("p", { className: "s", textContent: `${res.yes + res.no + res.abstain} of ${res.electorate} count — directly or through their delegates; passes with more yes than no and at least ${res.quorum} vote(s).` }));
    page.append(box);
    if (v.mayFinalize) {
      const fin = h("button", { type: "button", className: "cw-btn primary", textContent: "Finalize now" });
      const run = theme.action(fin, () => S.finalize(p), { busy: "Finalizing…" });
      fin.onclick = async () => (await theme.ask(fin, { text: "Finalize: the result is fixed as it is now; later votes and delegations change nothing.", ok: "Finalize" })) && run().then(() => draw(), e => fail(said, e));
      page.append(h("div", { className: "tools" }, fin, h("span", { className: "s", textContent: "Its proposer or an admin finalizes." })));
    }
    if (v.outcome) {
      const o = h("div", { className: "box" }, h("h3", { textContent: "Outcome" }), h("p", { textContent: V.outcomeText(v.outcome, nameOf) }));
      if (v.applied) o.append(h("p", { className: "s" }, "✓ Applied by ", directory.nameEl(v.applied.by), ` (the space's act, ${theme.at(v.applied.at)}).`));
      else if (!v.final) o.append(h("p", { className: "s", textContent: "Applied once it is finalized as passed." }));
      else if (!res.passed) o.append(h("p", { className: "s", textContent: "Not applied: it did not pass." }));
      else if (v.mayApply) {
        const b = h("button", { type: "button", className: "cw-btn primary", textContent: "Apply it" });
        const run = theme.action(b, () => S.applyOutcome(p), { busy: "Applying…" });
        b.onclick = () => run().then(() => draw(), e => fail(said, e));
        o.append(b);
      } else o.append(h("p", { className: "s", textContent: "Passed — waiting to be applied: a member who may do this act applies it when they open Vote (nobody with that right has yet)." }));
      page.append(o);
    }
  }
  async function proposalMaker(at) {
    const sp = at.space;
    const S = await V.inSpace(sp);
    if (!S.mayPropose) return root.replaceChildren(theme.state(`${space.shown(sp)} does not let you make proposals here (its policy).`));
    await learnNames(S.members);
    const title = h("input", { type: "text", maxLength: 300 });
    const body = h("textarea", { rows: 5 });
    const quorum = h("input", { type: "number", min: 1, value: 1 });
    const memberSel = () => h("select", {}, ...S.members.map(d => h("option", { value: d, textContent: nameOf(d) })));
    const kind = h("select", {}, h("option", { value: "", textContent: "No outcome (a decision only)" }), h("option", { value: "grant", textContent: "Make a member an admin, or a member again" }), h("option", { value: "assign", textContent: "Give or take back one of the space's roles" }), h("option", { value: "policy", textContent: "Set who may do something (a policy)" }));
    const parts = h("div", { className: "parts" });
    let read = () => null;
    kind.onchange = () => {
      const k = kind.value;
      if (!k) return (parts.replaceChildren(), (read = () => null));
      if (k === "grant") {
        const who = memberSel();
        const role = h("select", {}, h("option", { value: "admin", textContent: "an admin" }), h("option", { value: "member", textContent: "a member (not admin)" }));
        parts.replaceChildren(theme.field("Member", who), theme.field("Becomes", role), h("p", { className: "help", textContent: "Applied by the space's owner (only the owner grants admin)." }));
        read = () => ({ act: "grant", did: who.value, role: role.value });
      } else if (k === "assign") {
        const who = memberSel();
        const rs = S.roles;
        const role = h("select", {}, ...rs.map(x => h("option", { value: x.id, textContent: x.name })));
        const on = h("select", {}, h("option", { value: "1", textContent: "give it" }), h("option", { value: "", textContent: "take it back" }));
        parts.replaceChildren(rs.length ? h("div", { className: "parts" }, theme.field("Member", who), theme.field("Role", role), theme.field("What to do", on)) : h("p", { className: "none", textContent: "This space has no roles of its own yet (Settings → Roles)." }));
        read = () => (rs.length ? { act: "assign", did: who.value, role: role.value, on: !!on.value } : null);
      } else {
        const path = h("select", {}, h("option", { value: "", textContent: "the whole space" }), ...S.domains.map(d => h("option", { value: d, textContent: d })));
        const action = h("select", {}, ...["post", "comment", "vote", "edit", "read", "join", "invite"].map(a => h("option", { value: a, textContent: a })));
        const who = h("select", {}, ...["members", "admins", "owner", "anyone", "nobody", ...S.roles.map(x => `role:${x.id}`)].map(w => h("option", { value: w, textContent: w })));
        parts.replaceChildren(theme.field("Where", path), theme.field("Who may", action), theme.field("Becomes", who), h("p", { className: "help", textContent: "Applied by a member who may change the space's apps and policies (who may read: the owner)." }));
        read = () => ({ act: "policy", path: path.value, action: action.value, who: who.value });
      }
    };
    const save = h("button", { type: "submit", className: "cw-btn primary", textContent: "Publish" });
    const said = h("p", { className: "said" });
    const run = theme.action(save, () => S.propose({ title: title.value, body: body.value, quorum: quorum.value, action: read() }), { busy: "Publishing…", done: "Published ✓" });
    root.replaceChildren(theme.make({
      back: [at.base, "Votes"],
      title: "New proposal",
      sub: `In ${space.shown(sp)}`,
      parts: [theme.field("What is proposed", title), theme.field("Why (optional)", body), theme.field("How many must vote for it to count", quorum), theme.field("If it passes", kind), parts, h("p", { className: "help", textContent: `The members of ${space.shown(sp)} who may vote there decide, themselves or through the member they delegate to.` })],
      who: (await ctx.require("audience")).fixed("members"),
      go: save,
      cancel: at.base,
      said,
      submit: () => run().then(ref => (location.hash = at.href(`p/${encodeURIComponent(ref)}`)), x => fail(said, x)),
    }));
  }

  // ── DELEGATION ────────────────────────────────────────────────────────────────────────────────────────────────────
  async function delegationPage(at) {
    const S = await V.inSpace(at.space);
    await learnNames(S.members);
    const cur = S.delegation;
    const dels = S.delegations;
    const toMe = [...dels].filter(([, to]) => to === me).map(([by]) => by);
    const sel = h("select", {}, ...S.members.filter(d => d !== me).map(d => h("option", { value: d, textContent: nameOf(d), selected: d === cur })));
    const said = h("p", { className: "said" });
    const save = h("button", { type: "button", className: "cw-btn primary", textContent: cur ? "Change my delegate" : "Delegate" });
    const run = theme.action(save, () => S.delegate(sel.value), { busy: "Saving…" });
    save.onclick = () => run().then(() => draw(), e => fail(said, e));
    const revoke = cur ? h("button", { type: "button", className: "cw-btn", textContent: "Revoke my delegation" }) : null;
    if (revoke) revoke.onclick = () => S.delegate(null).then(() => draw(), e => fail(said, e));
    root.replaceChildren(h("div", { className: "page" },
      back(at.base, "Votes"),
      head("Your delegation", { sub: `In ${space.shown(at.space)}: who votes for you when you do not`, acts: [h("a", { className: "cw-btn", href: at.href("graph"), textContent: "Who votes through whom" })] }),
      h("p", { className: "you", textContent: cur ? `Your vote is delegated to ${nameOf(cur)} on every proposal here where you do not vote yourself.` : "You do not delegate: only your own votes count." }),
      h("div", { className: "box" }, h("h3", { textContent: "Delegate to" }), sel, h("div", { className: "tools" }, save, revoke), said, h("p", { className: "help", textContent: `Transitive: if they delegate too, your vote follows (up to ${V.DEPTH} steps) to the first who votes; a circle nobody on it votes in counts for nothing. Your direct vote on a proposal always overrides this. Every member sees who delegates to whom.` })),
      h("div", { className: "box" }, h("h3", { textContent: "Who delegates to you" }), toMe.length ? h("p", {}, toMe.map(nameOf).join(", ")) : h("p", { className: "none", textContent: "Nobody yet." })),
    ));
  }
  // THE GRAPH: arrows from delegators to their delegates, ending at each direct vote (a proposal's), or at whoever the
  // chains end at (the space's delegations alone). Plain SVG: columns by steps to the vote.
  async function graphPage(at, ref) {
    const S = await V.inSpace(at.space);
    const p = ref ? await getItem(ref) : null;
    const v = p ? await S.proposalView(p) : null;
    const dels = v ? v.tally.delegations : S.delegations;
    const resolution = v ? v.tally.resolution : V.delegationChains(S.members, dels);
    const g = V.graphOf(resolution, dels);
    await learnNames(g.nodes.map(n => n.did));
    const W = 150, H = 26, GX = 70, GY = 14, PAD = 12;
    const cols = g.cols + (v ? 1 : 0);
    const dead = g.nodes.filter(n => n.col < 0);
    const live = g.nodes.filter(n => n.col >= 0);
    const rowsOf = c => live.filter(n => n.col === c).length;
    const maxRows = Math.max(1, ...[...Array(g.cols)].map((_, c) => rowsOf(c)), v ? 3 : 0);
    const x = col => PAD + (g.cols - 1 - col) * (W + GX);
    const y = row => PAD + row * (H + GY);
    const pos = new Map();
    for (const n of live) pos.set(n.did, { x: x(n.col), y: y(n.row) });
    const deadTop = y(maxRows) + 24;
    dead.forEach((n, i) => pos.set(n.did, { x: PAD + (i % Math.max(1, cols)) * (W + GX), y: deadTop + Math.floor(i / Math.max(1, cols)) * (H + GY) }));
    const choiceX = PAD + g.cols * (W + GX);
    const choiceY = c => y(V.CHOICES.indexOf(c));
    const width = PAD * 2 + cols * (W + GX);
    const height = (dead.length ? deadTop + Math.ceil(dead.length / Math.max(1, cols)) * (H + GY) + 20 : y(maxRows)) + PAD;
    const NS = "http://www.w3.org/2000/svg";
    const s = (tag, attrs = {}, ...kids) => {
      const e = document.createElementNS(NS, tag);
      for (const [k, val] of Object.entries(attrs)) e.setAttribute(k, val);
      e.append(...kids.filter(Boolean));
      return e;
    };
    const svg = s("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "Delegation graph" });
    svg.append(s("defs", {}, s("marker", { id: "vt-arrow", viewBox: "0 0 10 10", refX: 10, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" }, s("path", { d: "M0,0 L10,5 L0,10 z", style: "fill:var(--cw-muted)" }))));
    const arrow = (a, b) => svg.append(s("path", { d: `M${a.x + W},${a.y + H / 2} C${a.x + W + GX / 2},${a.y + H / 2} ${b.x - GX / 2},${b.y + H / 2} ${b.x},${b.y + H / 2}`, "marker-end": "url(#vt-arrow)" }));
    for (const e of g.edges) if (pos.has(e.from) && pos.has(e.to)) arrow(pos.get(e.from), pos.get(e.to));
    if (v) {
      for (const n of live.filter(n => n.how === "direct")) arrow(pos.get(n.did), { x: choiceX, y: choiceY(n.choice) });
      V.CHOICES.forEach(c => svg.append(s("g", { class: "c" }, s("rect", { x: choiceX, y: choiceY(c), width: W, height: H, rx: 6 }), s("text", { x: choiceX + 10, y: choiceY(c) + 17 }, `${WORD[c]} (${v.tally.result[c]})`))));
    }
    for (const n of g.nodes) {
      const at_ = pos.get(n.did);
      const label = `${nameOf(n.did)}${n.how === "cycle" ? " ⟲" : n.how === "depth" ? " (too deep)" : n.how === "stuck" ? " (no vote)" : n.how === "outside" ? " (not voting)" : ""}`;
      svg.append(s("g", { class: `n${n.col < 0 ? " dead" : ""}` }, s("title", {}, `${nameOf(n.did)}: ${n.how}${n.choice ? ` — ${WORD[n.choice]}` : ""}`), s("rect", { x: at_.x, y: at_.y, width: W, height: H, rx: 6 }), s("text", { x: at_.x + 8, y: at_.y + 17 }, label.length > 22 ? `${label.slice(0, 21)}…` : label)));
    }
    if (dead.length) svg.append(s("text", { x: PAD, y: deadTop - 8 }, "Counting for nothing (a circle, a chain that ends without a vote, or too long):"));
    root.replaceChildren(
      h("div", { className: "tools" }, back(p ? at.href(`p/${encodeURIComponent(p.ref)}`) : at.base, p ? "The proposal" : "Votes"), h("a", { className: "cw-btn", href: at.href("delegation"), textContent: "Your delegation" })),
      head("Who votes through whom", { sub: p ? p.title : space.shown(at.space) }),
      h("p", { className: "s", textContent: p ? "Each arrow: a member's vote carried to their delegate, ending at a direct vote (right). A direct vote overrides the voter's own delegation." : "Each arrow: a member's delegation. Who it reaches on a proposal depends on who votes there: open a proposal for its graph." }),
      g.nodes.length ? h("div", { className: "graph" }, svg) : h("p", { className: "none", textContent: "Nobody has voted or delegated yet." }),
    );
  }

  // ── LISTS ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  const pollCard = (p, at) => {
    const m = V.normalizePoll(p.meta);
    return row({ pic: icon("vote"), name: p.title, sub: [m.options.join(" · "), at.others ? h("span", {}, " · ", directory.nameEl(p.by)) : null].filter(Boolean), end: [chip(m.open ? "Open" : "Closed", m.open)], href: at.href(`p/${encodeURIComponent(p.ref)}`) });
  };
  const savedProposal = p => row({ pic: icon("people"), name: p.title, sub: [h("span", {}, "Proposal · ", directory.nameEl(p.by))], href: items.pageOf(p.ref, p.kind) });
  async function proposalCards(S, at, { openOnly = false } = {}) {
    const out = [];
    for (const p of S.proposals) {
      const v = await S.proposalView(p);
      if (openOnly && v.final) continue;
      const r = v.result;
      out.push(
        row({
          pic: icon("people"),
          name: p.title,
          sub: `${at.who === "mine" ? `${space.shown(S.sp)} · ` : ""}${r.yes} yes, ${r.no} no, ${r.abstain} abstain · ${v.tally.resolution.has(me) ? V.participation(me, v.tally.resolution, nameOf) : "You may not vote on it."}`,
          end: [chip(v.final ? (r.passed ? "Passed" : "Not passed") : "Open", !v.final || r.passed)],
          href: `#/s/${S.sp.id}/vote/p/${encodeURIComponent(p.ref)}`,
        }),
      );
    }
    return out;
  }
  async function list(at) {
    const body = h("div", { style: "display:contents" }, theme.loading("Votes…"));
    const section = (title, rows, none) => h("section", {}, title ? h("h2", { textContent: title }) : null, rows.length ? h("div", { className: "cw-rows" }, ...rows) : h("p", { className: "none", textContent: none }));
    const made = (name, sub, primary = true) => h("a", { className: `cw-btn${primary ? " primary" : ""}`, href: at.who === "space" ? at.href(sub) : `#/vote/${sub}` }, icon("plus"), name);
    root.replaceChildren(body);
    if (at.who === "space") {
      const S = await V.inSpace(at.space);
      await learnNames([...S.members, ...S.proposals.map(p => p.by)]);
      const cur = S.delegation;
      const props = await proposalCards(S, at);
      const polls = S.polls;
      if (!props.length && !polls.length)
        return body.replaceChildren(head(space.shown(at.space), { sub: "Polls and proposals", acts: at.outside ? [] : [made("New proposal", "new-proposal", false)] }), theme.state("No polls or proposals yet.", { icon: "vote", act: at.outside ? null : made("New poll", "new-poll") }));
      body.replaceChildren(
        ...[
          // (Read from outside — not a member, a guest: nothing of a member's to make or delegate.)
          head(space.shown(at.space), { sub: "Polls and proposals", acts: at.outside ? [] : [made("New poll", "new-poll", false), made("New proposal", "new-proposal")] }),
          at.outside ? null : h("p", { className: "you" }, cur ? `${nameOf(cur)} votes for you where you do not vote yourself. ` : "Only your own votes count: nobody votes for you. ", h("a", { href: at.href("delegation"), textContent: "Change" })),
          section("Proposals", props, "No proposals yet."),
          section("Polls", polls.map(p => pollCard(p, at)), "No polls yet."),
        ].filter(Boolean),
      );
      return;
    }
    const mine = at.who === "mine" && !at.others && !at.shared;
    // YOURS (and those for your followers or friends: your circles' places), or a PERSON's.
    // (Saved: the proposals too, each opened in its space.)
    let polls = await at.read({ kinds: at.saved ? ["poll", "proposal"] : ["poll"] });
    if (mine) {
      const circles = (await space.mine()).filter(s => s.circle && space.madeBy(s, me));
      if (circles.length) polls = [...polls, ...(await items.inPlaces({ spaces: circles }, "poll", { withVotes: false }))];
    }
    const seen = new Set();
    polls = polls.filter(p => (p.kind === "poll" || at.saved) && !seen.has(p.ref) && seen.add(p.ref));
    if (!at.saved) polls.sort((await ctx.require("kinds")).newer);
    const parts = [
      head(at.who === "person" ? "Their polls" : mine ? "Your polls" : at.title, { sub: at.discover ? "Public polls" : null, acts: mine && polls.length ? [made("New poll", "new-poll")] : [] }),
      polls.length ? section(null, polls.map(p => (p.kind === "proposal" ? savedProposal(p) : pollCard(p, at)))) : theme.state(mine ? "You have asked nothing yet." : "No polls.", { icon: "vote", act: mine ? made("New poll", "new-poll") : null }),
    ];
    // The PERSONAL view gathers: every space you are in that uses Vote — its open proposals, your part in each.
    if (mine) {
      const withVote = [];
      for (const sp of (await space.mine()).filter(s => !s.circle)) {
        const r = await roles.of(sp);
        if (r && (await ctx.optional("vote: r.settled.then", Promise.resolve(r.settled).then(() => true), () => false)) && (await r.apps()).includes("vote")) withVote.push(sp);
      }
      const cards = [];
      for (const sp of withVote) {
        const S = await ctx.optional("vote: V.inSpace", V.inSpace(sp), () => null);
        if (!S) continue;
        await learnNames([...S.delegations.values()].filter(Boolean));
        cards.push(...(await proposalCards(S, at, { openOnly: true })));
      }
      if (withVote.length) parts.push(section("Open proposals in your spaces", cards, "None open."));
    }
    body.replaceChildren(...parts);
  }

  async function draw() {
    let at;
    try {
      at = await (await ctx.require("where")).of({ kind: "poll", kinds: ["poll", "proposal"], app: "vote" });
    } catch (e) {
      return outer.replaceChildren(theme.state(ctx.say(e), { failed: true }));
    }
    const s = at.sub;
    // A space this person is IN (read from outside: its public polls and proposals, nothing of a member's to do).
    const inSp = at.who === "space" && !at.outside;
    at.tabs(inSp ? [{ label: "Delegation", href: at.href("delegation"), on: s === "delegation", here: true }, { label: "Graph", href: at.href("graph"), on: s === "graph", here: true }] : [], { yoursOn: !s, ...(at.who === "mine" || inSp ? { create: { label: "New poll", href: inSp ? at.href("new-poll") : "#/vote/new-poll", on: s === "new-poll" } } : {}) });
    view?.stop();
    view = null;
    // A MAKER (a poll, a proposal): drawn once — never again under its writer.
    if (inSp && s === "new-proposal") return void ((root = outer), await proposalMaker(at).catch(e => outer.replaceChildren(h("p", { className: "said", textContent: ctx.say(e) }))));
    if (s === "new-poll" && (at.who === "mine" || inSp)) return void ((root = outer), await pollMaker(at).catch(e => outer.replaceChildren(h("p", { className: "said", textContent: ctx.say(e) }))));
    // EVERY OTHER PAGE: a VIEW (`ctx.view`, render form) — built, and built again when votes or polls change (another
    // member's vote, a finalization), put in place only when it differs and never while a choice is being made.
    view = ctx.view(outer, {
      render: async () => {
        const box = h("div", { style: "display:contents" });
        root = box;
        if (s.startsWith("p/")) {
          const it = await getItem(refIn(s));
          if (!it) return theme.state("This is not there, or not yours to see.");
          await (it.kind === "poll" ? pollPage(it, at) : proposalPage(it, at));
        } else if (inSp && s.startsWith("g/")) await graphPage(at, refIn(s));
        else if (inSp && s === "graph") await graphPage(at, null);
        else if (inSp && s === "delegation") await delegationPage(at);
        else await list(at);
        return box;
      },
      looks: { loading: () => theme.loading("Opening the poll and its votes…") },
    });
  }
  let view = null;
  await draw();
  (await ctx.require("where")).onMove(el, () => draw());
}
