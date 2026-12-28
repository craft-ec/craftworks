//! A SPACE TABLE WRITTEN with no page open (R4b): rows of this member's OWN feed of a table — what `storage.js` does
//! for a page — signed with the member's space writer through the identity's fork guard (`identity::upkeep_sign_space`).
//!
//! ONE TAIL STEP per call, its answer awaited before the next (two deltas sent at once may land out of order):
//!   - a feed already there: its rows as VERSIONS (each replacing the version current in the merge), in one step;
//!   - a feed not there yet: listed first — this writer in the space's WRITERS BAG (when it has no catalog there),
//!     its CATALOG made or written (the table at its blinded name) — then the feed made (a PUT);
//!   - a feed with 32 rows waiting: FLUSHED (its new tree blocks put first, then the step naming the root).

use craftworks_data as data;
use craftworks_identity::{self as identity, Host};

use crate::table::{self, Codes, Reading};
use crate::upkeep::{Code, Io};

/// What a write sends: `confirm`, the contracts whose answers the next call waits for (ALL of them taken) — a tail's
/// step, or a flush's tree blocks (put and confirmed BEFORE the step naming their root: a tail never names a root whose
/// blocks are not there). `blocks`: these were a flush's blocks (the next call sends its step).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sent {
    pub io: Vec<Io>,
    pub confirm: Vec<[u8; 32]>,
    pub blocks: bool,
}

/// What is left to do after this step.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Next {
    /// The rows are written (their step sent).
    Done(Sent),
    /// A step towards them sent (listing, a flush): call again once it is answered.
    More(Sent),
}

pub(crate) fn feed_open(c: &Codes, r: &Reading, owner: &[u8; 32], name: &str, label: &str, held: Option<(Option<Vec<u8>>, Vec<([u8; 32], Vec<u8>)>)>) -> data::Open {
    let t = r.tname(name);
    let mut o = data::Open::new(c.tail, owner, label);
    if r.public(&t) {
        o.public = true;
    } else {
        // (SEALED BY THE GROUP: the table's key reads what came before any epoch, never written with — written with the
        // identity's writing mark only: `Reading::writing`.)
        // (A CATALOG — the directory a space's tables are found by — is not: the page's rule too, `storage` UNGROUPED.)
        if name != "tables" {
            o.group_sealed();
        }
        o.set_table_key(r.table_key(&t));
        for (e, s) in r.epochs() {
            o.epoch_key(*e, Some(identity::epoch_table_key(s, &t)), Some(*e) == r.writing);
        }
    }
    if let Some((state, blocks)) = held {
        if let Some(st) = state {
            o.absorb(&st);
        }
        for (cid, st) in blocks {
            o.absorb_block(&cid, &st);
        }
    }
    o
}

