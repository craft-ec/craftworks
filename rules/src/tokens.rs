//! TOKENS in the page's core: what every token action shares — a step's answer (`Want` read these, `Sign` this, `Done`),
//! the context (token code, beacon, key log code), this node as the account's DEVICE, a chain's params, a put — so the
//! editions (`editions`) and the wallet (`wallet`) build on one set. Pure, over what the page has read.

use craftworks_clock_contract as C;
use craftworks_token_contract as t;
use craftworks_wallet::{Asking, Held, Wallet};
use t::{ChainParams, Definition, State};

/// A contract's state as the page read it: `None` not read yet, `Some(empty)` read and not there.
pub type Got<'a> = &'a dyn Fn(&[u8; 32]) -> Option<Vec<u8>>;

/// One step of an edition action.
#[derive(Debug, PartialEq)]
pub enum Step<T> {
    /// Read these contracts, then ask again.
    Want(Vec<[u8; 32]>),
    /// Have the identity delegate sign this (`TokenSign`), then ask again with its signature.
    Sign(Vec<u8>),
    Done(T),
}

impl<T> Step<T> {
    pub fn map<U>(self, f: impl FnOnce(T) -> U) -> Step<U> {
        match self {
            Step::Want(w) => Step::Want(w),
            Step::Sign(m) => Step::Sign(m),
            Step::Done(x) => Step::Done(f(x)),
        }
    }
}

/// What it works with: the token's code (its hash names every token contract), the beacon (the clock every
/// chain is stamped by) and the key log's code hash (a chain's owner's keys).
pub struct Ctx {
    pub code_hash: [u8; 32],
    pub beacon: [u8; 32],
    pub idlog: [u8; 32],
}

/// The account's DEVICE as the page knows it: its node key, the credential its owner key gave it (from the account's
/// devices), the key seq of that owner key, and the signatures the delegate gave so far.
pub struct Device {
    pub public: [u8; 32],
    pub credential: Vec<u8>,
    pub key_seq: u32,
    pub sigs: Vec<(Vec<u8>, [u8; 64])>,
}

/// A PUT: a token contract (by its params) and its state.
#[derive(Debug, Clone, PartialEq)]
pub struct Put {
    pub params: Vec<u8>,
    pub state: Vec<u8>,
}

pub fn short(b: &[u8; 32]) -> String {
    b[..6].iter().map(|x| format!("{x:02x}")).collect()
}

pub fn there(got: Got, id: &[u8; 32]) -> Result<Option<Vec<u8>>, [u8; 32]> {
    match got(id) {
        None => Err(*id),
        Some(b) if b.is_empty() => Ok(None),
        Some(b) => Ok(Some(b)),
    }
}

/// A chain's params: `owner`'s chain of `token` (`item`: a numbered copy's, else zero) — on the TOKEN's own beacon and
/// key log (its definition's), whatever this page's clock.
pub fn chain(ctx: &Ctx, d: &Definition, token: &[u8; 32], owner: &[u8; 32], item: [u8; 32]) -> ChainParams {
    ChainParams { code_hash: ctx.code_hash, definition: *token, owner: *owner, beacon: d.beacon, idlog: d.idlog, item }
}

/// A token this page can WRITE: one stamped by this page's clock (`ctx.beacon` — the heights it reads are that
/// beacon's; a token on another beacon is read here, never written).
pub fn on_our_clock(ctx: &Ctx, d: &Definition) -> Result<(), String> {
    if d.beacon != ctx.beacon {
        return Err(format!("this token runs on another clock (beacon {}), not this site's", short(&d.beacon)));
    }
    Ok(())
}

pub fn device_of(dev: &Device) -> Asking {
    Asking::new(dev.public, dev.credential.clone(), dev.key_seq, dev.sigs.clone())
}

