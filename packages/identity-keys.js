// THE KEYS THIS PAGE ASKS ITS LOGIN PROGRAM FOR, a part of `identity` (packages/identity.js): asked for together, in as few
// messages as can be, and held here until they can change.
export const start = async ctx => our => {
  const { inLane, fault, node } = our;
  const { core, ask } = node;
  // THE KEYS OF TABLES, ASKED FOR TOGETHER: what waits for a place goes in the next message, up to `MOST_KEYS` of them.
  // (12-30, 20 spaces and 238 ms an answer: 80 keys, one a message and four messages at a time, held each page's
  // opening up for 5 s. The node keeps few messages for a busy build, and does not mind how much one asks.)
  const MOST_KEYS = 32;
  const TOGETHER = 15; // ms
  // (ANOTHER SPACE's tables, while the page open is one space's: they go along with what the open page asks, and by
  // themselves only when nothing else is asked. 12-30: Chat asked for its messages' key behind four other spaces'.)
  // (…AND WITH THEM EVERY OTHER SHORT QUESTION OF A START, `call`'s `beside`: 12-30, live v524, Chat: some twenty questions
  // between login and start, one after another, 0.3 to 0.6 s each.)
  const keyAsks = []; // { id, frames, what, res, rej }
  const keysLater = [];
  // (…and the page's own journal's, `moves-<day>`: nobody waits for it.)
  const journal = table => /^moves-\d/.test(table);
  // (THE ONE ON SCREEN: the space open, or in Chat the conversation or River room its address names. 12-31, live v530: a
  // River room waited for the keys of every space of the account, none of them open.)
  const onScreen = () => (/^[0-9a-f]{64}$/.test(ctx.space ?? "") ? ctx.space : !ctx.space && ctx.route === "/chat" && /^([0-9a-f]{64}$|river\/)/.test(ctx.sub ?? "") ? ctx.sub : null);
  // (River's own lists the same, while none of its rooms is: the panel beside a space's channel names them a moment later.)
  const river = table => /^river(-sent)?$/.test(table ?? "") && !(!ctx.space && ctx.route === "/chat" && /^river/.test(ctx.sub ?? ""));
  const elsewhere = table => journal(table ?? "") || river(table) || (!!onScreen() && /^x[0-9a-f]{12}-/.test(table ?? "") && !table.startsWith(`x${onScreen().slice(0, 12)}-`));
  const isAnswered = id => s => s.kind === "identity" && s.answers.some(a => a.id === id);
  const askKeys = async (later = false) => {
    if (!later && !keyAsks.length) return;
    // (Those asked in the same moment, by tables opened together, go in this one.)
    if (keyAsks.length < MOST_KEYS) await new Promise(r => setTimeout(r, TOGETHER));
    const some = keyAsks.splice(0, MOST_KEYS);
    some.push(...keysLater.splice(0, MOST_KEYS - some.length));
    if (!some.length) return; // (gone with those before)
    try {
      const one = some.length === 1;
      const said = await ask(one ? some[0].frames : core.frames_together(some.flatMap(x => [...x.frames])), isAnswered(some[0].id), one ? some[0].what : some.every(x => x.what.startsWith("the key of")) ? `the keys of ${some.length} tables` : `${some.length} questions in one`);
      our.toldFirst(said);
      // (Each its own answer; one without is asked again by itself: `call`'s policy.)
      for (const x of some) {
        const a = said.answers.find(a => a.id === x.id);
        if (a) x.res(a.answer);
        else x.rej(new fault.Fault("transient", x.what, { message: `${x.what}: not answered with the others` }));
      }
    } catch (e) {
      some.forEach(x => x.rej(e));
    }
  };
  const askKey = ([id, frames], what, table, later = elsewhere(table)) =>
    new Promise((res, rej) => {
      (later ? keysLater : keyAsks).push({ id, frames, what, res, rej });
      if (later) inLane("this", () => askKeys(later), later);
      else sendKeys();
    });
  // TWO MESSAGES OF THEM AT A TIME, one being answered and one waiting there: the build takes one after another, so what is
  // asked meanwhile goes together in the next, never each in a place of its own.
  let sending = 0;
  const sendKeys = () => {
    if (sending >= 2 || !keyAsks.length) return;
    sending += 1;
    inLane("this", () => askKeys()).finally(() => ((sending -= 1), sendKeys()));
  };
  // THE KEYS THIS PAGE HOLDS (FOUNDATION §2 R2 "a read already asked is not asked twice", for keys): the ONE holder of
  // a table's key, every caller through it (`tableKey`, `tableKeyAt` — `access.key`/`keyAt`, and through them the
  // storage's open, `sealNewest`, `rekey`/`epochKeys`, the reopen, `index`, `diagnose`). A key asked once is held and
  // answered from here — its "no key for that epoch" too — until it CAN change, and only a call through this capability
  // changes one: a generation held, kept or marked to write with in a space, a handover's (that space's keys dropped:
  // `moved(space)`), a grant or a revoke (the account's: `moved("")`), a login, a logout, a forget, a rotation, the node
  // asked to follow now (every key dropped, and what was handed: `moved()`); and what the
  // node did on its own, said here by its reader (`keysMoved`: upkeep's "history-received", each decision it absorbs).
  // An ask in flight when its space moves is answered to its asker and never kept. (11-25, v459, the owner's page: 1,136
  // "the key of …" asks in 65 minutes, ~30 identity requests a minute idle — every `craftworks:keys` walked every open
  // table, asking the delegate each one's newest key again and every epoch it could not open, with nothing changed;
  // tools/page-cost-gate's owner-shaped page.)
  let era = 0; // every key: bumped by `moved()`
  const spaceEra = new Map(); // space hex ("" the account's) → bumped by `moved(space)`
  const eraOf = sp => `${era}.${spaceEra.get(sp) ?? 0}`;
  const keysHeld = new Map(); // `${space}|${table}|${epoch}` → { era, p }
  const spaceOf = space => (!space?.length ? "" : typeof space === "string" ? space.toLowerCase() : node.hex(space)); // (bytes, or a hex id: `diagnose` names it so)
  const moved = (sp = null) => {
    if (sp == null) (era += 1), keysHeld.clear(), handed.clear();
    else spaceEra.set(sp, (spaceEra.get(sp) ?? 0) + 1);
  };
  let granted = 0; // times leave was asked and answered
  const heldKey = (sp, table, epoch, ask) => {
    const k = `${sp}|${table}|${epoch}`;
    const at = eraOf(sp);
    const h = keysHeld.get(k);
    if (h && h.era === at) return h.p;
    const before = granted;
    const drop = () => keysHeld.get(k)?.p === p && keysHeld.delete(k);
    // (Kept only an ANSWER — a key, or the delegate's refusal; no answer, or its space moved meanwhile: asked again.)
    const p = ask().then(
      r => (eraOf(sp) !== at || !(r?.tableKey || (r?.refused && (sp || granted === before))) ? drop() : keysHeld.get(k)?.p === p && (keysHeld.get(k).r = r), r),
      e => (drop(), Promise.reject(e)),
    );
    keysHeld.set(k, { era: at, p });
    // (THE NEWEST ONE's ANSWER NAMES ITS GENERATION: held as that generation's too. 12-30, live v524, Chat: a table opened
    // with its newest key, its rows sealed with the same one, asked for again by its number, 1.2 s behind the rest.)
    if (String(epoch) === "-1")
      ctx.optional("identity: a newest key's generation", p.then(r => {
        const named = `${sp}|${table}|${r?.epoch}`;
        if (r?.tableKey && Number.isInteger(r.epoch) && r.epoch >= 0 && eraOf(sp) === at && keysHeld.get(named)?.era !== at) keysHeld.set(named, { era: at, p, r });
      }), () => null);
    return p;
  };
  // A SPACE's TABLES ARE SEALED WITH THE SAME FEW GENERATIONS: one met in one table's rows is asked for its other tables
  // too, in the same message, and for each table opened after. (12-30, Chat: a channel, the board and the roles met the
  // same two older ones one after another, a question each, every one 0.3 to 1.2 s.)
  const SEEN_MOST = 4;
  const seen = new Map(); // space hex → { tables, epochs }
  const alsoAsked = (sp, table, epoch) => {
    const s = seen.get(sp) ?? (seen.set(sp, { tables: new Set(), epochs: [] }), seen.get(sp));
    const known = s.tables.has(table);
    s.tables.add(table);
    const fresh = epoch >= 0 && !s.epochs.includes(epoch);
    if (fresh) s.epochs = [epoch, ...s.epochs].slice(0, SEEN_MOST);
    return [...(known ? [] : s.epochs.filter(e => e !== epoch).map(e => [table, e])), ...(fresh ? [...s.tables].filter(t => t !== table).slice(-MOST_KEYS).map(t => [t, epoch]) : [])];
  };
  // A GENERATION HANDED TO THE IDENTITY ONCE (an earlier build's, at a handover: `keep`): the same secret for the same
  // epoch of the same space again is not sent again — its answer is the one it had (11-25: a history answered again, a
  // walk repeated, sent every epoch it carried again). Another secret for it (a fork healed) is sent, and moves its space.
  const handed = new Map(); // `${how}|${space}|${epoch}` → { secret hex, p }
  const handOnce = (how, epoch, secret, space, ask) => {
    const sp = spaceOf(space);
    const k = `${how}|${sp}|${epoch}`;
    const s = typeof secret === "string" ? secret : node.hex(secret);
    const h = handed.get(k);
    if (h && h.secret === s) return h.p;
    moved(sp);
    const p = ask().then(
      r => (moved(sp), r?.refused && handed.get(k)?.p === p && handed.delete(k), r),
      e => (moved(sp), handed.get(k)?.p === p && handed.delete(k), Promise.reject(e)),
    );
    handed.set(k, { secret: s, p });
    return p;
  };
  // A call that changes keys: `sp` the space it moves (null: every key), before it is sent and once it is answered.
  const changing = (sp, p) => (moved(sp), p.finally(() => moved(sp)));
  // THE ACCOUNT's NODE ASKED TO LOOK (`decide`, once a page load, while its first tables open): most often it changes
  // nothing, and every key just asked was asked again, twice a table. What its answer SHOWS unchanged stays held: a
  // key of a named generation (its secret never changes), and the newest one's where it is the one the node marks to
  // write with. The rest, and all of it when it did not answer, is dropped as before. (A data key taken: `adoptData`.)
  // (A SPACE's node asked to look, the same: 12-30, Chat: each space's round, asked as the page opens, dropped the keys of
  // the tables just opened there, and each was asked for again, behind everything else.)
  const looking = (p, of = "") =>
    p.then(
      r => {
        const was = eraOf(of);
        const still = [...keysHeld].filter(([k, h]) => {
          const [sp, , epoch] = k.split("|");
          return sp === of && h.era === was && h.r?.tableKey && (epoch !== "-1" || (r?.decided?.writing != null && String(h.r.epoch) === String(r.decided.writing)));
        });
        moved(of);
        for (const [, h] of still) h.era = eraOf(of);
        return r;
      },
      e => (moved(of), Promise.reject(e)),
    );
  // LEAVE GIVEN (`grant`): it only adds. A key held stays; a "no" of before it is asked again. (12-30, Chat: the
  // rooms' table, allowed as the page opened, dropped every key of the account's tables just given.)
  const granting = p => p.finally(() => ((granted += 1), [...keysHeld].forEach(([k, h]) => k.startsWith("|") && h.r && !h.r.tableKey && keysHeld.delete(k))));

  // A TABLE's KEY in one generation, asked with `call`; and with it those its space's other tables will want.
  const keyAt = (call, table, epoch, space) => {
    const sp = spaceOf(space);
    const at = (t, e) => heldKey(sp, t, e, () => call(() => core.frames_table_key_at(t, e, typeof space === "string" ? node.bytes(space) : space), `the key of “${t}”`, undefined, { key: t }));
    const p = at(table, epoch);
    if (sp) for (const [t, e] of alsoAsked(sp, table, Number(epoch))) ctx.optional("identity: a key asked for with another", at(t, e), () => null);
    return p;
  };
  // LEAVE IS ASKED FOR after the keys wanted in the same moment: what a page opens with is the account's catalog, which
  // needs no leave, and it waited behind two such questions.
  const afterKeys = () => new Promise(r => setTimeout(r, 4 * TOGETHER));

  Object.assign(our, { journal, isAnswered, askKey, spaceOf, moved, heldKey, keyAt, afterKeys, handOnce, changing, looking, granting });
};