/// A prepared step signed by the identity and committed: what to send. NEVER FROM AN OLD COPY (FOUNDATION §2 "NOTHING IS
/// WRITTEN FROM AN OLD COPY"): the node's own copy is looked at in this very run, and a step the identity signed that the
/// copy lacks is waited for (`UNREAD`).
fn signed<H: Host>(h: &mut H, member: &[u8; 32], o: &mut data::Open, step: (u64, [u8; 32])) -> Result<Io, String> {
    signed_with(h, member, o, step, identity::upkeep_sign_space)
}
/// The one step signed by `sign` (a space feed's member key, or the account's channel's data key — K8.5).
pub(crate) type Signer<H> = fn(&mut H, &[u8; 32], &[u8], u64, &[u8; 32]) -> Result<[u8; 64], String>;
pub(crate) fn signed_with<H: Host>(h: &mut H, member: &[u8; 32], o: &mut data::Open, (seq, hash): (u64, [u8; 32]), sign: Signer<H>) -> Result<Io, String> {
    let id = o.id_bytes();
    let here = h.node_holds(&id);
    if here.iter().flatten().any(|st| o.behind(st) && data::tail_step(&o.params, st) != Some((seq, hash))) {
        read_again(h, &id);
        return Err(format!("read at step {}, this node holds a later one: read again first", o.seq()));
    }
    let sig = match sign(h, member, &o.params, seq, &hash) {
        Ok(sig) => {
            unread_done(h, &id);
            sig
        }
        Err(why) => {
            let last: Option<u64> = why.strip_prefix("WouldFork { last_seq: ").and_then(|r| r.trim_end_matches(" }").parse().ok());
            let (Some(last), true) = (last, o.on_network) else { return Err(why) };
            if !never_landed(h, &id, last, here != Some(None)) {
                return Err(format!("read at step {}, its identity signed step {last}: not written before that step is read, or was waited for", o.seq()));
            }
            let (seq, hash) = o.skip_to(last).ok_or("the step could not go past the identity's")?;
            sign(h, member, &o.params, seq, &hash)?
        }
    };
    sent(h, member, o, sig)
}
/// A PREPARED STEP MOVED PAST `last` AND SIGNED: a whole state over a tail LOST from the network, or left there below a
/// step known here, for long (`account_round::channel_lost`, the one caller's wait). A copy above `last` on this node:
/// read again first.
pub(crate) fn signed_past<H: Host>(h: &mut H, member: &[u8; 32], o: &mut data::Open, step: (u64, [u8; 32]), last: u64, sign: Signer<H>) -> Result<Io, String> {
    let id = o.id_bytes();
    if h.node_holds(&id).flatten().and_then(|st| data::tail_state_seq(&o.params, &st)).is_some_and(|n| n > last) {
        read_again(h, &id);
        return Err(format!("lost at step {last}, this node holds a later one: read again first"));
    }
    let (seq, hash) = o.skip_to(last).unwrap_or(step);
    let sig = sign(h, member, &o.params, seq, &hash)?;
    unread_done(h, &id);
    sent(h, member, o, sig)
}
/// A step signed: committed, its copy and its landing recorded — what to send.
fn sent<H: Host>(h: &mut H, member: &[u8; 32], o: &mut data::Open, sig: [u8; 64]) -> Result<Io, String> {
    let send = o.commit(sig).ok_or("the tail would not take its own step")?;
    // (VERSIONED COPIES — `versioned::wrote`: this step's copy goes out with it.)
    crate::versioned::wrote(h, o);
    // (ANSWERED IS NOT LANDED — `picture::landing`: an UPDATE's step checked against X as read after its answer.)
    crate::picture::landing(h, member, &o.params, &o.id_bytes(), matches!(send, data::Send::Update(_)));
    Ok(match send {
        data::Send::Put(state) => Io::Put { code: Code::Tail, params: o.params.clone(), state },
        data::Send::Update(delta) => Io::Update { id: o.id_bytes(), delta },
    })
}

