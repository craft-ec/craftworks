//! THE NODE's ENTRY POINTS, host-generic: what the delegate does on each message freenet sends it — a wake-up, a GET's
//! answer, a PUT's or an UPDATE's, a subscribed contract's change — through the one door (`door::pump`). `lib.rs`'s
//! entry turns freenet's messages into these calls and their asks back into freenet's; the COST GATE
//! (`cost_gate_tests.rs`) drives exactly these on a host holding many accounts, so what it counts is what runs.

use crate::upkeep::{Io, Reply};
use craftworks_identity::{self as identity, Host};

/// Upkeep's clock, in ms.
pub fn clock_now<H: Host>(h: &H) -> u64 {
    identity::upkeep_now(h).unwrap_or(0).saturating_mul(1000)
}

/// THE ACCOUNT's INBOX READ (`state`: as got, or the door's copy at a wake-up): its length kept; each NEW item opened
/// once — a HISTORY ASK in it kept pending, its space's keys round begun only where what the node keeps cannot answer
/// it (FOUNDATION "Members and keys" (f), `history_round`; R7, an idle account costs nothing).
fn inbox_read<H: Host>(c: &mut H, id: [u8; 32], state: Option<&[u8]>) {
    let len = state.map(|s| s.len() as u64).unwrap_or(0);
    if c.get_secret(identity::UPKEEP_INBOX_LEN) != Some(len.to_le_bytes().to_vec()) {
        identity::upkeep_read(c, len);
    }
    let asked = match (crate::rekey_round::Held::of(c), state) {
        (Some(held), Some(st)) => crate::history_round::inbox(c, &held.bag, &id, st),
        (held, st) => {
            identity::upkeep_trace(c, &[format!("inbox not opened: {}", if held.is_none() { "no contract codes held here" } else if st.is_none() { "not there" } else { "?" })]);
            Vec::new()
        }
    };
    // (A new history ask the node cannot answer from what it keeps: ITS space's round next pass — it reads the list the
    // answer is judged against — never the node's every space, R7.)
    crate::upkeep::mark(c, asked);
}

/// A GET's ANSWER to every round (each takes only its own — R2), from the network or from the door's copy.
pub fn answered<H: Host>(c: &mut H, id: [u8; 32], state: Option<Vec<u8>>) -> Vec<Io> {
    // (A VERSIONED COPY this node asked for — `versioned::answered`: its X updated, X's rounds begun.)
    if let Some(io) = crate::versioned::answered(c, &id, state.as_deref()) {
        return io;
    }
    if identity::upkeep_inbox(c) == Some(id) {
        inbox_read(c, id, state.as_deref());
    }
    let now = clock_now(c);
    let reply = Reply::Got { id, state };
    let mut io = Vec::new();
    io.extend(crate::witness_round::replied(c, &reply));
    io.extend(crate::keeper_round::replied(c, &reply));
    io.extend(crate::account_round::replied(c, &reply));
    io.extend(crate::upkeep::replied(c, reply, now));
    io.extend(crate::rekey_round::run_now(c));
    io
}

/// THROUGH THE DOOR (`door::pump`, FOUNDATION §3 R7): what the rounds ask goes out within the budget; what the door
/// holds is answered here and the rounds driven on — nothing a round asks dropped (past the cap: sent, or carried).
/// What goes out to the network.
pub fn pump<H: Host>(c: &mut H, io: Vec<Io>) -> Vec<Io> {
    crate::door::pump(c, io, &mut |c, id, state| answered(c, id, state))
}

