//! COPIES: what a person cannot make again, held apart from the node's cache and PUT BACK when the network has lost it
//! (owner 12-28: "actively check and put critical user profile table back"). The identity delegate's `kept` reads those
//! contracts again, which brings one back only while some other node has it; gone from all, nothing made it again.
//!
//! WHAT: the lists the page hands (`Request::Hand`, by `keep.js`) — the account's catalog, key log, devices, inbox; its
//! tables' heads; its bags; its tables' blocks. And last, giving way to all of these, a share of what OTHERS wrote in its
//! spaces (12-28: freenet follows 256 contracts a delegate and a table is hundreds; a member's nodes gone, its table was
//! put back by nobody). Never a file. Each is a PUBLIC state as the network holds it (signed or
//! sealed): nothing secret is here, so no PIN, and nothing here can write what its owner did not sign.
//!
//! A COPY FOLLOWS THE NODE's (`look`): every few minutes each contract is looked at on this node (a host call, no read of
//! the network). There and newer: the copy is it. There and OLDER than the copy (a page that found nothing began the
//! table anew): the copy is PUT, and the contract's own merge says which stands. NOT there: asked of the network; found
//! nowhere on `MISSES` askings `AGAIN_MS` apart (slow is not gone), it is PUT from the copy.
//!
//! WHY AN OLD COPY UNDOES NOTHING: a PUT is merged by the contract (a tail's highest signed step, a bag's union, a log's
//! longest chain), and where a newer state is anywhere to be found the asking finds it first. What its owner let go of —
//! a table deleted, moved to a new key — is in no list handed, and its copy is dropped (`Hand`).
//!
//! FOLLOWED too, the account's own contracts, its heads and its bags (`FOLLOWS`): what freenet lets go last. The copy is for
//! when it goes all the same, and for the minutes after a start.
//!
//! SEVERAL DEVICES: each has its copies; each waits its own time more (`jitter`) before a PUT and asks once again, so
//! the first puts it back and the rest find it.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub type Id = [u8; 32];
/// The first bytes of a question and an answer (an identity's never read as one of these).
pub const MAGIC: &[u8; 4] = b"CWCP";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Request {
    /// A list as it is now (`account/name`); `rank`: what gives way last is 0. `add`: beside what the list had (a page
    /// knows only the bags it read), the oldest let go past `LIST_MAX`. In no list any more: its copy dropped.
    /// `root`: the list is a TREE's blocks (`…/t/<its table's contract, hex>`), and this is the root they are of.
    Hand { list: String, rank: u8, add: bool, ids: Vec<Id>, root: Option<Id> },
    /// How a contract is made (its parameters, its code's hash): what a PUT of it needs beside its state.
    Made { id: Id, code: Id, params: Vec<u8> },
    /// A contract code (each once).
    Code { code: Vec<u8> },
    Status,
    /// Everything let go (a later build has taken over: this one is unregistered next). (NEW ONES GO LAST: positions.)
    Clear,
    /// A page found this table's head or blocks NOT THERE and is about to show or write it: its copies handed to the page
    /// (`after`: those past this one), which PUTs them — so what is written next goes on top of them, never instead. BY
    /// THE PAGE, not from here: freenet to 0.2.160 does not serve a node's own pages what its delegate put (#6409).
    Back { id: Id, after: Option<Id> },
    /// Every list whose name begins so, let go: a space left (what others wrote in it is under its name).
    LetGo { under: Vec<String> },
    /// The page has just REGISTERED this build on the node: freenet ended every follow of it when it was unregistered, and
    /// keeps its store. No place is taken any more; what is to be followed is followed anew.
    Registered,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Answer {
    /// Those of the list not known how they are made (`Made` wanted), at most `WANT`.
    Wanted { ids: Vec<Id> },
    /// `Made`: taken; `code`: whether its code is wanted (`Code`).
    Taken { code: bool },
    /// `full`: known, no room for a copy. `back`: put back since ever. `missing`: not on this node now. `waiting`: to be
    /// followed, no place for it; `stale`: places taken by what is in no such list any more, or matters
    /// less than the first that waits (`Registered` frees them all).
    Status { known: u32, copies: u32, bytes: u64, full: u32, missing: u32, back: u64, waiting: u32, stale: u32 },
    Refused,
    /// `had`: there is a copy of it. `next`: what to ask `after` for the rest.
    Back { had: bool, puts: Vec<Put>, next: Option<Id> },
}
/// One contract as copied; `code`: its hash (the page has the code).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Put {
    pub id: Id,
    pub code: Id,
    pub params: Vec<u8>,
    pub state: Vec<u8>,
}
fn framed<T: Serialize>(id: u32, x: &T) -> Vec<u8> {
    [&MAGIC[..], &id.to_le_bytes(), &bincode::serialize(x).expect("encodes")].concat()
}
fn unframed<T: for<'a> Deserialize<'a>>(b: &[u8]) -> Option<(u32, T)> {
    let b = b.strip_prefix(MAGIC)?;
    Some((u32::from_le_bytes(b.get(..4)?.try_into().ok()?), bincode::deserialize(&b[4..]).ok()?))
}
pub use contract_keys::code_hash;
/// How a contract is made, from its code and parameters (`Made`).
pub fn made(id: Id, code: &[u8], params: &[u8]) -> Request {
    Request::Made { id, code: contract_keys::code_hash(code), params: params.to_vec() }
}
pub fn encode_request(id: u32, r: &Request) -> Vec<u8> {
    framed(id, r)
}
pub fn decode_request(b: &[u8]) -> Option<(u32, Request)> {
    unframed(b)
}
pub fn encode_answer(id: u32, a: &Answer) -> Vec<u8> {
    framed(id, a)
}
pub fn decode_answer(b: &[u8]) -> Option<(u32, Answer)> {
    unframed(b)
}

