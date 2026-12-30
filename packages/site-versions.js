// SITE VERSIONS, a module (`sites` uses it): WHAT WAS PUBLISHED FROM A DRAFT, as its rows say it. One draft can be published
// to several addresses (a test, the real one), and as permanent copies (onlyabrak, 12-30). Each is a version:
//   { id, kind: "normal" | "permanent", name, address, at, made, seq, file }
// named by the person, for themselves alone. ONE OF THEM IS PINNED, their main one: it stands first in the list, and it is
// what Builder's Everyone page opens. None is until they say so, as the first is often a test.
//
// WHERE: the rows `<site>/v/<version>` of the table `sites`; the text it was published with, in `<site>/p-<version>/…`; the
// key of a normal one in `site-keys`, `<site>/<version>`. The version FIRST is in the site's own row, its text in `<site>/p/…`
// and its key under `<site>`, where the only address of a site was before 12-30: a page of that time goes on with it.
export const FIRST = "0";
export const textOf = v => (v === FIRST ? "p" : `p-${v}`);
export const keyOf = (id, v) => (v === FIRST ? id : `${id}/${v}`);

const firstOf = h => (h.live && h.address ? [{ id: FIRST, kind: "normal", name: h.first ?? "Version 1", address: h.address, at: h.live, made: h.made, seq: h.seq }] : []);
const others = (rows, id) => {
  const from = `${id}/v/`;
  return rows.filter(r => r.value && r.key.startsWith(from)).map(r => ({ id: r.key.slice(from.length), ...JSON.parse(r.value) }));
};
// (Published before 12-30, its one address is the main one; so is one listed for everyone by a page of that time.)
export const pinOf = h => h.pin ?? (h.address && (h.pin === undefined || h.listed) ? FIRST : null);
// ALL OF THEM, the pinned one first, then the newest; `begun`: one whose publishing was cut off, done again under its key.
export function versions(rows, id, h) {
  const pin = pinOf(h);
  const all = [...firstOf(h), ...others(rows, id)].filter(v => v.address).map(v => ({ ...v, pinned: v.id === pin }));
  return all.sort((a, b) => b.pinned - a.pinned || b.at - a.at);
}
export const begun = (rows, id) => others(rows, id).find(v => !v.address)?.id ?? null;

// THE ROWS that say it: a version's own (none for FIRST), and what goes into the site's row.
const FIELDS = { name: "first", address: "address", at: "live", seq: "seq" };
export function said(id, h, v, more, pin = pinOf(h)) {
  if (v === FIRST) return [[id, JSON.stringify({ ...h, pin, ...Object.fromEntries(Object.entries(FIELDS).filter(([k]) => k in more).map(([k, as]) => [as, more[k]])) })]];
  return [[`${id}/v/${v}`, JSON.stringify(more)], [id, JSON.stringify({ ...h, pin })]];
}