/// A WAKE-UP: counted; the account's inbox read (and watched, so the node keeps it current); every round's wake-up
/// step. `(what the rounds asked, what goes out)`.
pub fn wakeup<H: Host>(c: &mut H) -> (Vec<Io>, Vec<Io>) {
    crate::duty::set_free(false);
    // (What every kind of run spent since the last wake-up: the duty budget's account, `spend`.)
    #[cfg(feature = "spend")]
    crate::spend::report(c);
    #[cfg(feature = "spend")]
    crate::door::census_report(c);
    // (The inbox through the door: got and followed ONCE — its changes come as notifications (`notified`, its copy kept
    // there), never asked of the network again every wake-up: R7, the cost gate.)
    let inbox = identity::upkeep_woke(c);
    // (…and asked again while NOT FOLLOWED — a copy the page's word left unsubscribed is stale the moment an ask lands in
    // it: live k68-erase in the b429206 chain, 12-21, fx — `door::inbox_slot`.)
    let mut all: Vec<Io> = inbox.filter(|id| crate::door::held(c, id).is_none() || !crate::door::followed(c, id)).map(|id| Io::Get { id, subscribe: true }).into_iter().collect();
    // (The answers kept since the last taking — an ask still out never holds them past a wake-up.)
    for r in crate::door::take_answered(c) {
        if let Reply::Got { id, state } = r {
            all.extend(answered(c, id, state));
        }
    }
    // THE INBOX READ ONCE A WAKE-UP, from the door's copy (its changes came as notifications, each only kept there —
    // `notified`): whatever arrived in the minute opened together, each new item once (11-25, fx k68-erase: 9 asks
    // arriving one by one, each notification opened and kept the inbox again — ~6 charged writes each, and every item
    // opened again each time).
    if let Some(id) = inbox {
        if let Some(st) = crate::door::held(c, &id) {
            inbox_read(c, id, Some(&st));
        }
    }
    // (The door's new budget: what waited for it asked; a block not there whose backoff is due — the rounds that
    // wanted it begin again, R7.)
    let door = crate::door::woke(c);
    all.extend(door.io);
    for id in &door.due {
        all.extend(crate::account_round::notified(c, id));
    }
    // (…and a block of a space's tail not there, due: the spaces whose rounds read it, which ask it again.)
    for id in &door.due {
        all.extend(crate::upkeep::notified_by(c, id));
    }
    // (…and a VERSIONED COPY whose let-go ran out: the rounds that read its contract judge again — the evidence that
    // named it, if it stands, asks it again, `versioned::woke`.)
    for id in crate::versioned::woke(c) {
        all.extend(crate::account_round::notified(c, &id));
        all.extend(crate::upkeep::notified_by(c, &id));
    }
    let now = clock_now(c);
    #[cfg(feature = "spend")]
    let mut steps: Vec<String> = vec![format!("taken+door {}", all.len())];
    #[cfg(feature = "spend")]
    let mut n0 = all.len();
    #[allow(unused_macros)]
    macro_rules! step {
        ($name:expr) => {
            #[cfg(feature = "spend")]
            {
                steps.push(format!("{} {}", $name, all.len() - n0));
                n0 = all.len();
            }
        };
    }
    all.extend(crate::upkeep::woke(c, now));
    step!("follow");
    // FREE WORK WHEN A PAGE IS OPEN (FOUNDATION §3 R7): the re-key and the history step are a page's request's to carry
    // (`carry`, free — freenet charges no page's request nor any leg of it); a wake-up does them only with no page open.
    if !crate::door::page_open(c) || !carries() {
        // RE-KEYS (a space's files after a removal), side by side with admissions.
        all.extend(crate::rekey_round::woke(c));
        step!("rekey");
        // HISTORY ASKS answered — their own step, whatever the keys round does (FOUNDATION (f)).
        all.extend(crate::history_round::woke(c, now));
        step!("history");
    }
    // WITNESSING (TOKEN §7a), by the member's mandate, with no page open.
    all.extend(crate::witness_round::woke(c));
    step!("witness");
    // KEEPING (TOKEN §7a): the beacon's challenges answered, by the member's mandate, with no page open.
    all.extend(crate::keeper_round::woke(c));
    step!("keeper");
    // THE ACCOUNT's TREE (K8.5): a device added or taken out, with no page of the account open.
    all.extend(crate::account_round::woke(c));
    step!("account");
    #[cfg(feature = "spend")]
    identity::upkeep_trace(c, &[format!("wake-up steps (requests each): {}", steps.join(", "))]);
    let out = pump(c, all.clone());
    (all, unprompted(c, "wake", out))
}