/// This node's DEVICE from the account's credentials as the page holds them (its group's): the one for this node key,
/// its key seq the key log's event whose key signed it (what the token checks a writer by).
pub fn device(public: [u8; 32], creds: &[Vec<u8>], keys: &craftworks_idlog_contract::Log, sigs: Vec<(Vec<u8>, [u8; 64])>) -> Result<Device, &'static str> {
    for c in creds {
        let Some((_, owner, node, _)) = craftworks_identity::read_credential(c) else { continue };
        if node != public {
            continue;
        }
        if let Some(seq) = keys.events.iter().position(|e| e.key == owner) {
            return Ok(Device { public, credential: c.clone(), key_seq: seq as u32, sigs });
        }
    }
    Err("no credential of this node on the account's key log")
}

/// An account's CHAIN of a token as read (`tok`: the token and, for a numbered copy, its item), with the token's
/// definition and the account's key log. A chain not there is EMPTY when the account is the token's creator with a
/// genesis (it begins it: [`begin`]); anyone else's chain not there is `Ok(None)` — it holds none.
pub fn holding(ctx: &Ctx, got: Got, tok: &t::Tok, owner: &[u8; 32]) -> Result<Step<Option<(Held, craftworks_idlog_contract::Log)>>, String> {
    let d = match there(got, &tok.definition) {
        Err(w) => return Ok(Step::Want(vec![w])),
        Ok(None) => return Err(format!("the token {} is not there", short(&tok.definition))),
        Ok(Some(b)) => Definition::decode(&b).ok_or("not a token definition")?,
    };
    let p = chain(ctx, &d, &tok.definition, owner, tok.item);
    let mut want = Vec::new();
    let mut read = |x: [u8; 32]| match there(got, &x) {
        Err(w) => {
            want.push(w);
            None
        }
        Ok(b) => Some(b),
    };
    let (mine, keys) = (read(p.id()), read(p.keys_id()));
    let (Some(mine), Some(keys)) = (mine, keys) else { return Ok(Step::Want(want)) };
    let state = match mine {
        Some(b) => State::decode(&b).ok_or("the account's chain does not read")?,
        None if d.genesis_owner == *owner && d.genesis_amount > 0 => State::default(),
        None => return Ok(Step::Done(None)),
    };
    let keys = craftworks_idlog_contract::read(owner, &keys.ok_or("the account's key log is not there")?).ok_or("the account's key log does not verify")?;
    Ok(Step::Done(Some((Held { params: p, definition: d, state, blocks: Default::default() }, keys))))
}

/// BEGIN `held` if it is a creator's chain not begun: its genesis appended. `Some(message)`: the delegate signs it first.
pub fn begin(w: &Wallet, asking: &Asking, held: &mut Held, now: u64) -> Result<Option<Vec<u8>>, String> {
    if !held.state.entries.is_empty() || held.definition.genesis_owner != held.params.owner || held.definition.genesis_amount == 0 {
        return Ok(None);
    }
    let g = w.genesis(held, now);
    if let Some(m) = asking.next() {
        return Ok(Some(m));
    }
    held.state.entries.extend(g.map_err(String::from)?);
    Ok(None)
}

/// The CLOCK `id` as read (TOKEN §5b: its tables say whose signature counts when). `Ok(None)`: not there, or not a clock.
pub fn clock_of(got: Got, id: &[u8; 32]) -> Result<Option<C::State>, [u8; 32]> {
    Ok(there(got, id)?.and_then(|b| C::wire::decode(&b)))
}

/// Is entry `seq` of chain `p` (its state `s`) ACCEPTED — 11 of the clock's 16 votes signed it (`witness::accepted`)?
/// `Done(Ok(n))`: the votes counted; `Done(Err(why))`: not (yet). What a wallet credits money on.
pub fn accepted(got: Got, p: &ChainParams, s: &State, seq: u64) -> Result<Step<Result<usize, String>>, String> {
    let e = s.entries.iter().find(|e| e.seq == seq).ok_or("the entry not held")?;
    Ok(accepted_at(got, p.code_hash, p.beacon, &p.id(), seq, &e.hash()).map(|r| r.map(|a| a.votes).map_err(String::from)))
}

