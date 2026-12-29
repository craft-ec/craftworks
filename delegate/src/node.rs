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
    // (A READ OF A TAIL this node's UPDATE was answered for: did its step land — `picture::landing_read`.)
    sec!("landing_read", crate::picture::landing_read(c, &id, state.as_deref()));
    // (A VERSIONED COPY this node asked for — `versioned::answered`: its X updated, X's rounds begun.)
    if let Some(io) = sec!("versioned::answered", crate::versioned::answered(c, &id, state.as_deref())) {
        if crate::work::is_list(c, &id) {
            identity::upkeep_trace(c, &[format!("work list copy {}: answered as a versioned read — its items not taken in this run", identity::hex(&id[..4]))]);
        }
        return io;
    }
    if identity::upkeep_inbox(c) == Some(id) {
        let st = crate::versioned::read(c, &id, state.clone());
        inbox_read(c, id, st.as_deref());
    }
    let now = clock_now(c);
    // (A WORK LIST read: its items taken in this run, `work::taken`.)
    let mut io = sec!("work", if state.is_some() && crate::work::is_list(c, &id) { crate::work::arrived(c, &id, state.as_deref()) } else { Vec::new() });
    let reply = Reply::Got { id, state };
    io.extend(sec!("account::replied", crate::account_round::replied(c, &reply)));
    io.extend(sec!("upkeep::replied", crate::upkeep::replied(c, reply, now)));
    io.extend(sec!("rekey::run_now", crate::rekey_round::run_now(c)));
    io
}

/// THE ROUNDS HELD while a run steps them, each written once at its end (`live`).
fn held<H: Host, R>(c: &mut H, f: impl FnOnce(&mut H) -> R) -> R {
    let (space, files) = (crate::upkeep::live_begin(), crate::rekey_round::live_begin());
    let r = f(c);
    if space {
        crate::upkeep::live_end(c);
    }
    if files {
        crate::rekey_round::live_end(c);
    }
    r
}

/// THROUGH THE DOOR (`door::pump`, FOUNDATION §3 R7): what the rounds ask goes out within the budget; what the door
/// holds is answered here and the rounds driven on — nothing a round asks dropped (past the cap: sent, or carried).
/// What goes out to the network.
pub fn pump<H: Host>(c: &mut H, io: Vec<Io>) -> Vec<Io> {
    held(c, |c| sec!("pump", crate::door::pump(c, io, &mut |c, id, state| answered(c, id, state))))
}

/// THE SPACES AN ARRIVAL MARKED, run in its run (`upkeep::pass_now`): never a wake-up later — owner 12-22, "GET/PUT
/// take seconds; the minutes are ours". Only what the arrival marked runs; a pass it sets aside is carried whole.
fn arrived<H: Host>(c: &mut H) -> Vec<Io> {
    #[cfg(test)]
    if NO_ARRIVAL.with(|f| f.get()) {
        return Vec::new();
    }
    sec!("pass_now", crate::upkeep::pass_now(c))
}