/// AN UNPROMPTED RUN's OUTPUT (a wake-up, a notification, an answer to what one sent — freenet 0.2.146 charges each its
/// wall time, `duty`): its background PACED (`door::paced`), the run's limit (`door::metered`), and
/// the run CHARGED to the ledger as freenet charges it (`duty::ran`). A page's run is never charged: its output only
/// metered.
fn unprompted<H: Host>(c: &mut H, kind: &str, out: Vec<Io>) -> Vec<Io> {
    // (A LEG OF A PAGE's REQUEST — an answer to what a free run sent, `duty::answer_for`: free too — its background sent
    // as its chain takes it (`door::paced`), what it sends kept as the chain's, nothing charged.)
    if crate::duty::free() {
        let out = crate::door::paced(c, out);
        let out = crate::door::metered(c, out);
        crate::duty::sent(c, &out);
        return out;
    }
    let out = crate::door::paced(c, out);
    let out = crate::door::metered(c, out);
    crate::duty::ran(c, kind, out)
}

/// A GET's ANSWER from the network: `(answers taken together — none when it was not the door's, or another of its asks
/// is still out and nothing was driven yet; what the rounds asked; what goes out — the operations the run's limit queued
/// among them, `door::metered`)`.
pub fn got<H: Host>(c: &mut H, id: [u8; 32], state: Option<Vec<u8>>) -> Option<(usize, Vec<Io>, Vec<Io>)> {
    crate::duty::answer_for(c, &id);
    got_in(c, id, state, true)
}
/// `got`, in an unprompted run (`charged`: freenet charges it — its output paced and accounted, `unprompted`) or in a
/// page's (`page_said`: its output is the page's request's).
fn got_in<H: Host>(c: &mut H, id: [u8; 32], state: Option<Vec<u8>>, charged: bool) -> Option<(usize, Vec<Io>, Vec<Io>)> {
    let end = |c: &mut H, out: Vec<Io>| if charged { unprompted(c, "got", out) } else { crate::door::metered(c, out) };
    // THE DOOR's ASK ANSWERED: kept (its copy, its entry — FOUNDATION §3 R7: an answer's run writes only itself); the
    // rounds driven once no ask is out — every answer taken together, from the door's copies.
    if crate::door::got(c, &id, state.as_deref()) {
        // (…but A DECISION's ANSWER — a read the follower's round waits on, an asker's listing — continues its round in
        // the run it arrives, within the duty budget, whatever else is still out: live k68 r1 on f43dc69, 12-19, fx —
        // the read the space's round waited on came between w51 and w52 and was driven only by w52's wake-up, another
        // ask being out; C's reads then went one a wake-up.)
        if crate::door::outstanding(c) && !drives_now(c, &id) {
            // (Nothing driven yet — but the operations the run's limit queued take this run's: `door::metered`.)
            return Some((0, Vec::new(), end(c, Vec::new())));
        }
        crate::door::loud(true);
        let mut taken = crate::door::take_answered(c);
        // (Its NOT THERE answers FIRST: a listed contract not there is DECIDED ABSENT by the round that asked before any
        // other round of the batch steps on — one that reaches the same listing next asks nothing. Before, a space's read
        // answered a member's card in the same batch asked their marked devices contract again, the door's entry gone
        // with the first answer: two 60 s not-founds for one decision, 11-06.)
        taken.sort_by_key(|r| matches!(r, Reply::Got { state: Some(_), .. }));
        let n = taken.len();
        let mut io = Vec::new();
        let mut later = Vec::new();
        for r in taken {
            // (A RUN's WORK BOUNDED BY ITS WRITES, `door::RUN_WRITES`: past it, an answer HELD is carried — the next call
            // answers it from the door's copy.)
            if matches!(r, Reply::Got { state: Some(_), .. }) && crate::door::over(c) {
                later.push(r);
                continue;
            }
            if let Reply::Got { id, state } = r {
                io.extend(answered(c, id, state));
            }
        }
        if !later.is_empty() {
            let k = crate::door::carry(c, &[], &later);
            identity::upkeep_trace(c, &[format!("door: this run wrote {} keys (bound {}) — {} taken answer(s) carried to the next call ({k} carried)", c.run_writes(), crate::door::RUN_WRITES, later.len())]);
        }
        let out = pump(c, io.clone());
        return Some((n, io, end(c, out)));
    }
    let io = answered(c, id, state);
    let out = pump(c, io.clone());
    Some((0, io, end(c, out)))
}