/// ITS BOUNDS. The node gives a delegate 64 MiB by default, a file counted in 4 KiB steps and the index's history with it.
pub const BYTES_MAX: u64 = 40 * 1024 * 1024;
pub const IDS_MAX: usize = 4096;
pub const LIST_MAX: usize = 1024;
/// (TWO MiB: a full private River room is about 1.4 MB, by River's own size test.)
const STATE_MAX: usize = 2 * 1024 * 1024;
/// (River's room program is 1.2 MB.)
const CODE_MAX: usize = 4 * 1024 * 1024;
const WANT: usize = 64;
/// A look at everything known, and what one run looks at, copies, asks and puts at most.
const LOOK_EVERY: u64 = 5 * 60_000;
const LOOKS: usize = 512;
const LOOK_BYTES: usize = 4 * 1024 * 1024;
/// (A copy is three writes of the store, 6 to 12 ms each of what the node gives an unprompted run; a page's run is free.)
const COPIES: usize = 6;
const COPIES_FREE: usize = 64;
/// (FOUR: the most freenet lets a delegate have under way; the rest it answers "not found".)
const ASKS: usize = 4;
/// (TEN: of 64 a run handed it, freenet took ten and dropped the rest with no word: 12-28, 0.2.160 and 1.0.0.)
const PUTS: usize = 10;
/// Those answered, the next are asked at once, this long from a wake-up (a network that answers slowly: at the next one).
const GO_ON_MS: u64 = 20_000;
/// GONE: not found on this many askings, this far apart (and a device's own while more before the last).
const MISSES: u8 = 2;
const AGAIN_MS: u64 = 10 * 60_000;
const JITTER_MS: u64 = 10 * 60_000;
/// One put back or found again is left alone this long.
const REST_MS: u64 = 60 * 60_000;
/// Copies handed to a page in one answer (`Back`).
const HANDED: usize = 32;
const HANDED_BYTES: usize = 256 * 1024;
/// FOLLOWED, the lowest ranks first: a followed contract is out of freenet's count, update-time and bandwidth limits and
/// goes last for disk or memory (1.0.0, `decision.rs`). A delegate follows 256 at most and cannot stop following one; past
/// it freenet drops the one that CHANGED LONGEST AGO and says nothing: a device list before a busy table.
const FOLLOWS: usize = 240;
/// So a place once taken is held until this build is registered again (`Registered`), and each rank stops short of the one
/// before it: a space made later finds places for its catalog (0) and its heads (1) past many bags (2).
const FOLLOWS_OF: [usize; 3] = [FOLLOWS, 232, 216];
const FOLLOWS_A_RUN: usize = 8;
/// The lists followed: the account's own contracts, its heads, its bags — never a table's blocks, a CATALOG's either, which
/// are handed at its rank (12-28, 40 spaces: 400 of them for the 240 places, among 219 heads and bags, and each change of a
/// catalog makes new ones).
const RANK_FOLLOWED: u8 = 2;

/// What OTHERS wrote: this rank and past it, and how many contracts of it.
const RANK_OTHERS: u8 = 5;
const OTHERS_MAX: usize = 1024;