/// Is the statement of standing epoch `epoch` with ROOT `root` ACCEPTED — the clock's votes signed that root at its
/// `statement::witness_place`, none of them lent (`wallet::payable`)? What a payout by it rests on: a root anyone may
/// post, value only once signed (TOKEN §7d).
pub fn statement_accepted(got: Got, code_hash: [u8; 32], clock: [u8; 32], epoch: u64, root: &[u8; 32]) -> Result<Step<Result<usize, String>>, String> {
    let place = craftworks_reputation::statement::witness_place(epoch);
    Ok(accepted_at(got, code_hash, clock, &place, 0, root).map(|r| r.and_then(t::wallet::payable).map(|a| a.votes).map_err(String::from)))
}

/// A PLACE'S WITNESS SIGNATURES' container (TOKEN §7a, `witness::Params`): (`chain`, `seq`), signed by the votes of `clock`.
pub fn witness_at(code_hash: [u8; 32], clock: [u8; 32], chain: &[u8; 32], seq: u64) -> t::witness::Params {
    t::witness::Params { code_hash, clock, chain: *chain, seq }
}

/// Its SIGNATURES as `read` reads them (none if not there) — what every reader here reads a place's signatures by.
pub fn witness_sigs(read: &dyn Fn([u8; 32]) -> Option<Vec<u8>>, p: &t::witness::Params) -> Vec<t::witness::WitnessSig> {
    read(p.id()).map(|b| p.sigs(&b)).unwrap_or_default()
}

/// ACCEPTANCE at a PLACE (`place`, `seq`: a chain entry's, or a statement's) of `entry` (its hash, or a root).
fn accepted_at(got: Got, code_hash: [u8; 32], clock: [u8; 32], place: &[u8; 32], seq: u64, entry: &[u8; 32]) -> Step<Result<t::witness::Accepted, t::Why>> {
    let at = witness_at(code_hash, clock, place, seq);
    let (c, sigs) = match (clock_of(got, &clock), there(got, &at.id())) {
        (Ok(c), Ok(b)) => (c, b.map(|b| at.sigs(&b)).unwrap_or_default()),
        (c, b) => return Step::Want(c.err().into_iter().chain(b.err()).collect()),
    };
    let Some(c) = c else { return Step::Done(Err("the clock is not there")) };
    Step::Done(t::witness::accepted(&|h| c.table_at(h).cloned(), place, seq, entry, &sigs))
}

/// THE VOTES for tests (TOKEN §5b): a clock whose first table is sixteen holders of one vote each, at a height past
/// every entry's; and `witness`: an entry signed by some of them into its place's signatures container.
#[cfg(any(test, feature = "testlot"))]
pub mod testlot {
    use super::*;
    use ed25519_dalek::{Signer as _, SigningKey};
    use std::collections::HashMap;
    use t::witness::WitnessSig;

    /// The test clock's height.
    pub const TOP: u64 = 3 * t::supply::EPOCH;
    pub const E1: u64 = t::supply::EPOCH;
    /// Votes one short of enough, enough, and all.
    pub const SHORT: usize = C::NEED as usize - 1;
    pub const ENOUGH: usize = C::NEED as usize;
    pub const ALL: usize = C::VOTES as usize;

    /// Each holder's witness key (its seat's `by`).
    pub struct Votes {
        pub keys: Vec<SigningKey>,
    }

    /// The clock's state: `votes`' table (`lent`: made under a loan), the heights `steps` its steps, one each.
    pub fn state(votes: &Votes, lent: bool, steps: impl Iterator<Item = u64>) -> C::State {
        let seats = votes.keys.iter().enumerate().map(|(n, k)| C::Seat { group: [n as u8; 32], key: [n as u8; 32], by: k.verifying_key().to_bytes(), votes: 1, tip: [0; 32] }).collect();
        let first = C::Table { n: 0, from: 0, prev: [0; 32], given: 0, loan: lent as u64, reserve: [0; 32], trust: (0, [0; 32]), seats };
        C::State { beat: 1, first: Some(first), steps: steps.map(|h| C::Step { h, n: 0, by: [0; 32], reveal: [0; 32], sigs: vec![] }).collect(), ..Default::default() }
    }

