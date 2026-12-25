// CONFIRM, a service: ADDRESSES OUTSIDE CRAFTWORKS, checked: "this account is also example.com", "also github.com/name",
// and a company's website. One format and one list for all of them.
//
// WHY A LIST: a page reads its own node and nothing else (freenet's CSP; 12-25), and a delegate has no web either. So a
// program outside (`tools/link-check`) opens the address, and writes what it found into ITS account's public list. Each
// reader chooses whose lists count (`edge` relation "confirmlist", and the site's own `confirm-config`).
//
// BOTH SIDES NAME EACH OTHER: the account in its public table `also` (only it writes there: taking a row out ends the
// line at once, whatever a list says), the address in what it serves (`placesOf`). A list alone shows nothing.
//
//   `also`, the account's:       <address key> → { at }
//   `confirmed`, a list's:       <address key> → { did, since, at, company? }
//       One row per address, so an address is one account's: found naming another, the row is that one's, `since` now.
//       `company`: its name, set by the list's keeper by hand, never by the program. It says who holds the address, not
//       what they own the rights to.
//   ADDRESS KEY: `site:example.com` (a whole host, no `www.`) · `github:name`.
//
// It never touches reputation: accounts elsewhere are sold and made by the thousand.
//
//   const c = await ctx.require("confirm");
//   c.parse("https://example.com")            // { key, shown, href } or null
//   await c.mine()                            // this account's: [{ key, shown, href, at, seen: [row's list] }]
//   await c.add(text)   await c.remove(key)
//   await c.of(did)                           // what the lists used say of them: [{ key, shown, href, since, at, by, company }]
//   await c.lists()                           // { list: [did], on(did), set(did, on), onChange }
//   c.lines(did)                              // an element: the lines on a person's card (nothing while there are none)
//   c.keeper                                  // what a list's own page does for the program: asked, claims, rows, found, lost

export const DAY = 86400000;
export const FRESH = 14 * DAY; // a line not checked for this long is not shown
export const MOST = 5; // addresses an account may name
const DID = /did:craftec:[1-9A-HJ-NP-Za-km-z]{32,60}/g;
const NAME = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/;

