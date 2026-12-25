//! CONTRIBUTIONS (TOKEN §7g) in the page's core: what someone gives, escrowed from their PRIVATE wallet to a contract of its
//! own (`craftworks_contribution_contract`), its split signed again as things are used, and — once it closed — SETTLED by
//! anyone: the escrow released, each receiver paid, each payout matched in $CRAFT. Pure, over `got`; the contracts and
//! witnesses hold every rule, nothing here decides one.
//!
//! It is given FOR the account `Params::by` (public: a level is), though its money came from a one-time address.

use crate::tokens::{accepted, chain, there, Ctx, Got, Put, Step};
use crate::wallet::{definition_of, out_of_private};
use craftworks_contribution_contract as K;
use craftworks_token_contract as t;
use craftworks_wallet::{stealth, Asking, Held, Sources, Wallet};
use ed25519_dalek::SigningKey;
use t::{Body, State};

pub use K::{Params, Split};

/// What a contribution is made with.
pub struct Terms {
    /// The contribution contract's code hash.
    pub code: [u8; 32],
    /// The account it is given by, and Craftworks'.
    pub by: [u8; 32],
    pub share: [u8; 32],
    /// Its first day (since 1970, UTC), its days, and the clock's height it closes at.
    pub first: u32,
    pub days: u16,
    pub close: u64,
    /// This contribution's own SECRET (32 fresh bytes, kept sealed): its splits' keys come from it.
    pub secret: [u8; 32],
}