    /// The clock `id` (code `code`) in `got` with a step at every height `from..=to`: the newest in its state, all of them
    /// in its logs. Returned whole.
    pub fn run(votes: &Votes, got: &mut HashMap<[u8; 32], Vec<u8>>, code: &[u8; 32], id: [u8; 32], from: u64, to: u64) -> C::State {
        let all = state(votes, false, from..=to);
        got.insert(id, C::wire::encode(&C::State { steps: all.steps[all.steps.len().saturating_sub(64)..].to_vec(), ..all.clone() }));
        for index in C::log::Params::of(id, from).index..=C::log::Params::of(id, to).index {
            let p = C::log::Params { clock: id, index };
            let steps = all.steps.iter().filter(|s| C::log::Params::of(id, s.h) == p).cloned().collect();
            got.insert(t::id(code, &p.encode()), C::log::Log { beat: 1, steps }.encode());
        }
        all
    }

    /// The clock of `ctx` in `got`, at [`TOP`].
    pub fn votes(ctx: &Ctx, got: &mut HashMap<[u8; 32], Vec<u8>>) -> Votes {
        let v = Votes { keys: (0..ALL as u8).map(|n| SigningKey::from_bytes(&[110 + n; 32])).collect() };
        got.insert(ctx.beacon, C::wire::encode(&state(&v, false, std::iter::once(TOP))));
        v
    }

    fn sign(v: &Votes, got: &mut HashMap<[u8; 32], Vec<u8>>, at: t::witness::Params, entry: [u8; 32], n: usize) {
        let items: Vec<([u8; 32], WitnessSig)> = v.keys[..n].iter().map(|k| (k.verifying_key().to_bytes(), WitnessSig { chain: at.chain, seq: at.seq, entry, at: 0, sig: k.sign(&WitnessSig::message(&at.chain, at.seq, &entry, 0)).to_bytes() })).collect();
        got.insert(at.id(), at.state(&items));
    }

    /// Entry `seq` of chain `p` (state `s`) SIGNED by `n` votes, into its place's signatures container.
    pub fn witness(v: &Votes, got: &mut HashMap<[u8; 32], Vec<u8>>, p: &ChainParams, s: &State, seq: u64, n: usize) {
        let e = s.entries.iter().find(|e| e.seq == seq).unwrap();
        sign(v, got, witness_at(p.code_hash, p.beacon, &p.id(), seq), e.hash(), n);
    }

    /// The epoch STATEMENT `root` signed by `n` votes (at its witness place).
    pub fn witness_statement(v: &Votes, got: &mut HashMap<[u8; 32], Vec<u8>>, ctx: &Ctx, epoch: u64, root: &[u8; 32], n: usize) {
        sign(v, got, witness_at(ctx.code_hash, ctx.beacon, &craftworks_reputation::statement::witness_place(epoch), 0), *root, n);
    }

    struct Dev {
        key: SigningKey,
        cred: Vec<u8>,
    }
    impl craftworks_wallet::Device for Dev {
        fn public(&self) -> [u8; 32] {
            self.key.verifying_key().to_bytes()
        }
        fn sign(&self, m: &[u8]) -> [u8; 64] {
            self.key.sign(m).to_bytes()
        }
        fn credential(&self) -> Vec<u8> {
            self.cred.clone()
        }
        fn key_seq(&self) -> u32 {
            0
        }
    }