// An address as typed, or a key: its one key. A whole host only: on a shared host (`site.com/~pat`) or under a page
// others write on, the line proves nothing about who holds the host.
export function parse(text) {
  const t = String(text ?? "").trim();
  const git = /^(?:github:|(?:https?:\/\/)?(?:www\.)?github\.com\/)@?([^/?#\s]+)\/?$/i.exec(t)?.[1]?.toLowerCase();
  if (git) return NAME.test(git) ? { key: `github:${git}`, shown: `github.com/${git}`, href: `https://github.com/${git}` } : null;
  let u;
  try {
    u = new URL(/^site:/i.test(t) ? `https://${t.slice(5)}` : /^[a-z]+:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password || u.search || u.hash || u.pathname !== "/") return null;
  // (A name with a dot and letters at its end: no address by number, nothing of a local network.)
  if (host.length > 200 || !/^(?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?\.)+(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(host) || /\.(local|localhost|internal|lan|home|test|invalid|onion|arpa)$/.test(host)) return null;
  if (host === "github.com") return null;
  return { key: `site:${host}`, shown: host, href: `https://${host}/` };
}

// WHERE an address says whose it is: one file, or (a website) a tag in its front page's head, for a site whose maker
// takes no files. Never the page's body: a comment written there would claim the site.
export function placesOf(key) {
  const [kind, name] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  if (kind === "github") return [{ url: `https://raw.githubusercontent.com/${name}/${name}/HEAD/craftworks.txt`, as: "file" }];
  return [{ url: `https://${name}/.well-known/craftworks.txt`, as: "file" }, { url: `https://${name}/`, as: "head" }];
}
export const lineOf = did => `craftworks ${did}`;
export const tagOf = did => `<meta name="craftworks" content="${did}">`;

// WHAT IT SAYS: the one account named, "" for none, or null for several (whose it is cannot be told).
export function named(as, text) {
  let where = String(text).slice(0, 262144);
  if (as === "head") {
    where = where.replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/<(script|style|template|noscript|title)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, "");
    where = where.split(/<\/head\s*>|<body\b/i)[0];
    where = (where.match(/<meta\b(?:"[^"]*"|'[^']*'|[^"'>])*>/gi) ?? [])
      .map(m => Object.fromEntries([...m.slice(5).matchAll(/([^\s"'>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)].map(a => [a[1].toLowerCase(), a[2] ?? a[3] ?? a[4]])))
      .filter(a => a.name?.toLowerCase() === "craftworks")
      .map(a => a.content ?? "")
      .join("\n");
  } else where = where.split(/\r?\n/).filter(l => /^\s*craftworks\s+did:craftec:\S+\s*$/.test(l)).join("\n");
  const all = [...new Set(where.match(DID) ?? [])];
  return all.length > 1 ? null : all[0] ?? "";
}

const json = v => {
  try {
    const x = JSON.parse(v);
    return x && typeof x === "object" ? x : null;
  } catch {
    return null;
  }
};
// A list's row as read, or null: malformed, or dated wrongly. (`at` ahead of now by over a day: a list cannot
// make a line last by dating it ahead.)
export function rowOf(key, value, now = Date.now()) {
  const v = json(value);
  const a = parse(key);
  if (!v || a?.key !== key || typeof v.did !== "string" || !(v.at > 0) || !(v.since > 0) || v.at > now + DAY) return null;
  return { ...a, did: v.did, since: v.since, at: v.at, company: typeof v.company === "string" && v.company.trim() ? v.company.trim().slice(0, 80) : null };
}
// What a reader is shown: rows of the lists used, fresh, naming `did`, that `did` names too. One line an address: the
// list that checked it last.
export function shownOf(did, claims, lists, now = Date.now()) {
  const best = new Map();
  for (const { by, rows } of lists)
    for (const r of rows) {
      const x = rowOf(r.key, r.value, now);
      if (!x || x.did !== did || now - x.at > FRESH || !claims.has(x.key)) continue;
      if (!best.has(x.key) || best.get(x.key).at < x.at) best.set(x.key, { ...x, by });
    }
  return [...best.values()].sort((a, b) => a.since - b.since || (a.key < b.key ? -1 : 1));
}
// The row after an address was found to name `did`: the same account's keeps its start and its company name; another's
// starts now, with neither.
export const foundRow = (was, did, now) => (was && was.did === did ? { did, since: was.since, at: now, ...(was.company ? { company: was.company } : {}) } : { did, since: now, at: now });

export async function start(ctx) {
  const [directory, space, edge, index] = await Promise.all(["directory", "space", "edge", "index"].map(n => ctx.require(n)));
  const ALSO = "also";
  const LIST = "confirmed";
  const ASKED = "confirm/1/asked"; // who has named an address: a long list of { did }, claims like any
  const config = json(new TextDecoder().decode(await ctx.require("confirm-config"))) ?? {};
  const OURS = (Array.isArray(config.lists) ? config.lists : []).filter(d => typeof d === "string" && d.startsWith("did:craftec:"));
  const OFF = "confirmlists-off"; // the site's own lists a person stopped using (their prefs)

  const open = async (did, name) => {
    const t = await directory.publicOf.strict(did, name);
    await t?.answer?.();
    return t;
  };
  const live = t => (t?.rows() ?? []).filter(r => r.value);
  const claimsOf = t => new Set(live(t).map(r => r.key).filter(k => parse(k)?.key === k).sort().slice(0, MOST));

  async function lists() {
    const me = await space.me.strict();
    const [people, prefs] = me ? await Promise.all([edge.people(), edge.prefs()]) : [null, null];
    const off = () => prefs?.get(OFF) ?? [];
    const list = () => [...new Set([...OURS.filter(d => !off().includes(d)), ...(people?.list("confirmlist") ?? [])])];
    return {
      list,
      ours: did => OURS.includes(did),
      on: did => list().includes(did),
      set: async (did, on) => {
        if (OURS.includes(did)) {
          const rest = off().filter(d => d !== did);
          return prefs.set(OFF, on ? (rest.length ? rest : undefined) : [...rest, did]);
        }
        return people.set("confirmlist", did, on);
      },
      onChange: f => (people?.onChange(f), prefs?.onChange(f)),
    };
  }

  // The lists' tables, each opened once and followed.
  const tables = new Map();
  const tableOf = did => {
    if (!tables.has(did)) {
      const drop = () => tables.delete(did);
      tables.set(did, open(did, LIST).then(t => (t || drop(), t), e => (drop(), Promise.reject(e))));
    }
    return tables.get(did);
  };
  const used = async () => {
    const dids = (await lists()).list();
    const read = await Promise.all(dids.map(async by => ({ by, rows: live(await ctx.optional(`confirm: the list of ${by}`, tableOf(by), () => null)) })));
    return read.filter(x => x.rows.length);
  };

  async function of(did) {
    const from = await used();
    // (Nothing of a list names them: their own table is not asked for.)
    if (!from.some(l => l.rows.some(r => json(r.value)?.did === did))) return [];
    return shownOf(did, claimsOf(await open(did, ALSO)), from);
  }

  async function mine() {
    const me = await space.me.strict();
    if (!me) return [];
    const t = await open(me, ALSO);
    const seen = shownOf(me, claimsOf(t), await used());
    return live(t)
      .map(r => ({ ...parse(r.key), at: json(r.value)?.at ?? 0, seen: seen.find(s => s.key === r.key) ?? null }))
      .filter(x => x.key)
      .sort((a, b) => a.at - b.at);
  }
  async function add(text) {
    const a = parse(text);
    if (!a) throw new Error("that is not a website's front address, or a GitHub name");
    const me = await space.me.strict();
    const t = await open(me, ALSO);
    const has = live(t).map(r => r.key);
    if (!has.includes(a.key)) {
      if (has.length >= MOST) throw new Error(`${MOST} addresses at most`);
      await t.put(a.key, JSON.stringify({ at: Date.now() }));
    }
    await ask();
    return a;
  }
  // SAID to the programs: this account names an address. (A bag keeps what it is given: asked again only when it is gone.)
  async function ask() {
    const me = await space.me.strict();
    if (!(await asked()).includes(me)) await index.bag.long.add(ASKED, [{ did: me }], { fresh: true });
  }
  const remove = async key => (await open(await space.me.strict(), ALSO)).remove(key);

  async function asked() {
    const out = new Set();
    for (let k = null; ; ) {
      const got = await index.bag.long.read(ASKED, k, { strict: true });
      for (const x of got.items) if (typeof x?.did === "string" && /^did:craftec:[1-9A-HJ-NP-Za-km-z]{32,60}$/.test(x.did)) out.add(x.did);
      if ((k = got.before) === null) return [...out];
    }
  }

  // THE KEEPER's: this account's own list, as the program outside (or a person, for a company's name) writes it.
  const keeper = {
    asked,
    // What `did` names, or null when that was not answered: nobody's line is taken away over a silence.
    async claims(did) {
      const t = await open(did, ALSO);
      if (!t) return null;
      const st = t.absent ? null : await t.decided?.();
      return st && st.s !== "present" && st.s !== "absent" ? null : [...claimsOf(t)];
    },
    rows: async () => live(await open(await space.me.strict(), LIST)).map(r => ({ key: r.key, value: r.value })),
    async found(key, did, now = Date.now()) {
      const t = await open(await space.me.strict(), LIST);
      const was = json(live(t).find(r => r.key === key)?.value);
      const row = foundRow(was, did, now);
      await t.put(key, JSON.stringify(row));
      return row;
    },
    lost: async key => (await open(await space.me.strict(), LIST)).remove(key),
    async company(key, name) {
      const t = await open(await space.me.strict(), LIST);
      const was = json(live(t).find(r => r.key === key)?.value);
      if (!was) throw new Error("that address is not on this list");
      const { company, ...row } = was;
      await t.put(key, JSON.stringify(name ? { ...row, company: String(name).slice(0, 80) } : row));
    },
  };

  const h = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids.filter(k => k != null));
    return e;
  };
  const day = at => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
  // THE LINES on a person's card. Quiet words and no mark: what is theirs elsewhere, not who they are.
  function lines(did) {
    const box = h("div", { className: "cw-also" });
    box.hidden = true;
    box.style.cssText = "display:grid;gap:2px;font-size:var(--cw-text-xs);color:var(--cw-muted);overflow-wrap:anywhere";
    ctx.background(
      "confirm: the lines",
      of(did).then(list => {
        box.hidden = !list.length;
        box.replaceChildren(
          ...list.map(x =>
            h("div", { title: `The same person since ${day(x.since)} at the latest. This does not say who they are.` }, "Also on ", h("a", { href: x.href, target: "_blank", rel: "noopener noreferrer nofollow", textContent: x.shown }), `, checked ${day(x.at)} by `, directory.nameEl(x.by)),
          ),
        );
      }),
    );
    return box;
  }

  return { parse, placesOf, lineOf, tagOf, mine, add, remove, of: ctx.total("confirm.of", () => [], of), lists, lines, keeper, hasList: async did => live(await open(did, LIST)).length > 0 };
}