/// Whether an answer to `id`, other asks still out, drives the rounds now (`got_in`): a DECISION's — the follower's round
/// waits on it (`upkeep::waits_on`), or it is an asker's listing (`versioned::decides`) — while the duty budget keeps
/// its floor (a page's chain is free).
fn drives_now<H: Host>(c: &H, id: &[u8; 32]) -> bool {
    #[cfg(test)]
    if NO_DRIVE_NOW.with(|f| f.get()) {
        return false;
    }
    (crate::upkeep::waits_on(c, id) || crate::versioned::decides(c, id)) && (crate::duty::free() || crate::duty::balance(c) >= crate::duty::FLOOR_KEEP_US)
}

/// THE PAGE SAID what it read for the door (`Request::FirstReads`, `door::page_open`): each answered through the
/// rounds' own answer path (`got`) as the network's answer would be — its STATE held by the door, or NOT THERE
/// (decided absent by the round that asked, as a network "none" would be). Nothing is read from the network for it.
/// What goes out.
pub fn page_said<H: Host>(c: &mut H) -> Vec<Io> {
    let said = identity::upkeep_take_page_said(c);
    if said.is_empty() {
        return Vec::new();
    }
    // (A copy held from its word SAID AGAIN — the page's follow of it pushed a change (`door::page_changed`): the
    // rounds that read it begun again, as a notification would.)
    let mut io = Vec::new();
    for id in crate::door::page_changed(c, &said) {
        io.extend(crate::upkeep::notified_by(c, &id));
        io.extend(crate::account_round::notified(c, &id));
    }
    let mut out = pump(c, io);
    for (id, state) in crate::door::page_said(c, said) {
        if let Some((_, _, o)) = got_in(c, id, state, false) {
            out.extend(o);
        }
    }
    crate::door::run_out(c, out)
}