/// A WAKE-UP: counted; the account's inbox read (and watched, so the node keeps it current); every round's wake-up
/// step. `(what the rounds asked, what goes out)`.
pub fn wakeup<H: Host>(c: &mut H) -> (Vec<Io>, Vec<Io>) {
    crate::duty::set_free(false);
    held(c, |c| wakeup_held(c))
}
/// …RUN BY A PAGE's REQUEST, OR A NOTIFICATION, WHERE FREENET RUNS NONE (12-28, full 1.0.0 nodes: a newcomer's node, its pages open, had no
/// wake-up for minutes — freenet skips them while a delegate owes background time, and notifications keep it owing — and
/// every wait here is counted in wake-ups: the door's backoff, what it holds wanted, a copy's let-go. Two newcomers were
/// without the space's key after ten minutes). None by the clock for `OVERDUE_MS`: this request, which costs none of that
/// time, does the whole step, its own work done (`page_asked_deciding`: the chain it began goes on).
/// And NO PAGE OPEN (the same nodes, their members' pages closed: 25 minutes of skipped wake-ups, a newcomer not let in): a
/// notification, which freenet charges and never refuses, does the step too — its own operations are counted by the clock
/// (`duty`), but a read not there or held wanted waits for a wake-up all the same. Once in `OVERDUE_MS` at most, less
/// often than wake-ups come. `by`: whose run this is, said in the trace.
///
/// NEVER ON TOP OF A HEAVY RUN (`ran_ms`: what this one took so far): freenet kills a run at 5 s of computing and loses
/// all it did — the next light one does it. And NEVER AGAIN AT ONCE AFTER A KILLED TRY: the try is noted first, by
/// `keep_now` — a write past the run's journal, there whatever becomes of the run.
pub fn overdue_wakeup<H: Host>(c: &mut H, by: &str, ran_ms: u64, keep_now: impl FnOnce(&mut H, &[u8], &[u8])) -> Option<(Vec<Io>, Vec<Io>)> {
    let now = crate::door::now_ms();
    if now == 0 || ran_ms > HEAVY_MS {
        return None;
    }
    // (None kept yet, or a clock gone back: counted from here.)
    let Some(at) = c.get_secret(WOKEN).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes).filter(|at| *at <= now) else {
        c.set_secret(WOKEN, &now.to_le_bytes());
        return None;
    };
    let tried = c.get_secret(TRIED).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes).filter(|t| *t <= now).unwrap_or(0);
    if now - at.max(tried) < OVERDUE_MS {
        return None;
    }
    keep_now(c, TRIED, &now.to_le_bytes());
    identity::upkeep_trace(c, &[format!("no wake-up for {} s: {by} does its work", (now - at) / 1000)]);
    Some(held(c, |c| wakeup_held(c)))
}
/// When the last wake-up's step ran, ms.
const WOKEN: &[u8] = b"node/woken";
/// When a run began the step in its place, ms: kept before it, never through the journal.
const TRIED: &[u8] = b"node/woken-tried";
/// A run that took this long leaves the step to a later one.
pub const HEAVY_MS: u64 = 500;
/// (A wake-up comes a minute after the last: one late by half of one is a skipped one.)
pub const OVERDUE_MS: u64 = 90_000;
fn wakeup_held<H: Host>(c: &mut H) -> (Vec<Io>, Vec<Io>) {
    let at = crate::door::now_ms();
    if at > 0 {
        c.set_secret(WOKEN, &at.to_le_bytes());
    }
    // (What every kind of run spent since the last wake-up, as freenet charges it: `spend`, a build for measuring.)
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
            let done = crate::door::piece(state.as_deref());
            all.extend(answered(c, id, state));
            if done {
                crate::door::used(c, &id);
            }
        }
    }
    // THE INBOX READ ONCE A WAKE-UP, from the door's copy (its changes came as notifications, each only kept there —
    // `notified`): whatever arrived in the minute opened together, each new item once (11-25, fx k68-erase: 9 asks
    // arriving one by one, each notification opened and kept the inbox again — ~6 charged writes each, and every item
    // opened again each time).
    if let Some(id) = inbox {
        if let Some(st) = crate::versioned::read(c, &id, crate::door::held(c, &id)) {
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
    // (…and a step signed here that no read has shown yet, waited for: its tail read once more, `write::woke`.)
    crate::write::woke(c);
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
    // (THE WORK LISTS of this node's spaces and account, followed — one contract each, `work::follow` — and their copies'
    // items taken: what a lost push left, `work::woke`.)
    all.extend(crate::work::follow(c));
    all.extend(crate::work::woke(c));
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
    // THE ACCOUNT's TREE (K8.5): a device added or taken out, with no page of the account open.
    all.extend(crate::account_round::woke(c));
    step!("account");
    #[cfg(feature = "spend")]
    identity::upkeep_trace(c, &[format!("wake-up steps (requests each): {}", steps.join(", "))]);
    let out = pump(c, all.clone());
    (all, unprompted(c, out))
}

/// AN UNPROMPTED RUN's OUTPUT (a wake-up, a notification, an answer to what one sent — freenet 0.2.146 charges each its
/// wall time): under the run's limit and the wake-up's cap (`door::metered`, `duty::CAP`). A LEG OF A PAGE's REQUEST — an
/// answer to what a free run sent, `duty::answer_for` — is free: under the run's limit only, what it sends kept as the
/// chain's.
fn unprompted<H: Host>(c: &mut H, out: Vec<Io>) -> Vec<Io> {
    let mut out = sec!("metered", crate::door::metered(c, out));
    // (Work carried and nothing out: no answer would come back for it — `door::again`.)
    if out.is_empty() && !crate::duty::free() {
        out.extend(crate::door::again(c));
    }
    crate::duty::sent(c, &out);
    out
}

/// A GET's ANSWER from the network: `(answers taken together — none when it was not the door's, or another of its asks
/// is still out and nothing was driven yet; what the rounds asked; what goes out — the operations the run's limit queued
/// among them, `door::metered`)`.
pub fn got<H: Host>(c: &mut H, id: [u8; 32], state: Option<Vec<u8>>) -> Option<(usize, Vec<Io>, Vec<Io>)> {
    held(c, |c| got_held(c, id, state))
}
fn got_held<H: Host>(c: &mut H, id: [u8; 32], state: Option<Vec<u8>>) -> Option<(usize, Vec<Io>, Vec<Io>)> {
    crate::duty::answer_for(c, &id);
    let end = |c: &mut H, out: Vec<Io>| unprompted(c, out);
    // (THE CALL a run asked for to go on with what it carried, `door::again`: taken up here — its state is no read.)
    if crate::door::came_again(c, &id) {
        let io = arrived(c);
        let out = pump(c, io.clone());
        return Some((0, io, end(c, out)));
    }
    // THE DOOR's ASK ANSWERED: kept (its copy, its entry — FOUNDATION §3 R7: an answer's run writes only itself); the
    // rounds driven once no ask is out — every answer taken together, from the door's copies.
    if sec!("door::got", crate::door::got(c, &id, state.as_deref())) {
        // (A WORK LIST not there: decided absent under what lists it, `work::answered`.)
        crate::work::answered(c, &id, state.is_some());
        // (A space's WRITERS BAG read not there before, there now: its space run and its list followed in this run.)
        let landed = crate::work::bag_answered(c, &id, state.is_some());
        // (…but A DECISION's ANSWER — a read the follower's round waits on, an asker's listing — continues its round in
        // the run it arrives, within the wake-up's cap, whatever else is still out: live k68 r1 on f43dc69, 12-19, fx —
        // the read the space's round waited on came between w51 and w52 and was driven only by w52's wake-up, another
        // ask being out; C's reads then went one a wake-up.)
        // (EVERY ANSWER MOVES ITS ROUND ON IN ITS RUN — 12-22, owner: "GET/PUT take seconds; the minutes are ours". Before,
        // an answer waited while any other ask was out unless it was a decision's (`drives_now`): live k68 and the
        // newcomer gate, the last input's answer came with another round's read out and drove nothing until the next
        // wake-up. Under the wake-up period's cap like every unprompted run's work, `duty::CAP`.)
        #[cfg(test)]
        if crate::door::outstanding(c) && batches(c, &id) {
            return Some((0, Vec::new(), end(c, Vec::new())));
        }
        crate::door::loud(true);
        let mut taken = sec!("take_answered", crate::door::take_answered(c));
        // (Its NOT THERE answers FIRST: a listed contract not there is DECIDED ABSENT by the round that asked before any
        // other round of the batch steps on — one that reaches the same listing next asks nothing. Before, a space's read
        // answered a member's card in the same batch asked their marked devices contract again, the door's entry gone
        // with the first answer: two 60 s not-founds for one decision, 11-06.)
        taken.sort_by_key(|r| matches!(r, Reply::Got { state: Some(_), .. }));
        let n = taken.len();
        let mut io = landed;
        let mut later = Vec::new();
        for r in taken {
            // (A RUN's WORK BOUNDED BY ITS WRITES AND ITS TIME, `door::over`: past it, an answer HELD is carried — the next call
            // answers it from the door's copy.)
            if matches!(r, Reply::Got { state: Some(_), .. }) && crate::door::over(c) {
                later.push(r);
                continue;
            }
            if let Reply::Got { id, state } = r {
                let done = crate::door::piece(state.as_deref());
                io.extend(answered(c, id, state));
                if done {
                    crate::door::used(c, &id);
                }
            }
        }
        // (…and the spaces the answers marked: run now when no round is there, `upkeep::pass_now`.)
        io.extend(arrived(c));
        if !later.is_empty() {
            let k = crate::door::carry(c, &[], &later);
            identity::upkeep_trace(c, &[format!("door: {} — {} taken answer(s) carried to the next call ({k} carried)", crate::door::over_said(c), later.len())]);
        }
        let out = pump(c, io.clone());
        return Some((n, io, end(c, out)));
    }
    let io = answered(c, id, state);
    let out = pump(c, io.clone());
    Some((0, io, end(c, out)))
}

/// THE NEGATIVE CONTROLS' RULES (the node before 12-22): an answer, other asks still out, waits for them —
/// `NO_EVERY_ANSWER`: unless it is a decision's (the follower's round waits on it, `upkeep::waits_on`, or an asker's
/// listing, `versioned::decides`); `NO_DRIVE_NOW`: always.
#[cfg(test)]
fn batches<H: Host>(c: &H, id: &[u8; 32]) -> bool {
    if NO_DRIVE_NOW.with(|f| f.get()) {
        return true;
    }
    NO_EVERY_ANSWER.with(|f| f.get()) && !(crate::upkeep::waits_on(c, id) || crate::versioned::decides(c, id))
}


/// A PAGE's REQUEST ANSWERED (`lib.rs`, after every `ApplicationMessage` of a web app of this node the identity answered —
/// never a tool's on the node's own socket, which has no app origin): the page marked open (`door::page_here`), then the
/// follower's round NOW when a page asked for it (`Request::FollowNow`) —
/// both through the one door, a page open: nothing read from the network. What goes out.
pub fn page_asked<H: Host>(c: &mut H) -> Vec<Io> {
    crate::first::heard(c);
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
    // (WHAT THE PAGE DID — G2c 3b: a step this identity signed for it — AS A NOTIFICATION WOULD (`notified`): the rounds
    // that read those contracts begun again, a SIGNAL only (their reads go through the door: `door::current`) — sim
    // own-long-run seed 885 at 1000 seeds: the page's last key change and nothing began the account's round again.)
    let mut changed: Vec<[u8; 32]> = Vec::new();
    let signed = identity::upkeep_take_page_signed(c);
    if !signed.is_empty() {
        if let Some(held) = crate::rekey_round::Held::of(c) {
            let code = held.tail_hash;
            let ids: Vec<[u8; 32]> = signed.iter().map(|p| contract_keys::instance(&code, p)).collect();
            crate::kept::signed(c, &ids);
            changed.extend(ids);
        }
    }
    // (A space's writers bag read not there as its page was making it: looked for again now, not a wake-up later.)
    let mut io = crate::work::look_again(c, crate::door::now_ms());
    // (WHAT THE CAP LEFT WANTED, taken by this request: free — `door::wanted_now`.)
    io.extend(crate::door::wanted_now(c));
    io.extend(crate::history_round::soon(c));
    for id in changed {
        io.extend(crate::upkeep::notified_by(c, &id));
        io.extend(crate::account_round::notified(c, &id));
    }
    let mut out = pump(c, io);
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
    /// THE NEGATIVE CONTROL (the rule 12-19 to 12-22): an answer waits while another ask is out, unless a decision's.
    pub(crate) static NO_EVERY_ANSWER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (the node before 12-22): an arrival only keeps — the inbox opened, and the spaces it marked
    /// run, at the next wake-up.
    pub(crate) static NO_ARRIVAL: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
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
    held(c, |c| put_held(c, id, ok))
}
/// A PUT freenet stored on this node and would not publish (`door::unpublished`): put again by the door, the rounds not
/// told — or, past its tries, a write refused.
pub fn put_unpublished<H: Host>(c: &mut H, id: [u8; 32]) -> (Vec<Io>, Vec<Io>) {
    if !crate::door::unpublished::refused(c, &id) {
        return put(c, id, false);
    }
    held(c, |c| {
        crate::duty::answer_for(c, &id);
        let out = pump(c, Vec::new());
        (Vec::new(), unprompted(c, out))
    })
}
fn put_held<H: Host>(c: &mut H, id: [u8; 32], ok: bool) -> (Vec<Io>, Vec<Io>) {
    crate::duty::answer_for(c, &id);
    if ok {
        crate::door::unpublished::taken(c, &id);
    }
    let now = clock_now(c);
    crate::door::written(c, &id);
    crate::door::made_put(c, &id, ok);
    crate::account_round::block_put(c, &id, ok);
    crate::account_round::move_put(c, &id, ok);
    // (A history answer refused: its asker answered again at its next re-ask — `history_round::answer_refused`.)
    if !ok {
        if let Some(held) = crate::rekey_round::Held::of(c) {
            crate::history_round::answer_refused(c, &held.bag, &id);
        }
    }
    let mut io = sec!("upkeep::replied", crate::upkeep::replied(c, Reply::Put { id, ok }, now));
    io.extend(written_out(c, &id, ok));
    // (…and the spaces its answer marked — its write's landing among their inputs: run now, `upkeep::pass_now`.)
    io.extend(arrived(c));
    io.extend(crate::rekey_round::run_now(c));
    let out = pump(c, io.clone());
    (io, unprompted(c, out))
}

/// (Tests: a run's last step as the delegate's entry takes it, `lib.rs` `send` — what it follows, each answered in a run
/// of its own.) What goes out.
#[cfg(test)]
pub(crate) fn follow<H: Host>(c: &mut H) -> Vec<Io> {
    let mut out = Vec::new();
    for id in crate::door::to_follow(c) {
        out.extend(subscribed(c, id, true));
    }
    out
}

/// An UPDATE's answer. `(what the rounds asked, what goes out)`.
pub fn updated<H: Host>(c: &mut H, id: [u8; 32], ok: bool) -> (Vec<Io>, Vec<Io>) {
    held(c, |c| updated_held(c, id, ok))
}
fn updated_held<H: Host>(c: &mut H, id: [u8; 32], ok: bool) -> (Vec<Io>, Vec<Io>) {
    crate::duty::answer_for(c, &id);
    let now = clock_now(c);
    crate::picture::update_answered(c, &id);
    let mut io = sec!("upkeep::replied", crate::upkeep::replied(c, Reply::Updated { id, ok }, now));
    io.extend(written_out(c, &id, ok));
    // (…and the spaces its answer marked — its write's landing among their inputs: run now, `upkeep::pass_now`.)
    io.extend(arrived(c));
    io.extend(crate::rekey_round::run_now(c));
    let out = pump(c, io.clone());
    (io, unprompted(c, out))
}

/// WHAT THE CAP LEFT WANTED, taken by a notification's run once the cap has room again (`duty::room`, by the clock): not
/// the next wake-up's alone — freenet skips wake-ups while the delegate is in debt, never notifications (12-23, k68).
fn waiting<H: Host>(c: &mut H) -> Vec<Io> {
    if crate::duty::room(c) < 2 { Vec::new() } else { crate::door::wanted_now(c) }
}

/// A SUBSCRIBED contract's CHANGE: the door's copy replaced; the spaces whose rounds read it marked, the follower's and
/// the files round's, and the account rounds that read it (R7). `(what the rounds asked, what goes out)`.
pub fn notified<H: Host>(c: &mut H, id: [u8; 32], state: &[u8]) -> (Vec<Io>, Vec<Io>) {
    held(c, |c| notified_held(c, id, state))
}
fn notified_held<H: Host>(c: &mut H, id: [u8; 32], state: &[u8]) -> (Vec<Io>, Vec<Io>) {
    crate::duty::set_free(false);
    sec!("door::notified", crate::door::notified(c, &id, state));
    // (THE INBOX changed: OPENED IN THE RUN IT ARRIVES — each new item once (`inbox_read`), a history ask answered now
    // from what the node keeps (`history_round::answer_pending`), the space an ask marked run now (`upkeep::pass_now`).
    // Never the next wake-up's: owner 12-22, live k68 — A opened B's ask at its next tick. Under the wake-up period's
    // cap like every unprompted run's work, `duty::CAP`.)
    #[cfg(test)]
    let arrival = !NO_ARRIVAL.with(|f| f.get());
    #[cfg(not(test))]
    let arrival = true;
    if identity::upkeep_inbox(c) == Some(id) && !arrival {
        return (Vec::new(), unprompted(c, Vec::new()));
    }
    if identity::upkeep_inbox(c) == Some(id) {
        let st = crate::versioned::read(c, &id, crate::door::held(c, &id));
        sec!("inbox_read", inbox_read(c, id, st.as_deref()));
        let now = clock_now(c);
        let mut io = sec!("answer_pending", crate::history_round::answer_pending(c, now));
        io.extend(arrived(c));
        io.extend(waiting(c));
        crate::duty::notified(c, &io);
        let out = pump(c, io.clone());
        return (io, unprompted(c, out));
    }
    // (A WORK LIST's change: its space marked — run below, an arrival — and its items taken, `work::marks`/`taken`; and
    // any list decided absent under a bag that just moved, read now — `work::follow`.)
    let mut io = sec!("work", if crate::work::marks(c, &id) { crate::work::arrived(c, &id, None) } else { Vec::new() });
    io.extend(sec!("work::follow", crate::work::follow(c)));
    sec!("rekey::notified_by", crate::rekey_round::notified_by(c, &id));
    io.extend(sec!("upkeep::notified_by", crate::upkeep::notified_by(c, &id)));
    io.extend(sec!("account::notified", crate::account_round::notified(c, &id)));
    // (THE SPACES A CHANGE MARKED run in this run when no round is there — never the next wake-up's pass.)
    io.extend(arrived(c));
    // (…and the account's own round, where the change is its circles' input — `rekey_round::notified_by` brought it
    // forward: run in the run the change arrives, never on the next wake-up.)
    io.extend(sec!("rekey::run_now", crate::rekey_round::run_now(c)));
    io.extend(waiting(c));
    // (Before what it asks is let out: freenet charges this run too, `duty::notified`.)
    crate::duty::notified(c, &io);
    let out = pump(c, io.clone());
    (io, unprompted(c, out))
}

/// A SUBSCRIPTION's answer (`door::subscribed`): and the operations the run's limit queued (`door::metered`) take this
/// run's. What goes out.
pub fn subscribed<H: Host>(c: &mut H, id: [u8; 32], ok: bool) -> Vec<Io> {
    crate::duty::answer_for(c, &id);
    let released = crate::door::subscribed(c, &id, ok);
    let out = if released.is_empty() { released } else { pump(c, released) };
    unprompted(c, out)
}

/// Whether a page's request carries the wake-up's background (always, but in the tests' negative controls).
fn carries() -> bool {
    #[cfg(test)]
    if NO_CARRY.with(|f| f.get()) {
        return false;
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testhost::Map;

    /// FREENET SKIPS THE WAKE-UPS (a delegate in debt) while a page asks on: a read answered NOT THERE, its backoff
    /// counted in them, comes due all the same — a minute and a half on, once, and never beside a wake-up that ran.
    #[test]
    fn a_page_asking_does_what_a_skipped_wake_up_would() {
        const A: [u8; 32] = [1; 32];
        let t = 1_000_000;
        let mut h = Map::default();
        let ask = |h: &mut Map, ms: u64| {
            crate::door::set_now_ms(ms);
            page_asked(h);
            overdue_wakeup(h, "a page's request", 0, |h, k, v| assert!(h.set_secret(k, v))).is_some()
        };
        assert!(!ask(&mut h, t), "counted from the first");
        crate::door::issue(&mut h, vec![Io::Get { id: A, subscribe: false }]);
        crate::door::got(&mut h, &A, None);
        assert!(crate::door::not_there_yet(&h, &A));
        for s in (10..90).step_by(10) {
            assert!(!ask(&mut h, t + s * 1000), "a wake-up may still come");
        }
        assert!(crate::door::not_there_yet(&h, &A));
        assert!(ask(&mut h, t + OVERDUE_MS), "none came: its step");
        assert!(!crate::door::not_there_yet(&h, &A), "asked again at the next need");
        assert!(!ask(&mut h, t + OVERDUE_MS + 10_000), "once");
        crate::door::set_now_ms(t + OVERDUE_MS + 60_000);
        wakeup(&mut h);
        assert!(!ask(&mut h, t + OVERDUE_MS + 120_000), "freenet runs them again: left to it");
    }

    /// …and NO PAGE OPEN: a node only told of changes (another's, of a contract no round here reads) does it as well.
    #[test]
    fn a_notification_does_what_a_skipped_wake_up_would() {
        const A: [u8; 32] = [1; 32];
        let t = 1_000_000;
        let mut h = Map::default();
        let told = |h: &mut Map, ms: u64, n: u8| {
            crate::door::set_now_ms(ms);
            notified(h, [n; 32], b"changed");
            overdue_wakeup(h, "a notification", 0, |h, k, v| assert!(h.set_secret(k, v))).is_some()
        };
        assert!(!told(&mut h, t, 2), "counted from the first");
        crate::door::issue(&mut h, vec![Io::Get { id: A, subscribe: false }]);
        crate::door::got(&mut h, &A, None);
        assert!(!told(&mut h, t + 60_000, 3));
        assert!(crate::door::not_there_yet(&h, &A), "changes alone never ask it again");
        assert!(told(&mut h, t + OVERDUE_MS, 4), "none came: its step");
        assert!(!crate::door::not_there_yet(&h, &A));
        assert!(!told(&mut h, t + OVERDUE_MS + 10_000, 5), "once");
    }

    /// A HEAVY RUN leaves the step to the next light one; a run KILLED in the step (all it wrote gone but the note kept
    /// past its journal) is not followed by another try before a wake-up's time has passed again.
    #[test]
    fn a_heavy_run_leaves_the_step_and_a_killed_one_is_not_tried_again_at_once() {
        let t = 1_000_000;
        let keep = |h: &mut Map, k: &[u8], v: &[u8]| assert!(h.set_secret(k, v));
        let mut h = Map::default();
        crate::door::set_now_ms(t);
        assert!(overdue_wakeup(&mut h, "a page's request", 0, keep).is_none());
        let late = t + OVERDUE_MS;
        crate::door::set_now_ms(late);
        assert!(overdue_wakeup(&mut h, "a page's request", HEAVY_MS + 1, keep).is_none(), "a heavy one leaves it");
        // (Killed: a run on a copy, only what was kept past its journal left.)
        let mut kept = Vec::new();
        let mut run = h.clone();
        assert!(overdue_wakeup(&mut run, "a page's request", HEAVY_MS, |_, k, v| kept.push((k.to_vec(), v.to_vec()))).is_some(), "the next light one does it");
        for (k, v) in kept {
            h.set_secret(&k, &v);
        }
        crate::door::set_now_ms(late + 1000);
        assert!(overdue_wakeup(&mut h, "a page's request", 0, keep).is_none(), "killed: not at once again");
        crate::door::set_now_ms(late + OVERDUE_MS);
        assert!(overdue_wakeup(&mut h, "a page's request", 0, keep).is_some(), "but again");
    }
}
