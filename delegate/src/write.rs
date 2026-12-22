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

/// A prepared step signed by the identity and committed: what to send. A step the identity refuses as a FORK (it signed
/// this tail further — a step of upkeep's or a page's that never landed): the network ANSWERED with what it holds (the
/// state read), so this step goes PAST those, as a whole state (as a page does: `tail_skip`).
fn signed<H: Host>(h: &mut H, member: &[u8; 32], o: &mut data::Open, step: (u64, [u8; 32])) -> Result<Io, String> {
    signed_with(h, member, o, step, identity::upkeep_sign_space)
}
/// The one step signed by `sign` (a space feed's member key, or the account's channel's data key — K8.5).
pub(crate) type Signer<H> = fn(&mut H, &[u8; 32], &[u8], u64, &[u8; 32]) -> Result<[u8; 64], String>;
pub(crate) fn signed_with<H: Host>(h: &mut H, member: &[u8; 32], o: &mut data::Open, (seq, hash): (u64, [u8; 32]), sign: Signer<H>) -> Result<Io, String> {
    let sig = match sign(h, member, &o.params, seq, &hash) {
        Ok(sig) => sig,
        Err(why) => {
            let last: Option<u64> = why.strip_prefix("WouldFork { last_seq: ").and_then(|r| r.trim_end_matches(" }").parse().ok());
            let (Some(last), true) = (last, o.on_network) else { return Err(why) };
            let (seq, hash) = o.skip_to(last).ok_or("the step could not go past the identity's")?;
            sign(h, member, &o.params, seq, &hash)?
        }
    };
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

/// WRITE `rows` (key, value; `None`: deleted) into this member's feed of table `name` (short), as read by `r`. `nonce`:
/// fresh bytes for a writers-bag item (upkeep's randomness). `blocks_put`: a flush's blocks were put and confirmed (the
/// last call's `Sent::blocks`): its step now. `create`: whether a contract made here reaches the network
/// (`upkeep::creates`) — when not, a write that needs one (a new feed, a flush's blocks) is refused before anything is
/// signed.
#[allow(clippy::too_many_arguments)]
pub fn rows<H: Host>(h: &mut H, member: &[u8; 32], c: &Codes, r: &mut Reading, name: &str, rows: &[(Vec<u8>, Option<Vec<u8>>)], nonce: [u8; 12], blocks_put: bool, create: bool) -> Result<Next, String> {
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
                let item = bag_item(r, &me, nonce)?;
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
fn carried<H: Host>(h: &mut H, c: &Codes, io: &[Io]) {
    #[cfg(test)]
    if NO_WRITE_CARRY.with(|x| x.get()) {
        return;
    }
    let puts: Vec<([u8; 32], &Io)> = io
        .iter()
        .filter_map(|x| {
            let Io::Put { code, params, .. } = x else { return None };
            let hash = match code {
                Code::Tail => contract_keys::code_hash(c.tail),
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
/// (10-16: sealed here with epoch 0's key, a member without epoch 0 could not read what the node listed).
fn bag_item(r: &Reading, me: &[u8; 32], nonce: [u8; 12]) -> Result<Io, String> {
    let space = r.space();
    let item = table::seal_open_item(&space, &serde_json::json!({ "w": table::hex(me) }), nonce);
    let address = table::sealed_bag_address(&space, "writers");
    let state = craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]);
    Ok(Io::Put { code: Code::Bag, params: address.to_vec(), state })
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (`sim_tests`): a public tree's flush refused, as before G2c phase 2.
    pub(crate) static NO_PUBLIC_FLUSH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (bccc310): a node's write makes contracts its pages never carry.
    pub(crate) static NO_WRITE_CARRY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