    /// A NEW TOKEN's first entries, stamped at `stamp`: the token "G" made, its chain put in `got` — its first entry's
    /// queue item, its chain and state. That entry has nothing before it and cites nothing: a holder may sign it by the rule
    /// alone.
    pub fn genesis(ctx: &Ctx, got: &mut HashMap<[u8; 32], Vec<u8>>, stamp: u64) -> (craftworks_wallet::queue::Queued, ChainParams, State) {
        let owner_seed = [71u8; 32];
        let next = SigningKey::from_bytes(&[91; 32]).verifying_key().to_bytes();
        let ev = craftworks_idlog_contract::Event::signed(0, [0; 32], &owner_seed, craftworks_idlog_contract::commit(&next), [1; 32], [1; 32], vec![]).unwrap();
        let log = craftworks_idlog_contract::Log { events: vec![ev] };
        let did = log.events[0].id();
        let key = SigningKey::from_bytes(&[109; 32]);
        let cred = craftworks_identity::credential(&did, &key.verifying_key().to_bytes(), &[7; 32], &owner_seed);
        let dev = Dev { key, cred };
        let d = Definition { code_hash: ctx.code_hash, decimals: 0, min_send: 1, genesis_owner: did, genesis_amount: 100, name: b"G".to_vec(), nonce: [9; 16], beacon: ctx.beacon, margin: 2, idlog: ctx.idlog, mint: None, freeze: None, ids: t::Ids::None, royalty: None, cap: 0, item: [0; 32], version: [0; 32], soulbound: false, transfer_fee: None, sale: None, matched: None };
        let id = t::id(&ctx.code_hash, &d.encode());
        let mut h = Held { params: chain(ctx, &d, &id, &did, [0; 32]), definition: d.clone(), state: State::default(), blocks: Default::default() };
        h.state.entries = Wallet { device: &dev, keys: &log }.genesis(&h, stamp).unwrap();
        got.insert(id, d.encode());
        got.insert(h.params.id(), h.state.encode());
        got.insert(h.params.keys_id(), log.encode());
        let q = craftworks_wallet::queue::Queued { token: t::Tok { definition: id, item: [0; 32] }, owner: did, seq: h.state.entries[0].seq };
        (q, h.params, h.state)
    }

    /// Resolve a step whose reads are all in `got` (a read not there: read and NOT THERE).
    pub fn done<T>(f: &dyn Fn(Got) -> Result<Step<T>, String>, got: &HashMap<[u8; 32], Vec<u8>>) -> Result<T, String> {
        let mut g = got.clone();
        for _ in 0..16 {
            let gg = g.clone();
            match f(&|x| gg.get(x).cloned())? {
                Step::Done(x) => return Ok(x),
                Step::Want(w) => w.into_iter().for_each(|x| {
                    g.entry(x).or_default();
                }),
                Step::Sign(_) => return Err("a step that signs".into()),
            }
        }
        Err("no end".into())
    }

    #[test]
    fn an_entry_counts_once_eleven_votes_signed_it_and_a_statement_only_if_none_was_lent() {
        let ctx = Ctx { code_hash: [9; 32], beacon: [7; 32], idlog: [6; 32] };
        let mut got = HashMap::new();
        let v = votes(&ctx, &mut got);
        let (q, p, s) = genesis(&ctx, &mut got, 5);
        let not = Err::<usize, String>("an entry its committee has not witnessed".into());
        let root = [0x5A; 32];
        for (n, is) in [(0, not.clone()), (SHORT, not.clone()), (ENOUGH, Ok(ENOUGH)), (ALL, Ok(ENOUGH))] {
            let mut g = got.clone();
            witness(&v, &mut g, &p, &s, q.seq, n);
            witness_statement(&v, &mut g, &ctx, 5, &root, n);
            let entry = |g: &HashMap<_, _>| done(&|g| accepted(g, &p, &s, q.seq), g).unwrap();
            let statement = |g: &HashMap<_, _>, r: &[u8; 32]| done(&|g| statement_accepted(g, ctx.code_hash, ctx.beacon, 5, r), g).unwrap();
            assert_eq!((entry(&g), statement(&g, &root), statement(&g, &[1; 32])), (is.clone(), is.clone(), not.clone()));
            // While votes are lent to the seed: what there is moves, nothing new is paid. No clock: nothing counts.
            g.insert(ctx.beacon, C::wire::encode(&state(&v, true, std::iter::once(TOP))));
            assert_eq!((entry(&g), statement(&g, &root).is_ok()), (is, false));
            g.remove(&ctx.beacon);
            assert!(entry(&g).is_err() && statement(&g, &root).is_err());
        }
    }
}