/// STEPS SIGNED HERE AND NOT READ (`(tail, step, the wake-up it was first missed at, its copy let go since)`): a step the
/// identity signed — a page's, sent by the page and still on its way, or this node's own — above the copy a write was
/// built on. NOT YET SEEN IS NOT NEVER LANDED (the page's rule too: storage.js `FORK_WAIT`): a write past it is a WHOLE
/// state without its rows, which the contract takes over them. So nothing is written until that step is read, or it was
/// waited for (`UNREAD_WAIT` wake-ups), the copy let go and read ONCE MORE, still without it. (12-25, usage counts' probe,
/// 0.2.181, d90aad2f: a new account's page listed `posts` on its card, step 2; 2 s later the node, its copy at step 1,
/// wrote step 3 over it: 10 of 15 accounts lost their first public post.)
const UNREAD: &[u8] = b"write/unread";
type Unread = Vec<([u8; 32], u64, u64, bool)>;
/// Whole wake-up periods waited: 2 — the first may be about to end.
pub const UNREAD_WAIT: u64 = 2;
/// A step missed longer ago than this and asked about no more: let go.
const UNREAD_KEPT: u64 = 60;
fn unread<H: Host>(h: &H) -> Unread {
    h.get_secret(UNREAD).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn put_unread<H: Host>(h: &mut H, u: &Unread) {
    h.set_secret(UNREAD, &if u.is_empty() { Vec::new() } else { bincode::serialize(u).expect("a list encodes") });
}
fn unread_done<H: Host>(h: &mut H, id: &[u8; 32]) {
    let mut u = unread(h);
    if u.iter().any(|x| x.0 == *id) {
        u.retain(|x| x.0 != *id);
        put_unread(h, &u);
    }
}
/// Whether the step `last` of the tail `id`, not in the copy read, may be written past. `held`: whether the node holds
/// the tail at all — a copy it no longer holds says nothing of what is newest: waited for afresh.
fn never_landed<H: Host>(h: &mut H, id: &[u8; 32], last: u64, held: bool) -> bool {
    let w = identity::upkeep_wakeups(h);
    let mut u = unread(h);
    let at = u.iter().position(|x| x.0 == *id);
    if let Some(i) = at {
        if u[i].1 == last && (!u[i].3 || held) {
            let past = u[i].3;
            if past {
                u.remove(i);
                put_unread(h, &u);
            }
            return past;
        }
        u.remove(i);
    }
    u.push((*id, last, w, false));
    put_unread(h, &u);
    crate::door::written(h, id);
    false
}
/// The rounds that read `id` begun again on a fresh copy.
fn read_again<H: Host>(h: &mut H, id: &[u8; 32]) {
    crate::door::written(h, id);
    crate::account_round::notified(h, id);
    crate::upkeep::notified_by(h, id);
    crate::rekey_round::notified_by(h, id);
}
/// A WAKE-UP: the steps waited for long enough — their tails read once more, the rounds that write them begun again.
pub fn woke<H: Host>(h: &mut H) {
    let w = identity::upkeep_wakeups(h);
    let mut u = unread(h);
    let n = u.len();
    u.retain(|x| w < x.2 + UNREAD_KEPT);
    let mut due = Vec::new();
    for x in u.iter_mut().filter(|x| !x.3 && w >= x.2 + UNREAD_WAIT) {
        x.3 = true;
        due.push(x.0);
    }
    if !due.is_empty() || u.len() != n {
        put_unread(h, &u);
    }
    for id in due {
        read_again(h, &id);
    }
}

/// The blocks a flush made, as PUTs where the one placing puts them (`data::Flush::placed`, the page's too): a sealed
/// tree's Sealed contracts at the addresses its key gives, a PUBLIC tree's Block contracts by their ids — with the
/// contract each lands in (what the write waits on). (G2c phase 2: only the sealed placing was here — the node's own
/// `pub-keyops`, due a flush, refused every write "a space table's tree is sealed".)
pub(crate) fn block_puts(c: &Codes, f: &data::Flush) -> Result<(Vec<Io>, Vec<[u8; 32]>), String> {
    let placed = f.placed()?;
    #[cfg(test)]
    if NO_PUBLIC_FLUSH.with(|x| x.get()) && placed.iter().any(|(sealed, ..)| !sealed) {
        return Err("a space table's tree is sealed".into());
    }
    let io = placed.iter().map(|(sealed, params, state)| Io::Put { code: if *sealed { Code::Sealed } else { Code::Block }, params: params.to_vec(), state: state.to_vec() }).collect();
    let ids = placed.iter().map(|(sealed, params, _)| crate::upkeep::id_of(if *sealed { &c.sealed_hash } else { &c.block_hash }, params)).collect();
    Ok((io, ids))
}

/// WRITE `rows` (key, value; `None`: deleted) into this member's feed of table `name` (short), as read by `r`.
/// `blocks_put`: a flush's blocks were put and confirmed (the
/// last call's `Sent::blocks`): its step now. `create`: whether a contract made here reaches the network
/// (`upkeep::creates`) — when not, a write that needs one (a new feed, a flush's blocks) is refused before anything is
/// signed.
#[allow(clippy::too_many_arguments)]
pub fn rows<H: Host>(h: &mut H, member: &[u8; 32], c: &Codes, r: &mut Reading, name: &str, rows: &[(Vec<u8>, Option<Vec<u8>>)], blocks_put: bool, create: bool) -> Result<Next, String> {
    let me = identity::upkeep_space_writer(h, member).ok_or("this node does not hold the member's data key")?;
    // Its OWN feed must read here (as a page's must): a write over rows it cannot see could undo them.
    if r.own_unreadable(&me, name) {
        return Err(format!("its own feed of {name} does not read here (a key it lacks)"));
    }
    let t = r.tname(name);
    // (A PUBLIC table — `pub-…` — is found by its name and open: the reader's one rule, `table::is_public`.)
    let label = if r.public(&t) { t.clone() } else { identity::blind_name(&r.table_key(&t), &t) };
    let cat_name = r.tname("tables");
    let feed = r.own(&me, name);

    // NOT THERE YET: listed first.
    if !matches!(feed, Some((Some(_), _))) {
        if !create {
            return Err(format!("its feed of {name} is not there yet: a page makes it (a contract made here stays on this node)"));
        }
        let cat = r.own(&me, "tables");
        let mut cat_o = feed_open(c, r, &me, "tables", &cat_name, cat.clone());
        let listed = matches!(cat_o.opened(), Ok(data::Step::Ready(ref rs)) if craftworks_feed::merge(&[(me, rs)]).contains_key(t.as_bytes()));
        if !listed {
            let mut io = Vec::new();
            // No catalog here at all: this writer listed in the writers bag BEFORE its catalog is made. (THE ACCOUNT's
            // own tables: a device's catalog is made by its page, listed in the account's directory — never here.)
            if !matches!(cat, Some((Some(_), _))) && r.is_account() {
                return Err(format!("its catalog of the account's tables is not there yet: a page makes it (before {name})"));
            }
            if !matches!(cat, Some((Some(_), _))) {
                let item = bag_item(r, &me)?;
                // (VERSIONED COPIES of a bag — its copy by this writer, and this node's own element: `versioned`.)
                if let Io::Put { params, state, .. } = &item {
                    crate::versioned::wrote_writers(h, &r.space(), params, state);
                }
                io.push(item);
            }
            let current = match cat_o.opened() {
                Ok(data::Step::Ready(rs)) => craftworks_feed::merge(&[(me, &rs)]).get(t.as_bytes()).map(|row| row.id),
                _ => None,
            };
            let env = craftworks_feed::envelope((me, cat_o.writer.seq() + 1), current, Some(&data::catalog_value(data::Place::Blinded, None)));
            let step = cat_o.prepare_row(t.as_bytes(), &env).ok_or("the catalog would not take the row")?;
            io.push(signed(h, member, &mut cat_o, step)?);
            r.took_own(c, &me, "tables", &cat_name, cat_o.state(), cat.map(|(_, b)| b).unwrap_or_default());
            carried(h, c, &io);
            return Ok(Next::More(Sent { io, confirm: vec![cat_o.id_bytes()], blocks: false }));
        }
    }

    // Its tree's blocks as fetched (sealed): what it is read from again.
    let held_blocks = feed.as_ref().map(|(_, b)| b.clone()).unwrap_or_default();
    let mut o = feed_open(c, r, &me, name, &label, feed);
    // DUE A FLUSH first: its blocks PUT and confirmed, then (the next call: the same flush, made again) the step
    // naming its root.
    if data::flush_due(o.pending_rows(), rows.len()) {
        if !create {
            return Err(format!("its feed of {name} is due a flush: a page does it (its tree blocks would stay on this node)"));
        }
        if let Ok(data::Step::Ready(f)) = o.flush() {
            if !blocks_put {
                let (io, confirm) = block_puts(c, &f)?;
                carried(h, c, &io);
                return Ok(Next::More(Sent { io, confirm, blocks: true }));
            }
            let io = vec![signed(h, member, &mut o, (f.seq, f.hash))?];
            let mut blocks = held_blocks;
            blocks.extend(f.blocks.iter().cloned());
            r.took_own(c, &me, name, &label, o.state(), blocks);
            return Ok(Next::More(Sent { io, confirm: vec![o.id_bytes()], blocks: false }));
        }
    }
    // The rows as VERSIONS over what the merge holds now.
    let merged = r.rows(name);
    let seq = o.writer.seq() + 1;
    let versions: Vec<(Vec<u8>, Vec<u8>)> = rows
        .iter()
        .map(|(k, v)| (k.clone(), craftworks_feed::envelope((me, seq), merged.get(k).map(|row| row.id), v.as_deref())))
        .collect();
    let step = o.prepare_rows(&versions).ok_or("the feed would not take the rows")?;
    let io = signed(h, member, &mut o, step)?;
    r.took_own(c, &me, name, &label, o.state(), held_blocks);
    carried(h, c, std::slice::from_ref(&io));
    Ok(Next::Done(Sent { io: vec![io], confirm: vec![o.id_bytes()], blocks: false }))
}

/// EVERY CONTRACT THIS NODE MAKES IS CARRIED BY ITS PAGES too (interim — FOUNDATION §3 "A SOLE HOLDER's WRITES ARE
/// CARRIED BY ITS PAGE"; `door::page_carry`): a PUT here — a new feed, the space's catalog, a writers-bag item, a
/// flush's blocks — is a delegate's PUT, which freenet 0.2.146 stores on this node and hosts nowhere: no other holder
/// at the moment it is made, and this node's own pages read it NOT THERE once none of them follows it. Live k93 on
/// bccc310 (12-20, fw): MID's node made the space's `tables` catalog (15:02:53.797, "initial state installed",
/// BROADCAST_NO_TARGETS); MID's page logged out 1.2 s later, nothing carried it; NEW's page on the same node asked it
/// 11 ms after its login and fw answered NotFound in 41 ms ("asked, not there") — the row on MID never read on NEW.
/// (Only the PUTs: an UPDATE of a contract a page made is served — hosted by that page's PUT.)
pub(crate) fn carried<H: Host>(h: &mut H, c: &Codes, io: &[Io]) {
    #[cfg(test)]
    if NO_WRITE_CARRY.with(|x| x.get()) {
        return;
    }
    let puts: Vec<([u8; 32], &Io)> = io
        .iter()
        .filter_map(|x| {
            let Io::Put { code, params, .. } = x else { return None };
            let hash = match code {
                Code::Tail => c.tail_hash,
                Code::Bag => c.bag_hash,
                Code::Sealed => c.sealed_hash,
                Code::Block => c.block_hash,
                Code::Piece => return None,
            };
            Some((crate::upkeep::id_of(&hash, params), x))
        })
        .collect();
    if !puts.is_empty() {
        crate::door::page_carry(h, &puts);
    }
}

/// This writer's item in the space's writers bag: `{ w }`, sealed OPEN — the one sealing of the writers list
/// (`table::seal_open_item`, as `index.spacePoint` seals it): every member reads it whatever epochs they hold
/// (10-16: sealed here with epoch 0's key, a member without epoch 0 could not read what the node listed). The same bytes
/// however often it is listed (`account::bags::open_nonce`): a round made again lists it again, and changes nothing.
fn bag_item(r: &Reading, me: &[u8; 32]) -> Result<Io, String> {
    let space = r.space();
    let value = serde_json::json!({ "w": table::hex(me) });
    let item = table::seal_open_item(&space, &value, craftworks_account::bags::open_nonce(value.to_string().as_bytes()));
    let address = table::sealed_bag_address(&space, "writers");
    let state = craftworks_bag_contract::encode(&address, &[craftworks_account::bags::grind(&address, &item)]);
    Ok(Io::Put { code: Code::Bag, params: address.to_vec(), state })
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (`sim_tests`): a public tree's flush refused, as before G2c phase 2.
    pub(crate) static NO_PUBLIC_FLUSH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (bccc310): a node's write makes contracts its pages never carry.
    pub(crate) static NO_WRITE_CARRY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testhost::Map;
    const TAIL: &[u8] = crate::testnet::TAIL;

    /// A node: its identity's store, and what it holds of the one tail written here (`None`: it cannot say).
    struct Node(Map, Option<Option<Vec<u8>>>);
    impl Host for Node {
        fn get_secret(&self, key: &[u8]) -> Option<Vec<u8>> {
            self.0.get_secret(key)
        }
        fn set_secret(&mut self, key: &[u8], value: &[u8]) -> bool {
            self.0.set_secret(key, value)
        }
        fn node_holds(&self, _: &[u8; 32]) -> Option<Option<Vec<u8>>> {
            self.1.clone()
        }
    }
    /// EVERY KIND OF TAIL a node writes for an account: its card, its channel, its feed in a space — each its table's
    /// name, key and signer.
    fn kinds() -> Vec<(&'static str, Node, [u8; 32], [u8; 32], Signer<Node>)> {
        ["card", "channel", "space feed"]
            .into_iter()
            .map(|k| {
                let w = crate::account_tests::world(true);
                let data = ed25519_dalek::SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
                let (key, sign): (_, Signer<Node>) = if k == "space feed" { (identity::upkeep_space_writer(&w.h, &w.member).unwrap(), identity::upkeep_sign_space) } else { (data, identity::upkeep_sign_channel) };
                (k, Node(w.h, None), w.member, key, sign)
            })
            .collect()
    }
    fn open(key: &[u8; 32], state: Option<&[u8]>) -> data::Open {
        let mut o = data::Open::new(TAIL, key, "a-table-of-this-test");
        o.public = true;
        if let Some(st) = state {
            assert!(o.absorb(st));
        }
        o
    }
    fn put(h: &mut Node, m: &[u8; 32], key: &[u8; 32], on: Option<&[u8]>, row: &str, sign: Signer<Node>) -> Result<(Io, Vec<u8>), String> {
        let mut o = open(key, on);
        let step = o.prepare_rows(&[(row.as_bytes().to_vec(), b"1".to_vec())]).unwrap();
        signed_with(h, m, &mut o, step, sign).map(|io| (io, o.state()))
    }
    fn rows(key: &[u8; 32], state: &[u8]) -> Vec<String> {
        let Ok(data::Step::Ready(r)) = open(key, Some(state)).opened() else { panic!("opens") };
        r.into_iter().map(|(k, _)| String::from_utf8(k).unwrap()).collect()
    }
    fn wake(h: &mut Node) {
        identity::upkeep_woke(h);
        woke(h);
    }

    /// NOTHING IS WRITTEN FROM AN OLD COPY: a page's step (`posts`) signed here, the node's write (`beekem`) built on the
    /// step before it. The page's step held by the node: refused, at any wake-up, its row there once it is read. Still on
    /// its way: refused, and read when it lands. (On d90aad2f the first write went out as a whole state without `posts`.)
    #[test]
    fn a_step_not_read_is_never_written_over() {
        for (kind, mut h, m, key, sign) in kinds() {
            let one = put(&mut h, &m, &key, None, "devices", sign).unwrap().1;
            let two = put(&mut h, &m, &key, Some(&one), "posts", sign).unwrap().1;
            // On its way.
            h.1 = Some(Some(one.clone()));
            for _ in 0..UNREAD_WAIT {
                assert!(put(&mut h, &m, &key, Some(&one), "beekem", sign).is_err(), "{kind}: still on its way");
                wake(&mut h);
            }
            // Landed, the round's copy still the old one: whatever was waited.
            h.1 = Some(Some(two.clone()));
            for _ in 0..5 {
                assert!(put(&mut h, &m, &key, Some(&one), "beekem", sign).is_err(), "{kind}: the node holds a later step");
                wake(&mut h);
            }
            let (io, three) = put(&mut h, &m, &key, Some(&two), "beekem", sign).unwrap();
            assert!(matches!(io, Io::Update { .. }), "{kind}: a step on what the node holds");
            assert_eq!(rows(&key, &three), ["beekem", "devices", "posts"], "{kind}");
            assert!(unread(&h).is_empty(), "{kind}");
        }
    }

    /// A step signed that never landed (a page closed between signing and sending): written past once it was waited for
    /// and the copy read again still lacks it. A tail the node no longer holds: waited for afresh, never written over.
    #[test]
    fn a_step_that_never_landed_is_written_past() {
        for (kind, mut h, m, key, sign) in kinds() {
            let one = put(&mut h, &m, &key, None, "devices", sign).unwrap().1;
            put(&mut h, &m, &key, Some(&one), "lost", sign).unwrap();
            h.1 = Some(None);
            for _ in 0..9 {
                assert!(put(&mut h, &m, &key, Some(&one), "beekem", sign).is_err(), "{kind}: not held here");
                wake(&mut h);
            }
            h.1 = Some(Some(one.clone()));
            let mut waited = 0;
            let state = loop {
                match put(&mut h, &m, &key, Some(&one), "beekem", sign) {
                    Ok((io, st)) => {
                        assert!(matches!(io, Io::Put { .. }), "{kind}: a whole state");
                        break st;
                    }
                    Err(_) => wake(&mut h),
                }
                waited += 1;
                assert!(waited < 6, "{kind}: written in the end");
            };
            assert_eq!(rows(&key, &state), ["beekem", "devices"], "{kind}");
        }
    }

    /// A contract read NOT THERE is not asked again at once, until the node holds it: its page made it since.
    #[test]
    fn what_the_node_holds_by_now_is_read_again_at_once() {
        let (_, mut h, ..) = kinds().remove(0);
        let get = || vec![Io::Get { id: [7; 32], subscribe: true }];
        assert_eq!(crate::door::issue(&mut h, get()).0.len(), 1);
        crate::door::got(&mut h, &[7; 32], None);
        crate::door::take_answered(&mut h);
        h.1 = Some(None);
        assert!(crate::door::issue(&mut h, get()).0.is_empty(), "read not there");
        h.1 = Some(Some(vec![1]));
        assert_eq!(crate::door::issue(&mut h, get()).0.len(), 1, "made meanwhile");
    }

    /// A tail read NOT THERE that the node holds by now (its page made it meanwhile): read first.
    #[test]
    fn a_tail_made_meanwhile_is_read_first() {
        for (kind, mut h, m, key, sign) in kinds() {
            let one = put(&mut h, &m, &key, None, "devices", sign).unwrap().1;
            h.1 = Some(Some(one));
            assert!(put(&mut h, &m, &key, None, "beekem", sign).is_err(), "{kind}");
        }
    }
}