/// A PAGE's REQUEST ANSWERED (`lib.rs`, after every `ApplicationMessage` of a web app of this node the identity answered —
/// never a tool's on the node's own socket, which has no app origin): the page marked open (`door::page_here`); what the page said
/// for the door taken (`page_said`), then the follower's round NOW when a page asked for it (`Request::FollowNow`) —
/// both through the one door, a page open: nothing read from the network. What goes out.
pub fn page_asked<H: Host>(c: &mut H) -> Vec<Io> {
    page_asked_deciding(c).0
}
/// `page_asked`, and the `Decide` it ran (`(member, scope)`) — the entry answers that request AFTER its round
/// (`decided_answer`, G2c 3b).
pub fn page_asked_deciding<H: Host>(c: &mut H) -> (Vec<Io>, Option<([u8; 32], Option<[u8; 32]>)>) {
    // (A PAGE's REQUEST IS FREE — freenet charges neither it nor any leg of it, `contract.rs:5357`: its chain begins.)
    crate::duty::set_free(true);
    crate::duty::chain_begin(c);
    // (A page asked: it is open — `door::page_open` judges by its requests, never by its mandate alone.)
    crate::door::page_here(c);
    // (WHAT THE PAGE DID that changes the door's copies from its word — G2c 3b: a step this identity signed for it, its
    // tree holding a generation this node did not — those copies let go, read from the page again.)
    // AS A NOTIFICATION WOULD (`notified`): the rounds that read them begun again — a contract this identity signed a
    // step of CHANGED, whatever the door held of it (sim own-long-run seed 885 at 1000 seeds: the page's last key change
    // cleared the mark — its generation deeper — and with the page closed nothing began the account's round again, the
    // copy unsubscribed: no mark at rest).
    let mut changed: Vec<[u8; 32]> = Vec::new();
    let signed = identity::upkeep_take_page_signed(c);
    if !signed.is_empty() {
        if let Some(held) = crate::rekey_round::Held::of(c) {
            let code = contract_keys::code_hash(held.codes().tail);
            let ids: Vec<[u8; 32]> = signed.iter().map(|p| contract_keys::instance(&code, p)).collect();
            crate::door::page_signed(c, &ids);
            if crate::door::page_rules() {
                changed.extend(ids);
            }
        }
    }
    if identity::upkeep_take_page_ahead(c) {
        changed.extend(crate::door::page_ahead(c));
    }
    let mut io = Vec::new();
    for id in changed {
        io.extend(crate::upkeep::notified_by(c, &id));
        io.extend(crate::account_round::notified(c, &id));
    }
    let mut out = pump(c, io);
    out.extend(page_said(c));
    // (WHAT THE PAGE CARRIED for the node — `Request::Carried`, interim: what waited on it let out, `door::page_carried`.)
    let released = crate::door::page_carried(c);
    if !released.is_empty() {
        out.extend(pump(c, released));
    }
    // THE PAGE ASKED THE NODE TO DECIDE (`Request::Decide`, G2c): that space's round — or the account's — run NOW, in
    // this request, through the one door (a page open: what it reads is the page's to answer, `wanted`).
    let mut decided = None;
    if let Some((member, space, why)) = identity::upkeep_take_decide(c) {
        let now = clock_now(c);
        let mut io = crate::upkeep::decide_now(c, member, space, why, now);
        // (A key a read of this page found missing — its history — asked in the same request, not a wake-up later: the
        // page's history-gap listener did it at once, G2c 3c.)
        io.extend(crate::history_round::gaps(c, now));
        out.extend(pump(c, io));
        decided = Some((member, space));
    }
    if let Some(member) = identity::upkeep_take_now(c) {
        let now = clock_now(c);
        let io = crate::upkeep::now(c, member, now);
        out.extend(pump(c, io));
    }
    // FREE WORK WHEN A PAGE IS OPEN (FOUNDATION §3 R7): the background a wake-up would do — the files re-key (its held
    // reads let out, a pass begun when due), the history step — CARRIED by the page's request, once a wake-up (its count
    // moved since the last carry): free, as every leg of its chain. A wake-up with a page open leaves them to it.
    let carried = carry(c);
    if !carried.is_empty() {
        out.extend(pump(c, carried));
    }
    // (…and the background a run before held for the budget, as this chain takes it: `door::paced`, free.)
    let out = if crate::duty::free() { crate::door::paced(c, out) } else { out };
    // (One run's output, several pumps: still one UPDATE of a contract — `door::run_out`.)
    let out = crate::door::run_out(c, out);
    let out = crate::door::metered(c, out);
    crate::duty::sent(c, &out);
    (out, decided)
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (f43dc69's rule): an answer is driven only once no ask is out — a round's read waits behind
    /// any other.
    pub(crate) static NO_DRIVE_NOW: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// What a page's request CARRIES of a wake-up's background (`page_asked_deciding`): a re-key's held reads, let out as
/// the chain takes them, every request; the re-key's and the history's wake-up steps once a wake-up. What the rounds ask.
const CARRIED: &[u8] = b"identity_upkeep/carried";
#[cfg(test)]
thread_local! {
    /// (Tests: a page's request carries nothing — the negative controls of rules a carry would also settle.)
    pub(crate) static NO_CARRY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
pub fn carry<H: Host>(c: &mut H) -> Vec<Io> {
    #[cfg(test)]
    if NO_CARRY.with(|f| f.get()) {
        return Vec::new();
    }
    let w = identity::upkeep_wakeups(c).to_le_bytes();
    if c.get_secret(CARRIED).as_deref() == Some(&w[..]) {
        return crate::rekey_round::let_held_now(c);
    }
    c.set_secret(CARRIED, &w);
    let now = clock_now(c);
    let mut io = crate::rekey_round::woke(c);
    io.extend(crate::history_round::woke(c, now));
    io
}

/// WHAT A `Decide` IS ANSWERED, AFTER THE ROUND IT RAN (`identity::decided_for` — G2c 3b; the entry, `lib.rs`, answers
/// a page's `Decide` with it): what this request decided, and the reads its door waits on the page for now. Before, the
/// identity's answer was the round BEFORE's (live k95-long-tree on 16c3391: "short" while this request's round was
/// already reading its stale copy again, naming no read for the page).
pub fn decided_answer<H: Host>(c: &H, member: &[u8; 32], space: Option<[u8; 32]>) -> identity::Answer {
    identity::decided_for(c, member, space)
}

/// A WRITE's answer to a write the picture held OUT (`picture::written`): the rounds that read that tail run again —
/// the space's and the account's, as a change of it would (R7).
fn written_out<H: Host>(c: &mut H, id: &[u8; 32], ok: bool) -> Vec<Io> {
    if !crate::picture::written(c, id, ok) {
        return Vec::new();
    }
    let mut io = crate::upkeep::notified_by(c, id);
    io.extend(crate::account_round::notified(c, id));
    io
}

/// A PUT's answer. `(what the rounds asked, what goes out)`.
pub fn put<H: Host>(c: &mut H, id: [u8; 32], ok: bool) -> (Vec<Io>, Vec<Io>) {
    crate::duty::answer_for(c, &id);
    let now = clock_now(c);
    crate::versioned::answered_write(c, &id, ok);
    crate::door::written(c, &id);
    crate::account_round::block_put(c, &id, ok);
    crate::account_round::move_put(c, &id, ok);
    let mut io = crate::upkeep::replied(c, Reply::Put { id, ok }, now);
    io.extend(written_out(c, &id, ok));
    io.extend(crate::rekey_round::run_now(c));
    let out = pump(c, io.clone());
    (io, unprompted(c, "put", out))
}

/// An UPDATE's answer. `(what the rounds asked, what goes out)`.
pub fn updated<H: Host>(c: &mut H, id: [u8; 32], ok: bool) -> (Vec<Io>, Vec<Io>) {
    crate::duty::answer_for(c, &id);
    let now = clock_now(c);
    crate::versioned::answered_write(c, &id, ok);
    let mut io = crate::upkeep::replied(c, Reply::Updated { id, ok }, now);
    io.extend(written_out(c, &id, ok));
    io.extend(crate::rekey_round::run_now(c));
    let out = pump(c, io.clone());
    (io, unprompted(c, "updated", out))
}

/// A SUBSCRIBED contract's CHANGE: the door's copy replaced; the spaces whose rounds read it marked, the follower's and
/// the files round's, and the account rounds that read it (R7). `(what the rounds asked, what goes out)`.
pub fn notified<H: Host>(c: &mut H, id: [u8; 32], state: &[u8]) -> (Vec<Io>, Vec<Io>) {
    crate::duty::set_free(false);
    crate::door::notified(c, &id, state);
    // (THE INBOX changed: only its copy kept — read at the next wake-up, everything that came in the minute together; a
    // burst of asks costs one write each here, never a read, an opening and a round each. Nothing else reads it.)
    if identity::upkeep_inbox(c) == Some(id) {
        return (Vec::new(), unprompted(c, "notified", Vec::new()));
    }
    crate::rekey_round::notified_by(c, &id);
    let mut io = crate::upkeep::notified_by(c, &id);
    io.extend(crate::account_round::notified(c, &id));
    // (…and the account's own round, where the change is its circles' input — `rekey_round::notified_by` brought it
    // forward: run in the run the change arrives, never on the next wake-up.)
    io.extend(crate::rekey_round::run_now(c));
    let out = pump(c, io.clone());
    (io, unprompted(c, "notified", out))
}

/// A SUBSCRIPTION's answer (`door::subscribed`): and the operations the run's limit queued (`door::metered`) take this
/// run's. What goes out.
pub fn subscribed<H: Host>(c: &mut H, id: [u8; 32], ok: bool) -> Vec<Io> {
    crate::duty::answer_for(c, &id);
    crate::door::subscribed(c, &id, ok);
    unprompted(c, "subscribed", Vec::new())
}

/// Whether a page's request carries the wake-up's background (always, but in the tests' negative controls).
fn carries() -> bool {
    #[cfg(test)]
    if NO_CARRY.with(|f| f.get()) {
        return false;
    }
    true
}