/// One contribution MADE (one per chain that paid): its contract, with the first, empty split.
#[derive(Debug, Clone, PartialEq)]
pub struct Made {
    pub id: [u8; 32],
    pub put: Put,
    pub nonce: [u8; 16],
    pub amount: u128,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Given {
    pub made: Vec<Made>,
    /// The paying chains, and each one's rest on a fresh address of this wallet's (as a private send's).
    pub puts: Vec<Put>,
    pub rest: Vec<stealth::Announce>,
}

/// The key that signs the splits of what chain `payer` pays under `secret`.
pub fn key(secret: &[u8; 32], payer: &[u8; 32]) -> SigningKey {
    SigningKey::from_bytes(blake3::Hasher::new_derive_key("craftworks contribution split key").update(secret).update(payer).finalize().as_bytes())
}

/// GIVE `amount` of the token `id` from this wallet's stealth chains (`seed`, `mine`, `rand`: as `wallet::send_private`), at
/// clock height `now`: each paying chain's part a contribution of its own. PUT each `made` before `puts`: money is then
/// never escrowed to a contract that is not there.
#[allow(clippy::too_many_arguments)]
pub fn give(ctx: &Ctx, got: Got, terms: &Terms, id: &[u8; 32], seed: &[u8; 32], mine: &[([u8; 32], [u8; 32])], amount: u128, rand: &[u8; 32], now: u64) -> Result<Step<Given>, String> {
    let token = t::Tok { definition: *id, item: [0; 32] };
    if terms.close <= now {
        return Err("a contribution closed before it is made".into());
    }
    let mut to: Vec<(Params, SigningKey)> = Vec::new();
    let step = out_of_private(ctx, got, id, seed, mine, amount, rand, now, &mut |_, c, part| {
        let k = key(&terms.secret, &c.owner);
        let p = Params { token, payer: c.owner, by: terms.by, key: k.verifying_key().to_bytes(), share: terms.share, clock: ctx.beacon, first: terms.first, days: terms.days, close: terms.close };
        Params::decode(&p.encode()).ok_or("not a contribution: its days, or Craftworks giving to itself")?;
        let program = t::id(&terms.code, &p.encode());
        to.push((p, k));
        Ok(vec![(Body::Escrow { program, terms: p.terms(), amount: part, until: 0 }, part)])
    })?;
    let out = match step {
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
        Step::Done(o) => o,
    };
    let made = out.debits.iter().zip(&to).map(|((_, nonce, part), (p, k))| {
        let s = Split::sign(p, *nonce, *part, 1, 1, &[], k)?;
        Ok(Made { id: t::id(&terms.code, &p.encode()), put: Put { params: p.encode(), state: K::State(Some(s)).encode(p) }, nonce: *nonce, amount: *part })
    }).collect::<Result<_, &'static str>>()?;
    Ok(Step::Done(Given { made, puts: out.puts, rest: out.rest }))
}

/// The contribution `params` as read (`None`: not there), its split checked.
pub fn read(got: Got, code: &[u8; 32], params: &[u8]) -> Result<Step<Option<(Params, Split)>>, String> {
    let p = Params::decode(params).ok_or("not a contribution")?;
    Ok(match there(got, &t::id(code, params)) {
        Err(w) => Step::Want(vec![w]),
        Ok(None) => Step::Done(None),
        Ok(Some(b)) => Step::Done(K::State::decode(&p, &b)?.0.map(|s| (p, s))),
    })
}

/// WHO IT WENT TO through day `day` (`totals`: each receiver's to date), signed again over what stands. `None`: as it stands
/// already, or closed at `now`.
pub fn split(got: Got, code: &[u8; 32], params: &[u8], day: u16, totals: &[([u8; 32], u128)], secret: &[u8; 32], now: u64) -> Result<Step<Option<Put>>, String> {
    let (p, s) = match read(got, code, params)? {
        Step::Done(Some(x)) => x,
        Step::Done(None) => return Err("the contribution is not there".into()),
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    // (Never back to an earlier day: a page whose record is behind another device's.)
    if now >= p.close || day < s.day {
        return Ok(Step::Done(None));
    }
    let new = Split::sign(&p, s.escrow, s.amount, s.n + 1, day, totals, &key(secret, &p.payer))?;
    // (A day more with nobody new paid changes nothing: what is not split is Craftworks' whatever the day.)
    Ok(Step::Done((new.lines != s.lines).then(|| Put { params: params.to_vec(), state: K::State(Some(new)).encode(&p) })))
}

/// The money's chain and the entry that ESCROWED it, as read.
type Escrowed = (Held, craftworks_idlog_contract::Log, u64);

fn none() -> craftworks_idlog_contract::Log {
    craftworks_idlog_contract::Log { events: vec![] }
}

/// `owner`'s chain of the token `id` with its key log: empty where there is none (anyone's first credit begins it).
pub(crate) fn held(ctx: &Ctx, got: Got, id: &[u8; 32], owner: &[u8; 32]) -> Result<Step<(Held, craftworks_idlog_contract::Log)>, String> {
    let d = match definition_of(got, id)? {
        Err(w) => return Ok(Step::Want(vec![w])),
        Ok(d) => d,
    };
    crate::tokens::on_our_clock(ctx, &d)?;
    let p = chain(ctx, &d, id, owner, [0; 32]);
    let (c, k) = match (there(got, &p.id()), there(got, &p.keys_id())) {
        (Ok(c), Ok(k)) => (c, k),
        (c, k) => return Ok(Step::Want([c.err(), k.err()].into_iter().flatten().collect())),
    };
    let state = c.map(|b| State::decode(&b).ok_or("a chain that does not read")).transpose()?.unwrap_or_default();
    let keys = k.map(|b| craftworks_idlog_contract::read(owner, &b).ok_or("a key log that does not verify")).transpose()?.unwrap_or_else(none);
    Ok(Step::Done((Held { params: p, definition: d, state, blocks: Default::default() }, keys)))
}

fn escrowed(ctx: &Ctx, got: Got, id: &[u8; 32], p: &Params, s: &Split) -> Result<Step<Option<Escrowed>>, String> {
    Ok(held(ctx, got, &p.token.definition, &p.payer)?.map(|(h, keys)| {
        let seq = h.state.entries.iter().find(|e| e.nonce == s.escrow && matches!(&e.body, Body::Escrow { program, amount, terms, .. } if program == id && *amount == s.amount && *terms == p.terms())).map(|e| e.seq);
        seq.map(|n| (h, keys, n))
    }))
}

/// Is it REALLY GIVEN: its escrow in the chain it names, accepted by its witnesses, of the token `id` with `share` its house's?
/// `Err(why)`: not (yet). What a level counts (and `Params::by`, whose).
pub fn given(ctx: &Ctx, got: Got, code: &[u8; 32], id: &[u8; 32], share: &[u8; 32], params: &[u8]) -> Result<Step<Result<(Params, Split), String>>, String> {
    let (p, s) = match read(got, code, params)? {
        Step::Done(Some(x)) => x,
        Step::Done(None) => return Ok(Step::Done(Err("not there".into()))),
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    if p.token != (t::Tok { definition: *id, item: [0; 32] }) || p.share != *share || p.clock != ctx.beacon {
        return Ok(Step::Done(Err("a contribution of another network".into())));
    }
    let (h, _, seq) = match escrowed(ctx, got, &t::id(code, params), &p, &s)? {
        Step::Done(Some(x)) => x,
        Step::Done(None) => return Ok(Step::Done(Err("its money is not there".into()))),
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    Ok(accepted(got, &h.params, &h.state, seq)?.map(|r| r.map(|_| (p, s))))
}

/// A SETTLING step: what to put now, and what is still waited for (none: settled for everyone asked).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Settled {
    pub puts: Vec<Put>,
    pub left: Vec<String>,
}

/// What the program `id` (its `state`) gives this chain, by anyone's work: its escrows released, its payouts taken.
pub(crate) fn collect(id: &[u8; 32], state: &[u8], h: &Held, keys: &craftworks_idlog_contract::Log, at: u64) -> Result<Vec<t::Entry>, String> {
    let anyone = Asking::new([0; 32], vec![], 0, vec![]);
    Wallet { device: &anyone, keys }.collect(h, &Sources { chains: &[], blocks: &Default::default(), programs: &[(*id, state.to_vec())], shards: &[] }, at).map_err(String::from)
}
/// A chain with `more` entries, to put.
pub(crate) fn put(h: &Held, more: Vec<t::Entry>) -> Put {
    let mut st = h.state.clone();
    st.entries.extend(more);
    Put { params: h.params.encode(), state: st.encode() }
}

/// SETTLE it, by anyone, for the receivers `who` (`craft`: $CRAFT's id, its matches with it): its escrow RELEASED once it closed
/// for good (`wallet::SETTLE` heights past), then — that release accepted — each one's PAYOUT and MATCH, on their
/// own public chains. Run again until nothing is `left`.
#[allow(clippy::too_many_arguments)]
pub fn settle(ctx: &Ctx, got: Got, code: &[u8; 32], params: &[u8], who: &[[u8; 32]], craft: Option<&[u8; 32]>, now: u64) -> Result<Step<Settled>, String> {
    let id = t::id(code, params);
    let (p, s) = match read(got, code, params)? {
        Step::Done(Some(x)) => x,
        Step::Done(None) => return Err("the contribution is not there".into()),
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    let from = p.close.saturating_add(t::wallet::SETTLE);
    let mut out = Settled::default();
    if now < from {
        out.left.push(format!("closes at {} (now {now})", p.close));
        return Ok(Step::Done(out));
    }
    // (Its entries' names and work are the chain's: two who settle one within a beat write the same ones.)
    let at = now;
    let (h, keys, _) = match escrowed(ctx, got, &id, &p, &s)? {
        Step::Done(Some(x)) => x,
        Step::Done(None) => return Err("its money is not there".into()),
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    let state = K::State(Some(s.clone())).encode(&p);
    let sec = s.section(&p);
    let release = |h: &Held| h.state.entries.iter().find_map(|e| match &e.body {
        Body::Unescrow { escrow, verdict, .. } if *escrow == s.escrow && !t::is_superseded(&h.state, e.seq) => Some((e.seq, *verdict)),
        _ => None,
    });
    match release(&h) {
        None => {
            let more = collect(&id, &state, &h, &keys, at)?;
            out.puts.push(put(&h, more));
            out.left.push("its release, just made".into());
            return Ok(Step::Done(out));
        }
        Some((_, v)) if v != sec.hash() => return Err("released under another split".into()),
        Some((seq, _)) => match accepted(got, &h.params, &h.state, seq)? {
            Step::Done(Ok(_)) => {}
            Step::Done(Err(why)) => {
                out.left.push(format!("its release: {why}"));
                return Ok(Step::Done(out));
            }
            Step::Want(w) => return Ok(Step::Want(w)),
            Step::Sign(m) => return Ok(Step::Sign(m)),
        },
    }
    pay_out(ctx, got, &id, params, &state, who, craft, now, out)
}

/// The PAYOUTS and MATCHES of a program (`id`, its `params` and `state`) whose release is accepted, to `who`, each on its own
/// public chain: added to `out`.
#[allow(clippy::too_many_arguments)]
pub(crate) fn pay_out(ctx: &Ctx, got: Got, id: &[u8; 32], params: &[u8], state: &[u8], who: &[[u8; 32]], craft: Option<&[u8; 32]>, at: u64, mut out: Settled) -> Result<Step<Settled>, String> {
    let (sec, _) = t::escrow::Section::decode_prefix(state).ok_or("a program with no escrow section")?;
    let paid_in = t::round::rewarded(params).ok_or("not a contribution")?.0.definition;
    let mut want = Vec::new();
    let mut names: Vec<[u8; 32]> = who.to_vec();
    names.sort();
    names.dedup();
    for o in names.iter().filter(|o| sec.pays.iter().any(|x| x.2 == **o && x.3 > 0)) {
        for matched in [false, true] {
            let tok = match (matched, craft) {
                (false, _) => &paid_in,
                (true, Some(c)) => c,
                (true, None) => continue,
            };
            let (h, keys) = match held(ctx, got, tok, o)? {
                Step::Done(x) => x,
                Step::Want(w) => {
                    want.extend(w);
                    continue;
                }
                Step::Sign(m) => return Ok(Step::Sign(m)),
            };
            let mine = h.state.entries.iter().filter(|e| matches!(&e.body, Body::Payout { program, .. } | Body::Match { program, .. } if *program == *id) && !t::is_superseded(&h.state, e.seq)).map(|e| e.seq).max();
            if let Some(seq) = mine {
                match accepted(got, &h.params, &h.state, seq)? {
                    Step::Want(w) => want.extend(w),
                    Step::Done(Err(why)) => out.left.push(why),
                    _ => {}
                }
                continue;
            }
            let more = if matched { craftworks_wallet::matches(&h, &keys, id, params, state, at)? } else { collect(id, state, &h, &keys, at)? };
            if !more.is_empty() {
                out.puts.push(put(&h, more));
                out.left.push("a payout, just made".into());
            }
        }
    }
    if !want.is_empty() {
        return Ok(Step::Want(want));
    }
    Ok(Step::Done(out))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tokens::testlot::{done, votes, witness, ALL, SHORT, TOP};
    use std::collections::HashMap;
    use t::Definition;

    const CODE: [u8; 32] = [4; 32];
    const HOUSE: [u8; 32] = [90; 32];
    const BY: [u8; 32] = [91; 32];

    struct World {
        ctx: Ctx,
        got: HashMap<[u8; 32], Vec<u8>>,
        id: [u8; 32],
        craft: [u8; 32],
        mine: Vec<([u8; 32], [u8; 32])>,
        lot: crate::tokens::testlot::Votes,
    }
    const SEED: [u8; 32] = [21; 32];

    /// A wallet holding 700 and 300 at two one-time addresses, paid by the token's maker.
    fn world() -> World {
        let ctx = Ctx { code_hash: [9; 32], beacon: [7; 32], idlog: [6; 32] };
        let mut got = HashMap::new();
        let lot = votes(&ctx, &mut got);
        let maker = SigningKey::from_bytes(&[12; 32]);
        let next = SigningKey::from_bytes(&[151; 32]).verifying_key().to_bytes();
        let ev = craftworks_idlog_contract::Event::signed(0, [0; 32], &[101; 32], craftworks_idlog_contract::commit(&next), [1; 32], [1; 32], vec![]).unwrap();
        let log = craftworks_idlog_contract::Log { events: vec![ev] };
        let a = log.events[0].id();
        let d = Definition { code_hash: ctx.code_hash, decimals: 0, min_send: 1, genesis_owner: a, genesis_amount: 1_000, name: b"W".to_vec(), nonce: [1; 16], beacon: ctx.beacon, margin: 2, idlog: ctx.idlog, mint: None, freeze: None, ids: t::Ids::None, royalty: None, cap: 0, item: [0; 32], version: [0; 32], soulbound: false, transfer_fee: None, sale: None, matched: None };
        let id = t::id(&ctx.code_hash, &d.encode());
        let cd = craftworks_wallet::craft::definition(ctx.code_hash, ctx.beacon, ctx.idlog, t::Matched { paid: id, program: CODE, share: HOUSE });
        let craft = t::id(&ctx.code_hash, &cd.encode());
        got.insert(id, d.encode());
        got.insert(craft, cd.encode());
        got.insert(chain(&ctx, &d, &id, &a, [0; 32]).keys_id(), log.encode());
        let pk = maker.verifying_key().to_bytes();
        let mut dev = crate::tokens::device(pk, &[craftworks_identity::credential(&a, &pk, &[7; 32], &[101; 32])], &log, vec![]).unwrap();
        let mine = [(700u128, 1u8), (300, 2)].map(|(n, r)| {
            let to = stealth::pay(&stealth::Keys::from_seed(&SEED).public(), &[r; 32]).unwrap();
            let sent = loop {
                let g = |x: &[u8; 32]| Some(got.get(x).cloned().unwrap_or_default());
                match crate::wallet::send(&ctx, &g, &id, &a, &to.to, n, TOP - 100, &dev).unwrap() {
                    Step::Sign(m) => dev.sigs.push((m.clone(), ed25519_dalek::Signer::sign(&maker, &m).to_bytes())),
                    Step::Done(s) => break s,
                    Step::Want(_) => panic!(),
                }
            };
            take(&mut got, &lot, &sent.put, ALL);
            let ann = stealth::Announce { token: id, from: a, nonce: sent.nonce, to: to.to, r: to.r };
            let r = done(&|g| crate::wallet::receive_private(&ctx, g, &ann, TOP - 90), &got).unwrap();
            take(&mut got, &lot, &r.put.unwrap(), ALL);
            (to.r, to.to)
        }).to_vec();
        World { ctx, got, id, craft, mine, lot }
    }

    /// PUT a chain, every entry of it signed by `n` votes.
    fn take(got: &mut HashMap<[u8; 32], Vec<u8>>, lot: &crate::tokens::testlot::Votes, put: &Put, n: usize) {
        let (p, s) = (t::ChainParams::decode(&put.params).unwrap(), State::decode(&put.state).unwrap());
        got.insert(p.id(), put.state.clone());
        for e in &s.entries {
            witness(lot, got, &p, &s, e.seq, n);
        }
    }

    const CLOSE: u64 = TOP + 50;
    const FROM: u64 = CLOSE + t::wallet::SETTLE;
    fn terms() -> Terms {
        Terms { code: CODE, by: BY, share: HOUSE, first: 20_000, days: 30, close: CLOSE, secret: [33; 32] }
    }

    #[test]
    fn given_privately_split_as_used_and_settled_by_anyone_every_payout_matched() {
        let World { ctx, mut got, id, craft, mine, lot } = world();
        let give = |n: u128, got: &HashMap<_, _>| done(&|g| super::give(&ctx, g, &terms(), &id, &SEED, &mine, n, &[5; 32], TOP), got);
        assert_eq!(give(1_001, &got), Err("not enough: 1 short".into()));
        // 800: all of the 700 chain and 100 of the other, whose rest moves on — two contributions.
        let g = give(800, &got).unwrap();
        assert_eq!((g.made.iter().map(|m| m.amount).collect::<Vec<_>>(), g.puts.len(), g.rest.len()), (vec![700, 100], 2, 1));
        let m = &g.made[0];
        got.insert(m.id, m.put.state.clone());
        let real = |got: &HashMap<_, _>| done(&|x| given(&ctx, x, &CODE, &id, &HOUSE, &m.put.params), got).unwrap();
        assert!(real(&got).is_err(), "its money is not there yet");
        take(&mut got, &lot, &g.puts[0], SHORT);
        assert!(real(&got).is_err(), "nor accepted");
        take(&mut got, &lot, &g.puts[0], ALL);
        let (p, s) = real(&got).unwrap();
        assert_eq!((p.by, s.amount, s.lines.len()), (BY, 700, 0));
        assert!(done(&|x| given(&ctx, x, &CODE, &id, &[1; 32], &m.put.params), &got).unwrap().is_err(), "another's share: no contribution of ours");

        // SPLIT: through day 30, at most 630 of it.
        let (ann, bob) = ([71; 32], [72; 32]);
        let split = |day, totals: &[([u8; 32], u128)], now, got: &HashMap<_, _>| done(&|x| super::split(x, &CODE, &m.put.params, day, totals, &[33; 32], now), got);
        assert!(split(1, &[(ann, 22)], TOP, &got).is_err(), "over the first day's 21");
        assert!(split(30, &[(BY, 1)], TOP, &got).is_err(), "nothing back to who gives it");
        let put = split(30, &[(bob, 200), (ann, 400)], TOP, &got).unwrap().unwrap();
        got.insert(m.id, put.state);
        assert_eq!(split(30, &[(ann, 400), (bob, 200)], TOP, &got), Ok(None), "as it stands");
        assert_eq!(split(29, &[(ann, 1)], TOP, &got), Ok(None), "never back a day");
        assert_eq!(split(30, &[(ann, 1)], CLOSE, &got), Ok(None), "closed");

        // SETTLED: nothing before it closes; then the release; then, that accepted, each one's payout and match.
        let settle = |now, got: &HashMap<_, _>| done(&|x| super::settle(&ctx, x, &CODE, &m.put.params, &[ann, bob, HOUSE, ann], Some(&craft), now), got).unwrap();
        assert_eq!(settle(FROM - 1, &got).puts, vec![]);
        let r = settle(FROM, &got);
        assert_eq!(r.puts.len(), 1);
        take(&mut got, &lot, &r.puts[0], SHORT);
        assert_eq!((settle(FROM + 9, &got).puts.len(), settle(FROM + 9, &got).left.len()), (0, 1), "its release waits for its witnesses");
        take(&mut got, &lot, &r.puts[0], ALL);
        let r = settle(FROM + 40, &got);
        assert_eq!(r.puts.len(), 6);
        for p in &r.puts {
            take(&mut got, &lot, p, ALL);
        }
        assert_eq!(settle(FROM + 80, &got), Settled::default(), "settled");
        let holds = |tok: &[u8; 32], o: &[u8; 32]| done(&|x| super::held(&ctx, x, tok, o), &got).unwrap().0;
        for (o, n) in [(ann, 400), (bob, 200), (HOUSE, 100)] {
            assert_eq!(holds(&id, &o).state.balance(), n);
            let c = holds(&craft, &o);
            let w = t::walk(&c.params, &c.definition, &c.state, &|_, _| None, &|_| None, None, 0, usize::MAX, &t::Extra::NONE).unwrap();
            assert_eq!((w.staked, c.state.balance()), (n, 0), "as much $CRAFT, locked");
        }
    }
}