/// The node, to this delegate.
pub trait Host {
    fn get(&self, key: &[u8]) -> Option<Vec<u8>>;
    fn set(&mut self, key: &[u8], v: &[u8]) -> bool;
    fn remove(&mut self, key: &[u8]);
    /// The state this node holds of a contract, asked of nobody.
    fn held(&self, id: &Id) -> Option<Vec<u8>>;
    fn now(&self) -> u64;
}
#[derive(Debug, PartialEq)]
pub enum Io {
    Get(Id),
    Follow(Id),
    Put { code: Vec<u8>, params: Vec<u8>, state: Vec<u8> },
}

#[derive(Clone, Default, Debug, PartialEq, Serialize, Deserialize)]
struct Entry {
    rank: u8,
    /// How it is made; `None`: not told yet.
    code: Option<Id>,
    /// Its copy: which (`c/<id>/<n>`), its bytes, its state's hash. `n` 0: none.
    n: u32,
    len: u32,
    hash: Id,
    misses: u8,
    /// Not asked, nor put, before.
    not_before: u64,
    missing: bool,
    followed: bool,
    /// The lowest rank of the lists it is in that are followed (`RANK_FOLLOWED`, no tree's); none: never followed.
    follow: Option<u8>,
    /// Not put over an older one of this node's before.
    not_over: u64,
    /// The root its copy names, where it is a table's head.
    root: Option<Id>,
    /// Its copy was PUT and taken: what the node holds since is the merge of both (`look`).
    merged: bool,
}
#[derive(Default, Serialize, Deserialize)]
struct Index {
    all: BTreeMap<Id, Entry>,
    lists: BTreeMap<String, (u8, Vec<Id>)>,
    /// The root each tree's list is of. The list before it is kept beside it (`WAS`) until the head's copy has moved.
    roots: BTreeMap<String, Id>,
    /// Where the next run looks on, and when this look began.
    at: Option<Id>,
    looked: u64,
    back: u64,
    /// Asked and put, not answered yet, and when this wake-up was.
    out: u32,
    woken: u64,
    /// EVERY contract this build ever followed, in no list any more too: freenet keeps a delegate's follows over a restart
    /// (0.2.137 on) and ends none of them, so each holds its place for good.
    follows: BTreeSet<Id>,
    /// This device's own number (its first run's time and what it was asked): how long it waits more than others.
    own: u64,
}
const INDEX: &[u8] = b"index";
const WAS: &str = "/was";
/// The end of the name of the list of a table's tree.
fn tree_of(id: &Id) -> String {
    format!("/t/{}", id.iter().map(|b| format!("{b:02x}")).collect::<String>())
}
fn copy_key(id: &Id, n: u32) -> Vec<u8> {
    [&b"c/"[..], id, &n.to_le_bytes()].concat()
}
fn made_key(id: &Id) -> Vec<u8> {
    [&b"m/"[..], id].concat()
}
fn code_key(hash: &Id) -> Vec<u8> {
    [&b"k/"[..], hash].concat()
}
fn load<H: Host>(h: &H) -> Index {
    h.get(INDEX).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn save<H: Host>(h: &mut H, x: &Index, was: &[u8]) {
    let b = bincode::serialize(x).expect("encodes");
    if b != was {
        h.set(INDEX, &b);
    }
}
impl Index {
    fn bytes(&self) -> u64 {
        self.all.values().filter(|e| e.n > 0).map(|e| charge(e.len as usize)).sum()
    }
    fn jitter(&self, id: &Id) -> u64 {
        let h = blake3::hash(&[&self.own.to_le_bytes()[..], id].concat());
        u64::from_le_bytes(h.as_bytes()[..8].try_into().expect("8")) % JITTER_MS
    }
}
fn charge(len: usize) -> u64 {
    (len.max(1).div_ceil(4096) * 4096) as u64
}
fn drop_copy<H: Host>(h: &mut H, id: &Id, e: &mut Entry) {
    if e.n > 0 {
        h.remove(&copy_key(id, e.n));
    }
    (e.n, e.len, e.hash) = (0, 0, [0; 32]);
}

/// A QUESTION of a page's; `site`: whose page, as the node names it. A site's lists are its own: it adds to, lets go and is
/// handed back those alone.
pub fn serve<H: Host>(h: &mut H, site: &str, r: Request) -> Answer {
    let own = format!("{site} ");
    let was = h.get(INDEX).unwrap_or_default();
    let mut x = load(h);
    if x.own == 0 {
        x.own = h.now().max(1);
    }
    let a = match r {
        Request::Hand { list, rank, add, ids, root } => {
            if list.len() > 200 || ids.len() > IDS_MAX {
                return Answer::Refused;
            }
            let list = own + &list;
            let mut now: Vec<Id> = Vec::new();
            let had = if add { x.lists.get(&list).map(|l| l.1.clone()).unwrap_or_default() } else { Vec::new() };
            let mut seen = BTreeSet::new();
            now.extend(ids.into_iter().chain(had).filter(|i| seen.insert(*i)));
            now.truncate(if add { LIST_MAX } else { IDS_MAX });
            // (A TREE THAT MOVED: the blocks the head's copy still names stay until that copy moves, `whole`.)
            if x.roots.get(&list) != root.as_ref() {
                if let (Some(r), Some(l)) = (x.roots.remove(&list), x.lists.get(&list).cloned()) {
                    let was = format!("{list}{WAS}");
                    if !x.roots.contains_key(&was) {
                        x.roots.insert(was.clone(), r);
                        x.lists.insert(was, l);
                    }
                }
            }
            if let Some(r) = root {
                x.roots.insert(list.clone(), r);
            }
            if now.is_empty() {
                x.lists.remove(&list);
            } else {
                x.lists.insert(list.clone(), (rank, now.clone()));
            }
            settle(h, &mut x);
            x.looked = 0; // (Looked at from the next run.)
            Answer::Wanted { ids: now.into_iter().filter(|i| x.all.get(i).is_some_and(|e| e.code.is_none())).take(WANT).collect() }
        }
        Request::Made { id, code, params } => {
            // (A contract IS its code and its parameters: nothing else is taken for it.)
            if contract_keys::instance(&code, &params) != id || !x.all.contains_key(&id) {
                return Answer::Refused;
            }
            h.set(&made_key(&id), &params);
            x.all.get_mut(&id).expect("known").code = Some(code);
            Answer::Taken { code: h.get(&code_key(&code)).is_none() }
        }
        Request::Code { code } => {
            let hash = contract_keys::code_hash(&code);
            if code.len() > CODE_MAX || !x.all.values().any(|e| e.code == Some(hash)) {
                return Answer::Refused;
            }
            h.set(&code_key(&hash), &code);
            Answer::Taken { code: false }
        }
        Request::Back { id, after } => back(h, &mut x, &own, &id, after),
        Request::Clear => {
            x.lists.retain(|l, _| !l.starts_with(&own));
            x.roots.retain(|l, _| !l.starts_with(&own));
            settle(h, &mut x);
            Answer::Taken { code: false }
        }
        Request::LetGo { under } => {
            let of = |l: &String| under.iter().any(|u| !u.is_empty() && l.strip_prefix(&own).is_some_and(|l| l.starts_with(u.as_str())));
            x.lists.retain(|l, _| !of(l));
            x.roots.retain(|l, _| !of(l));
            settle(h, &mut x);
            Answer::Taken { code: false }
        }
        Request::Registered => {
            x.follows.clear();
            x.all.values_mut().for_each(|e| e.followed = false);
            Answer::Taken { code: false }
        }
        Request::Status => {
            let n = |f: &dyn Fn(&Entry) -> bool| x.all.values().filter(|e| f(e)).count() as u32;
            Answer::Status { known: x.all.len() as u32, copies: n(&|e| e.n > 0), bytes: x.bytes(), full: n(&|e| e.n == 0 && e.code.is_some() && !e.missing), missing: n(&|e| e.missing), back: x.back,
                waiting: waiting(&x).count() as u32,
                stale: { let first = waiting(&x).min(); x.follows.iter().filter(|i| x.all.get(*i).and_then(|e| e.follow).is_none_or(|r| first.is_some_and(|w| w < r))).count() as u32 } }
        }
    };
    save(h, &x, &was);
    a
}
/// A TABLE's COPIES as they are, `HANDED` at most: its blocks, then its head (nobody reads a head before its blocks).
fn back<H: Host>(h: &H, x: &mut Index, own: &str, id: &Id, after: Option<Id>) -> Answer {
    if x.all.get(id).is_none_or(|e| e.n == 0) || !x.lists.iter().any(|(l, (_, ids))| l.starts_with(own) && ids.contains(id)) {
        return Answer::Back { had: false, puts: Vec::new(), next: None };
    }
    let of = tree_of(id);
    let blocks = x.lists.iter().filter(|(l, _)| l.starts_with(own) && l.trim_end_matches(WAS).ends_with(&of)).flat_map(|(_, l)| l.1.clone());
    let blocks: BTreeSet<Id> = blocks.filter(|b| b != id && after.is_none_or(|a| *b > a)).collect();
    let (mut puts, mut bytes, mut next) = (Vec::new(), 0, None);
    for i in blocks.into_iter().chain([*id]) {
        let Some(Io::Put { code, params, state }) = x.all.get(&i).and_then(|e| put(h, &i, e)) else { continue };
        if puts.len() >= HANDED || (bytes > 0 && bytes + state.len() > HANDED_BYTES) {
            next = puts.last().map(|p: &Put| p.id);
            break;
        }
        bytes += state.len();
        puts.push(Put { id: i, code: contract_keys::code_hash(&code), params, state });
    }
    x.back += puts.len() as u64;
    Answer::Back { had: true, puts, next }
}
/// The entries as the lists say: each at its lowest rank, at most `IDS_MAX` (the lowest ranks first); the rest dropped. Of
/// WHAT OTHERS WROTE (`RANK_OTHERS`) a share: whole tables, `OTHERS_MAX` contracts in all, in an order of this device's
/// own — another member's holds others — and a list that does not fit is let go.
fn settle<H: Host>(h: &mut H, x: &mut Index) {
    let mut others: Vec<(Id, String, usize)> = x.lists.iter().filter(|(_, l)| l.0 >= RANK_OTHERS).map(|(n, l)| (*blake3::hash(&[&x.own.to_le_bytes()[..], n.trim_end_matches(WAS).as_bytes()].concat()).as_bytes(), n.clone(), l.1.len())).collect();
    others.sort();
    let mut n = 0;
    for (_, name, len) in others {
        if n + len > OTHERS_MAX {
            x.lists.remove(&name);
            x.roots.remove(&name);
        } else {
            n += len;
        }
    }
    let mut by: Vec<(u8, &Vec<Id>)> = x.lists.values().map(|(r, l)| (*r, l)).collect();
    by.sort_by_key(|l| l.0);
    let mut want: BTreeMap<Id, u8> = BTreeMap::new();
    for (r, l) in by {
        for id in l {
            if want.len() < IDS_MAX || want.contains_key(id) {
                want.entry(*id).or_insert(r);
            }
        }
    }
    let gone: Vec<Id> = x.all.keys().filter(|i| !want.contains_key(*i)).copied().collect();
    for id in gone {
        let mut e = x.all.remove(&id).expect("there");
        drop_copy(h, &id, &mut e);
        h.remove(&made_key(&id));
    }
    let mut follow: BTreeMap<Id, u8> = BTreeMap::new();
    for (_, (r, l)) in x.lists.iter().filter(|(n, l)| l.0 <= RANK_FOLLOWED && !n.contains("/t/")) {
        for id in l {
            let f = follow.entry(*id).or_insert(*r);
            *f = (*f).min(*r);
        }
    }
    for (id, rank) in want {
        let e = x.all.entry(id).or_default();
        (e.rank, e.follow) = (rank, follow.get(&id).copied());
    }
}

/// Whether `held` is behind the copy: a tail at a lower step; anything else (a set, a log: they only grow) shorter —
/// unless the copy was just put and taken (`merged`): shorter still, it is a contract that SHRINKS (a River room: someone
/// removed, a message deleted), and the merge is what stands.
fn behind(params: &[u8], held: &[u8], copy: &[u8], merged: bool) -> bool {
    match (craftworks_data::tail_state_seq(params, held), craftworks_data::tail_state_seq(params, copy)) {
        (Some(a), Some(b)) => a < b,
        (None, Some(_)) => true,
        _ => !merged && held.len() < copy.len(),
    }
}

/// A HEAD IS COPIED WITH ITS TREE, never ahead of it (a head put back without the blocks it names opens nowhere):
/// whether the blocks of `root` are copied — or there is no room for them, or nobody hands this table's tree.
fn whole(x: &Index, id: &Id, root: Option<Id>) -> bool {
    let Some(root) = root else { return true };
    let of = tree_of(id);
    let room = BYTES_MAX.saturating_sub(x.bytes()) > STATE_MAX as u64;
    let mut of = x.lists.iter().filter(|(l, _)| l.ends_with(&of)).peekable();
    // (Handed by any site: one of them whole is enough.)
    of.peek().is_none() || of.any(|(name, (_, blocks))| x.roots.get(name) == Some(&root) && blocks.iter().all(|b| x.all.get(b).map_or(true, |e| e.n > 0 || !room)))
}

/// THE NODE STARTED: what is followed is asked for again, in case the node lost it (one it still has costs nothing). The
/// PLACES stay taken (`Index::follows`).
pub fn started<H: Host>(h: &mut H) {
    let was = h.get(INDEX).unwrap_or_default();
    let mut x = load(h);
    x.looked = 0;
    x.all.values_mut().for_each(|e| e.followed = false);
    save(h, &x, &was);
}

/// A WAKE-UP (or a page's `Status`: `free`): the look, and what of it is to be followed, asked or put.
pub fn woke<H: Host>(h: &mut H, free: bool) -> Vec<Io> {
    let was = h.get(INDEX).unwrap_or_default();
    let mut x = load(h);
    let now = h.now();
    if x.all.is_empty() || now == 0 {
        return Vec::new();
    }
    let mut io = Vec::new();
    if x.at.is_some() || now.saturating_sub(x.looked) >= LOOK_EVERY {
        if x.at.is_none() {
            x.looked = now;
        }
        look(h, &mut x, now, if free { COPIES_FREE } else { COPIES }, &mut io);
    }
    follow(h, &mut x, &mut io);
    due(h, &mut x, now, &mut io);
    // (An idle run writes nothing.)
    x.out = network(&io);
    if x.out > 0 {
        x.woken = now;
    }
    save(h, &x, &was);
    io
}
/// Of these, those the node answers later.
fn network(io: &[Io]) -> u32 {
    io.iter().filter(|i| !matches!(i, Io::Follow(_))).count() as u32
}
/// THE LOOK, `LOOKS` a run, going on where the last stopped.
fn look<H: Host>(h: &mut H, x: &mut Index, now: u64, most: usize, io: &mut Vec<Io>) {
    let from = x.at.take();
    let ids: Vec<Id> = x.all.keys().filter(|i| from.is_none_or(|f| **i > f)).take(LOOKS).copied().collect();
    let (mut copied, mut bytes, mut read, mut last, mut wait) = (0, x.bytes(), 0, from, false);
    let mut settled = true;
    for id in ids {
        if read >= LOOK_BYTES || copied >= most {
            break;
        }
        last = Some(id);
        let mut e = x.all[&id].clone();
        let Some(st) = h.held(&id).filter(|s| !s.is_empty()) else {
            e.merged = false;
            if !e.missing {
                (e.missing, e.misses, e.not_before) = (true, 0, e.not_before.max(now));
            }
            x.all.insert(id, e);
            continue;
        };
        read += st.len();
        (e.missing, e.misses) = (false, 0);
        let merged = std::mem::take(&mut e.merged);
        let hash = *blake3::hash(&st).as_bytes();
        if e.code.is_some() && hash != e.hash && st.len() <= STATE_MAX {
            let params = h.get(&made_key(&id)).unwrap_or_default();
            let root = craftworks_data::tail_state_root(&params, &st);
            let had = (e.n > 0).then(|| h.get(&copy_key(&id, e.n))).flatten();
            if had.as_ref().is_some_and(|c| behind(&params, &st, c, merged)) {
                // (THE NODE's IS BEHIND: the copy put, once an hour at most; merged there, the next look takes it.)
                if e.not_over <= now && io.len() < PUTS {
                    if let Some(p) = put(h, &id, &e) {
                        io.push(p);
                        e.not_over = now + REST_MS;
                    }
                }
            } else if e.n > 0 && e.root != root && !whole(x, &id, root) {
                // (Its blocks handed and not copied yet: looked at again at the next run.)
                wait |= x.roots.iter().any(|(l, r)| Some(*r) == root && l.ends_with(&tree_of(&id)));
            } else {
                let room = BYTES_MAX.saturating_sub(bytes - if e.n > 0 { charge(e.len as usize) } else { 0 });
                let need = charge(st.len());
                if need <= room || make_room(h, x, &id, e.rank, need - room) {
                    let n = e.n + 1;
                    if h.set(&copy_key(&id, n), &st) {
                        // (The new one kept before the old one goes: a run stopped between leaves one.)
                        if e.n > 0 {
                            h.remove(&copy_key(&id, e.n));
                        }
                        if e.root != root {
                            let was = format!("{}{WAS}", tree_of(&id));
                            x.lists.retain(|l, _| !l.ends_with(&was));
                            x.roots.retain(|l, _| !l.ends_with(&was));
                            settled = false;
                        }
                        (e.n, e.len, e.hash, e.root) = (n, st.len() as u32, hash, root);
                        copied += 1;
                    }
                }
            }
        }
        x.all.insert(id, e);
        bytes = x.bytes();
    }
    if !settled {
        settle(h, x);
    }
    if wait {
        x.looked = 0;
    }
    // (The end reached: the next look is a new one.)
    x.at = last.filter(|l| x.all.range((std::ops::Bound::Excluded(*l), std::ops::Bound::Unbounded)).next().is_some());
}
fn wants_follow(e: &Entry) -> bool {
    !e.followed && !e.missing && e.n > 0 && e.follow.is_some()
}
/// The ranks of what is to be followed and has no place.
fn waiting(x: &Index) -> impl Iterator<Item = u8> + '_ {
    x.all.values().filter(|e| wants_follow(e)).filter_map(|e| e.follow).filter(|r| !room(x, *r))
}
/// Whether there is a place to follow one of `rank`.
fn room(x: &Index, rank: u8) -> bool {
    x.follows.len() < FOLLOWS_OF[rank as usize]
}
fn follow<H: Host>(h: &H, x: &mut Index, io: &mut Vec<Io>) {
    let mut of: Vec<(u8, Id)> = x.all.iter().filter(|(_, e)| wants_follow(e)).filter_map(|(i, e)| Some((e.follow?, *i))).collect();
    of.sort();
    let mut n = 0;
    for (rank, id) in of {
        if n >= FOLLOWS_A_RUN {
            break;
        }
        // (No place for one of its rank; gone since it was looked at: a follow of it is an asking of the network, counted
        // with those.)
        if !x.follows.contains(&id) && !room(x, rank) || h.held(&id).is_none() {
            continue;
        }
        x.all.get_mut(&id).expect("there").followed = true;
        x.follows.insert(id);
        n += 1;
        io.push(Io::Follow(id));
    }
}
/// `need` bytes freed of copies of a HIGHER rank than `rank`; `false`: not enough of them (none dropped).
fn make_room<H: Host>(h: &mut H, x: &mut Index, id: &Id, rank: u8, need: u64) -> bool {
    let mut of: Vec<(u8, Id, u64)> = x.all.iter().filter(|(i, e)| *i != id && e.n > 0 && e.rank > rank).map(|(i, e)| (e.rank, *i, charge(e.len as usize))).collect();
    of.sort_by(|a, b| b.cmp(a));
    if of.iter().map(|o| o.2).sum::<u64>() < need {
        return false;
    }
    let mut freed = 0;
    for (_, i, n) in of {
        if freed >= need {
            break;
        }
        let mut e = x.all.remove(&i).expect("there");
        drop_copy(h, &i, &mut e);
        x.all.insert(i, e);
        freed += n;
    }
    true
}
fn put<H: Host>(h: &H, id: &Id, e: &Entry) -> Option<Io> {
    Some(Io::Put { code: h.get(&code_key(&e.code?))?, params: h.get(&made_key(id))?, state: (e.n > 0).then(|| h.get(&copy_key(id, e.n))).flatten()? })
}
/// THE MISSING, the lowest ranks first: put back where not found on `MISSES` askings, then the others asked for.
fn due<H: Host>(h: &mut H, x: &mut Index, now: u64, io: &mut Vec<Io>) {
    let mut of: Vec<(bool, u8, Id)> = x.all.iter().filter(|(_, e)| e.missing && e.not_before <= now).map(|(i, e)| (e.misses < MISSES, e.rank, *i)).collect();
    of.sort();
    for (_, _, id) in of {
        let mut e = x.all[&id].clone();
        if network(io) as usize >= if e.misses < MISSES { ASKS } else { PUTS } {
            break;
        }
        if e.misses < MISSES {
            io.push(Io::Get(id));
            // (No answer at all: asked again, not counted.)
            e.not_before = now + AGAIN_MS;
        } else {
            if let Some(p) = put(h, &id, &e) {
                io.push(p);
                x.back += 1;
            }
            // (Taken, this node holds it at the next look. Refused — 0.2.160 a contract whose related one, put with it, is not
            // there yet — or dropped: put again.)
            e.not_before = now + AGAIN_MS;
        }
        x.all.insert(id, e);
    }
}
/// What the node answered: an asking — there (this node holds it again: the next look sees it), or nowhere — or a PUT,
/// taken or refused.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Said {
    There,
    Nowhere,
    Put(bool),
}
/// ANSWERED. The last of them: the next ones.
pub fn answered<H: Host>(h: &mut H, id: &Id, said: Said) -> Vec<Io> {
    let was = h.get(INDEX).unwrap_or_default();
    let mut x = load(h);
    let now = h.now();
    let jitter = x.jitter(id);
    if let (Said::Put(taken), Some(e)) = (said, x.all.get_mut(id)) {
        // (Only one put over what the node held: put where nothing was, what is found there next may be another's older one.)
        e.merged = taken && !e.missing;
    } else if let Some(e) = x.all.get_mut(id).filter(|e| e.missing) {
        if said == Said::There {
            (e.missing, e.misses, e.not_before) = (false, 0, now + REST_MS);
        } else {
            e.misses += 1;
            // (The last asking comes a device's own while later; found nowhere then, it is put at the next run.)
            e.not_before = if e.misses >= MISSES { now } else { now + AGAIN_MS + jitter };
        }
    }
    let mut io = Vec::new();
    x.out = x.out.saturating_sub(1);
    if x.out == 0 && now.saturating_sub(x.woken) < GO_ON_MS {
        due(h, &mut x, now, &mut io);
        x.out = network(&io);
    }
    save(h, &x, &was);
    io
}

#[cfg(all(target_family = "wasm", feature = "freenet-main-delegate"))]
mod entry {
    use super::*;
    use freenet_stdlib::prelude::*;

    struct Ctx<'a>(&'a mut DelegateCtx);
    impl Host for Ctx<'_> {
        fn get(&self, key: &[u8]) -> Option<Vec<u8>> {
            self.0.get_secret(key)
        }
        fn set(&mut self, key: &[u8], v: &[u8]) -> bool {
            self.0.set_secret(key, v)
        }
        fn remove(&mut self, key: &[u8]) {
            self.0.remove_secret(key);
        }
        fn held(&self, id: &Id) -> Option<Vec<u8>> {
            self.0.get_contract_state(id)
        }
        fn now(&self) -> u64 {
            freenet_stdlib::time::now().timestamp_millis().max(0) as u64
        }
    }
    fn send(io: Vec<Io>) -> Vec<OutboundDelegateMsg> {
        io.into_iter()
            .map(|x| match x {
                Io::Follow(id) => OutboundDelegateMsg::SubscribeContractRequest(SubscribeContractRequest::new(ContractInstanceId::new(id))),
                Io::Get(id) => OutboundDelegateMsg::GetContractRequest(GetContractRequest::new(ContractInstanceId::new(id))),
                Io::Put { code, params, state } => {
                    let c = ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(std::sync::Arc::new(ContractCode::from(code)), Parameters::from(params))));
                    OutboundDelegateMsg::PutContractRequest(PutContractRequest::new(c, WrappedState::new(state), RelatedContracts::default()))
                }
            })
            .collect()
    }

    struct Copies;
    #[delegate(manifest(lifecycle = [NodeStarted], capabilities = [Background], wakeups = [look = 60]))]
    impl DelegateInterface for Copies {
        fn process(ctx: &mut DelegateCtx, _p: Parameters<'static>, origin: Option<MessageOrigin>, inbound: InboundDelegateMsg) -> Result<Vec<OutboundDelegateMsg>, DelegateError> {
            let mut c = Ctx(ctx);
            Ok(match inbound {
                InboundDelegateMsg::ApplicationMessage(m) => {
                    // (A web app the node names, or nobody: another delegate is refused.)
                    let Some((id, r)) = decode_request(&m.payload)else { return Ok(Vec::new()) };
                    let Some(MessageOrigin::WebApp(site)) = &origin else { return Ok(Vec::new()) };
                    let look = r == Request::Status;
                    let a = serve(&mut c, &site.to_string(), r);
                    let mut out = vec![OutboundDelegateMsg::ApplicationMessage(ApplicationMessage::new(encode_answer(id, &a)).processed(true))];
                    if look {
                        out.extend(send(woke(&mut c, true)));
                    }
                    out
                }
                InboundDelegateMsg::WakeupFired { .. } => send(woke(&mut c, false)),
                InboundDelegateMsg::Lifecycle(_) => {
                    started(&mut c);
                    Vec::new()
                }
                InboundDelegateMsg::GetContractResponse(r) => {
                    let io = answered(&mut c, &r.contract_id, if r.state.is_some() { Said::There } else { Said::Nowhere });
                    send(io)
                }
                InboundDelegateMsg::PutContractResponse(r) => {
                    let io = answered(&mut c, &r.contract_id, Said::Put(r.result.is_ok()));
                    send(io)
                }
                _ => Vec::new(),
            })
        }
    }
}

#[cfg(test)]
mod tests;
