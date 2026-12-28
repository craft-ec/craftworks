//! THE NETWORK IS ASKED BY THE PAGE, WHILE ONE IS OPEN (12-25). Freenet runs nothing of a delegate while one of its
//! GETs or SUBSCRIBEs of a contract its node does not hold is on the network: up to 75 s, 8 requests queued, the rest
//! refused (live v472, the owner's first login: 7 minutes; a SUBSCRIBE of a contract nobody has tries ten peers where
//! its GET says "not there" in seconds). A read of what the node HOLDS never leaves it. So, at the one place a run's
//! requests become the node's (`lib.rs` `send`, below the door — a round sees a slower answer, nothing else):
//!
//! - A GET of a contract not on the node, a page reading for this delegate (`here`): NOT SENT,
//!   kept on the list the page is told (`Answer::FirstReads`). The page GETs it (its node holds it then) and says only
//!   THERE or NOT THERE: the bytes are the node's, read here as any other (FOUNDATION §3 R7, ONE READ PATH).
//! - A contract to follow is SUBSCRIBED only while it is held, so it never waits: held already, just before its GET — a
//!   change after the answer is told, none falls between the two; got from the network, once its GET found it, and read
//!   again after the subscription: it may have moved since.
//!
//! No page reading for it (closed, or logged out): the list is let out by the runs that follow, a run's most at a time.
//! What the node keeps (`kept`) alone is never asked of the network here: one let go is left to the next page.

use crate::door::MAX_OPS_PER_RUN;
use crate::upkeep::Io;
use craftworks_identity::{self as identity, Host};

/// Read from the network, to be followed: its GET sent, not answered (`false`); sent again after its SUBSCRIBE (`true`).
const AWAY: &[u8] = b"first/away";
/// A PAGE READS FOR THE DELEGATE UNTIL IT IS ASKED AND DOES NOT ANSWER (12-26). A closed page says nothing, and its silence
/// alone proves nothing: an idle page asks every 10 s, a hidden tab once a minute, and a node busy for 3.6 s delivers
/// nothing meanwhile (the owner's node on v475: a page silent for `QUIET` was taken as gone by the next change, the
/// delegate read the network itself and answered nobody for 64 s, twice). So one told what is wanted, or
/// silent for `HERE` at a wake-up, is ASKED so (`tells`: `Answer::FirstReads`, unasked) and answers at once, hidden or
/// not (`identity.js` `toldFirst`); silent for `ANSWER` after that — its node's own delays well inside — it is gone, and
/// the network is asked until a page speaks again.
/// Its last request's time, ms (kept to `HEARD_EVERY`).
const PAGE: &[u8] = b"first/page";
/// When it was asked, ms; empty: not since its last word.
const ASKED: &[u8] = b"first/asked";
const HERE: u64 = 15_000;
const QUIET: u64 = 1_500;
const ANSWER: u64 = 5_000;
const HEARD_EVERY: u64 = 300;
/// WHILE A READ OF THIS DELEGATE's OWN IS ON THE NETWORK IT HEARS NOBODY: a page's word waits behind it, and behind the
/// next one its answer's run sends (freenet runs a wait's answers before what queued behind it). (12-27, the live v481,
/// Wren's first login by words: the page taken as gone once, then 9 minutes of reads one after the other, four at a
/// time, 60 s each, every request of the open page behind them.) So the silence of a wait of `ANSWER` or more is not the
/// page's: one heard within `LATELY` is asked anew (`got`), what is wanted left to it meanwhile — the run ends, and what
/// it said is heard. Still silent, it is gone as before, and the next run reads on.
const WAITING: &[u8] = b"first/waiting";
const LATELY: u64 = 180_000;
fn since<H: Host>(h: &H, key: &[u8]) -> Option<u64> {
    let at = h.get_secret(key).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes)?;
    Some(crate::door::now_ms().saturating_sub(at))
}
/// A page with this account's session asked something (`lib.rs`).
pub fn heard<H: Host>(h: &mut H) {
    if since(h, PAGE).is_none_or(|ms| ms >= HEARD_EVERY) {
        h.set_secret(PAGE, &crate::door::now_ms().to_le_bytes());
    }
    if since(h, ASKED).is_some() {
        h.set_secret(ASKED, &[]);
    }
}
/// Whether a page spoke within `ms` (this request not counted yet: `heard` comes after).
pub(crate) fn spoke_within<H: Host>(h: &H, ms: u64) -> bool {
    since(h, PAGE).is_some_and(|x| x <= ms)
}
pub(crate) fn here<H: Host>(h: &H) -> bool {
    since(h, PAGE).is_some() && since(h, ASKED).is_none_or(|ms| ms < ANSWER)
}
/// EVERY RUN's LAST STEP: what the page is told unasked — the reads wanted, when there are new ones (`was`: before the
/// run) or it was silent since, or, at a wake-up (`woke`), that it is to say whether it is still there. Told anything
/// past its own request, it answers (it gets the reads, or says it is here): from then its silence counts.
pub fn tells<H: Host>(h: &mut H, was: &[[u8; 32]], woke: bool) -> Option<Vec<[u8; 32]>> {
    let mut wanted = identity::upkeep_first(h);
    if woke {
        let n = wanted.len();
        for id in late(h) {
            if !wanted.contains(&id) {
                wanted.push(id);
            }
        }
        if wanted.len() != n {
            identity::upkeep_set_first(h, &wanted);
        }
    }
    let new = wanted.iter().any(|id| !was.contains(id));
    let silent = since(h, PAGE).filter(|_| since(h, ASKED).is_none());
    let ask = silent.is_some_and(|ms| (new && ms >= HEARD_EVERY) || (ms >= QUIET && !wanted.is_empty()) || (woke && ms >= HERE));
    if ask {
        h.set_secret(ASKED, &crate::door::now_ms().to_le_bytes());
    }
    (ask || new).then_some(wanted)
}

/// Said THERE by the page, and not on this node (its node did not keep it): how often, each.
const LOST: &[u8] = b"first/lost";
const LOST_MOST: u8 = 2;
/// THE PAGE SAYS A CONTRACT IS THERE: read here, if the node holds it (`held`) — a page's word is not the node's copy,
/// and a read of what it lacks waits on the network. Not held: the page gets it again at once, `LOST_MOST` times, then
/// once a wake-up (`late`) — never read from the network here while a page is (12-28, the publishing node: 15 and 38 s
/// of an open page unanswered; this read is one that can do it, forced on private nodes: 60 to 75 s each). The page gone, what
/// waits is let out as any other (`sends`).
pub fn there<H: Host>(h: &mut H, id: &[u8; 32], held: bool) -> Option<Io> {
    let was: Vec<([u8; 32], u8)> = h.get_secret(LOST).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let mut lost = was.clone();
    let n = lost.iter().find(|(x, _)| x == id).map_or(0, |(_, n)| *n);
    lost.retain(|(x, _)| x != id && crate::door::waits(h, x));
    let waits = crate::door::waits(h, id);
    let again = !held && waits && n < LOST_MOST;
    let later = !held && waits && !again && here(h);
    if again || later {
        lost.push((*id, if again { n + 1 } else { n }));
    }
    if lost != was {
        h.set_secret(LOST, &if lost.is_empty() { Vec::new() } else { bincode::serialize(&lost).expect("a list encodes") });
    }
    if held {
        return Some(Io::Get { id: *id, subscribe: crate::door::to_subscribe(h, id) });
    }
    if again {
        let mut first = identity::upkeep_first(h);
        if !first.contains(id) {
            first.push(*id);
            identity::upkeep_set_first(h, &first);
        }
        return None;
    }
    if !waits || later {
        return None;
    }
    let mut a = away(h);
    a.retain(|(x, _)| x != id);
    a.push((*id, false));
    put_away(h, &a);
    h.set_secret(WAITING, &crate::door::now_ms().to_le_bytes());
    Some(Io::Get { id: *id, subscribe: false })
}
/// Said there `LOST_MOST` times, not on the node, and still waited for: the page's again at the next wake-up.
fn late<H: Host>(h: &H) -> Vec<[u8; 32]> {
    let lost: Vec<([u8; 32], u8)> = h.get_secret(LOST).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let out = away(h); // (read here already: the page gone when it was let out)
    lost.into_iter().filter(|(id, n)| *n >= LOST_MOST && crate::door::waits(h, id) && !out.iter().any(|(x, _)| x == id)).map(|(id, _)| id).collect()
}
type Away = Vec<([u8; 32], bool)>;
fn away<H: Host>(h: &H) -> Away {
    h.get_secret(AWAY).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn put_away<H: Host>(h: &mut H, a: &Away) {
    h.set_secret(AWAY, &if a.is_empty() { Vec::new() } else { bincode::serialize(a).expect("a list encodes") });
}

/// What this run sends of `io`: a read of a contract the node lacks kept for the page while one reads for it, let out
/// (with what waited) when none does. `local`: whether the node holds a contract. `subscribe` of a GET sent: its
/// SUBSCRIBE goes with it, before it (held: neither waits).
pub fn sends<H: Host>(h: &mut H, io: Vec<Io>, local: impl Fn(&H, &[u8; 32]) -> bool) -> Vec<Io> {
    let page = here(h);
    let was = identity::upkeep_first(h);
    let mut first = was.clone();
    if !page {
        first.extend(late(h).into_iter().filter(|id| !was.contains(id)));
    }
    let mut out = Vec::new();
    let mut far: Vec<[u8; 32]> = Vec::new();
    for mut x in io {
        if let Io::Get { id, subscribe } = &mut x {
            if !local(h, id) {
                *subscribe = false;
                if page {
                    if !first.contains(id) {
                        first.push(*id);
                    }
                    continue;
                }
                // (WHAT THE NODE KEEPS, no page: left to the next one — asked of the network here, a page opening meanwhile
                // waited 60 s for its account, every peer silent: 12-25, 0.2.181.)
                if crate::kept::mine(h, id) {
                    continue;
                }
                first.retain(|f| f != id);
                far.push(*id);
            }
        }
        out.push(x);
    }
    if page {
        // (Let go by the door, or answered another way: no page need read it. What the node keeps — `kept` — is no round's.)
        first.retain(|id| crate::door::waits(h, id) || crate::kept::mine(h, id));
    } else {
        // (What the node keeps stays listed: its page is back, or the next one gets it.)
        first.retain(|id| {
            if !crate::door::waits(h, id) {
                return crate::kept::mine(h, id);
            }
            if far.len() >= MAX_OPS_PER_RUN {
                return true;
            }
            far.push(*id);
            out.push(Io::Get { id: *id, subscribe: false });
            false
        });
    }
    if first != was {
        identity::upkeep_set_first(h, &first);
    }
    if !far.is_empty() {
        h.set_secret(WAITING, &crate::door::now_ms().to_le_bytes());
        let mut a = away(h);
        a.retain(|(id, _)| !far.contains(id) && crate::door::waits(h, id));
        let follow: Vec<[u8; 32]> = far.into_iter().filter(|id| crate::door::waits(h, id)).collect();
        a.extend(follow.into_iter().map(|id| (id, false)));
        put_away(h, &a);
    }
    out
}

/// What a GET's answer asks of the contract itself.
#[derive(Debug, PartialEq, Eq)]
pub enum Next {
    Nothing,
    /// Got from the network, to be followed: SUBSCRIBE, and GET it once more.
    Follow,
    /// To be followed, and not there: its place given back (`door::subscribed`, refused).
    Unfollow,
    /// The second GET's answer: a CHANGE of the contract, or nothing (`moved`).
    Again { moved: bool },
}
/// A GET answered (`state`): asked before the door takes it.
pub fn got<H: Host>(h: &mut H, id: &[u8; 32], state: Option<&[u8]>) -> Next {
    if let Some(ms) = since(h, WAITING) {
        h.set_secret(WAITING, &[]);
        // (EACH LONG ONE SAID: which, how long, and why here — no page heard for so long.)
        if ms >= ANSWER {
            let quiet = since(h, PAGE).map_or("no page yet".to_string(), |ms| format!("the last page heard {} s ago", ms / 1000));
            identity::upkeep_trace(h, &[format!("first: read {} from the network itself, {ms} ms; {quiet}", identity::hex(&id[..4]))]);
        }
        if ms >= ANSWER && since(h, PAGE).is_some_and(|ms| ms < LATELY) {
            h.set_secret(ASKED, &[]);
        }
    }
    let mut a = away(h);
    let at = a.iter().position(|(x, _)| x == id);
    let follow = crate::door::to_subscribe(h, id);
    if let Some(i) = at {
        if a[i].1 && !crate::door::waits(h, id) {
            a.remove(i);
            put_away(h, &a);
            return Next::Again { moved: state.is_some_and(|s| crate::door::held(h, id).as_deref() != Some(s)) };
        }
        if follow && state.is_some() {
            a[i].1 = true;
        } else {
            a.remove(i);
        }
        put_away(h, &a);
    }
    match (follow, state) {
        (false, _) => Next::Nothing,
        (true, Some(_)) if at.is_some() => Next::Follow,
        (true, Some(_)) => Next::Nothing,
        (true, None) => Next::Unfollow,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testhost::Map;
    const A: [u8; 32] = [1; 32];
    const B: [u8; 32] = [2; 32];
    fn get(id: [u8; 32]) -> Io {
        Io::Get { id, subscribe: true }
    }
    fn asked(h: &mut Map, ids: &[[u8; 32]]) -> Vec<Io> {
        crate::door::issue(h, ids.iter().map(|id| get(*id)).collect()).0
    }
    fn none(_: &Map, _: &[u8; 32]) -> bool {
        false
    }

    /// A page reading for the delegate: what the node lacks waits for the page, what it holds is read; said, each leaves
    /// the list once. No page: the network is asked, and what waited goes with it.
    #[test]
    fn the_page_asks_the_network_while_one_is_open() {
        let mut h = Map::default();
        let io = asked(&mut h, &[A, B]);
        heard(&mut h);
        let out = sends(&mut h, io.clone(), |_, id| *id == B);
        assert_eq!(out, vec![get(B)], "only what the node holds, its subscription with it");
        assert_eq!(identity::upkeep_first(&h), vec![A]);
        assert!(sends(&mut h, vec![get(A)], none).is_empty());
        assert_eq!(identity::upkeep_first(&h), vec![A], "once");
        // The page gone: a while on, let out by the next run.
        crate::door::set_now_ms(HERE);
        assert!(tells(&mut h, &[A], false).is_some());
        crate::door::set_now_ms(HERE + ANSWER);
        assert_eq!(sends(&mut h, Vec::new(), none), vec![Io::Get { id: A, subscribe: false }], "never subscribed before it is found");
        assert!(identity::upkeep_first(&h).is_empty());
    }

    /// A page silent while something is wanted is asked, once; it answers: still here, whatever changed meanwhile. It does
    /// not: gone, what was left to it goes out, and it is asked no more until a page speaks.
    #[test]
    fn a_silent_page_is_asked_before_it_is_gone() {
        let t = 1_000_000;
        let mut h = Map::default();
        crate::door::set_now_ms(t);
        assert!(!here(&h), "none ever spoke");
        heard(&mut h);
        let io = asked(&mut h, &[A]);
        assert!(sends(&mut h, io, none).is_empty());
        assert_eq!(tells(&mut h, &[], false), Some(vec![A]), "new: told");
        assert_eq!(tells(&mut h, &[A], false), None, "just heard");
        crate::door::set_now_ms(t + QUIET);
        assert_eq!(tells(&mut h, &[A], false), Some(vec![A]), "silent: asked");
        crate::door::set_now_ms(t + QUIET + ANSWER - 1);
        assert_eq!(tells(&mut h, &[A], false), None, "once");
        assert!(sends(&mut h, Vec::new(), none).is_empty(), "it may still answer");
        heard(&mut h);
        crate::door::set_now_ms(t + QUIET + ANSWER);
        assert!(sends(&mut h, Vec::new(), none).is_empty(), "it did");
        // Hidden, nothing asked of it: here however long it is silent.
        crate::door::set_now_ms(t + 100 * HERE);
        assert!(here(&h));
        assert_eq!(tells(&mut h, &[A], false), Some(vec![A]));
        crate::door::set_now_ms(t + 100 * HERE + ANSWER);
        assert_eq!(sends(&mut h, Vec::new(), none), vec![Io::Get { id: A, subscribe: false }], "no answer: gone");
        assert_eq!(tells(&mut h, &[], true), None, "asked no more");
        heard(&mut h);
        let io = asked(&mut h, &[B]);
        assert!(sends(&mut h, io, none).is_empty(), "back");
        assert_eq!(identity::upkeep_first(&h), vec![B]);
        // Closed a moment before a change wants a read: what it is told then is its question.
        crate::door::set_now_ms(t + 100 * HERE + ANSWER + HEARD_EVERY);
        assert_eq!(tells(&mut h, &[], false), Some(vec![B]));
        crate::door::set_now_ms(t + 100 * HERE + 2 * ANSWER + HEARD_EVERY);
        assert!(!here(&h));
    }

    /// A page taken as gone and still open: the delegate's own read heard nobody for a minute, so it asks the page anew
    /// before it reads on; one closed is gone again `ANSWER` later, and one long gone, or a quick read, is not asked.
    #[test]
    fn a_wait_of_its_own_is_not_the_pages_silence() {
        let t = 1_000_000;
        let c = [3; 32];
        let gone = |quick: u64| {
            let mut h = Map::default();
            crate::door::set_now_ms(t);
            heard(&mut h);
            let io = asked(&mut h, &[A]);
            sends(&mut h, io, none);
            crate::door::set_now_ms(t + QUIET);
            assert!(tells(&mut h, &[A], false).is_some());
            crate::door::set_now_ms(t + QUIET + ANSWER);
            assert_eq!(sends(&mut h, Vec::new(), none).len(), 1, "taken as gone: read here");
            crate::door::set_now_ms(t + QUIET + ANSWER + quick);
            got(&mut h, &A, None);
            crate::door::got(&mut h, &A, None);
            h
        };
        let mut h = gone(60_000);
        let io = asked(&mut h, &[B, c]);
        assert!(sends(&mut h, io, none).is_empty(), "no second wait before the page was heard");
        assert_eq!(tells(&mut h, &[], false), Some(vec![B, c]), "asked anew");
        let mut open = h.clone();
        heard(&mut open);
        crate::door::set_now_ms(t + 80_000);
        assert!(sends(&mut open, Vec::new(), none).is_empty(), "open: the page reads");
        assert_eq!(sends(&mut h, Vec::new(), none).len(), 2, "closed: read here");
        // A quick answer, or a page not heard for long: read on at once.
        for (ms, why) in [(1_000, "quick"), (LATELY, "long gone")] {
            let mut h = gone(ms);
            let io = asked(&mut h, &[B]);
            assert_eq!(sends(&mut h, io, none).len(), 1, "{why}");
        }
    }

    /// Nothing wanted: a wake-up alone asks a silent page, so that one closed is known gone before it is needed.
    #[test]
    fn a_wake_up_asks_a_silent_page() {
        let mut h = Map::default();
        crate::door::set_now_ms(1_000_000);
        assert_eq!(tells(&mut h, &[], true), None, "no page");
        heard(&mut h);
        crate::door::set_now_ms(1_000_000 + HERE - 1);
        assert_eq!(tells(&mut h, &[], true), None);
        crate::door::set_now_ms(1_000_000 + HERE);
        assert_eq!(tells(&mut h, &[], false), None);
        assert_eq!(tells(&mut h, &[], true), Some(vec![]));
        crate::door::set_now_ms(1_000_000 + HERE + ANSWER);
        assert!(!here(&h));
    }

    /// Said there, and not on the node: got again by the page, never read here past the node's copy but at the last.
    #[test]
    fn there_is_the_nodes_word() {
        let mut h = Map::default();
        heard(&mut h);
        let io = asked(&mut h, &[A]);
        sends(&mut h, io, none);
        for _ in 0..LOST_MOST {
            identity::upkeep_set_first(&mut h, &[]);
            assert_eq!(there(&mut h, &A, false), None);
            assert_eq!(identity::upkeep_first(&h), vec![A], "got again");
        }
        // Still not: never the network with a page here — the page's again at each wake-up, not before.
        for _ in 0..3 {
            identity::upkeep_set_first(&mut h, &[]);
            assert_eq!(there(&mut h, &A, false), None);
            assert!(sends(&mut h, Vec::new(), none).is_empty() && identity::upkeep_first(&h).is_empty());
            assert_eq!(tells(&mut h, &[], false), None);
            assert_eq!(tells(&mut h, &[], true), Some(vec![A]), "asked again");
        }
        assert_eq!(there(&mut h, &A, true), Some(get(A)), "held: read, followed");
        assert_eq!(there(&mut h, &B, false), None, "nobody waits for it");
    }

    /// …and the page gone meanwhile: let out by the next run, once.
    #[test]
    fn what_a_page_could_not_bring_is_read_here_once_it_is_gone() {
        let mut h = Map::default();
        crate::door::set_now_ms(1_000_000);
        heard(&mut h);
        let io = asked(&mut h, &[A]);
        sends(&mut h, io, none);
        for _ in 0..=LOST_MOST {
            identity::upkeep_set_first(&mut h, &[]);
            assert_eq!(there(&mut h, &A, false), None);
        }
        assert!(sends(&mut h, Vec::new(), none).is_empty(), "a page here: not sent");
        crate::door::set_now_ms(1_000_000 + HERE);
        assert!(tells(&mut h, &[], true).is_some());
        crate::door::set_now_ms(1_000_000 + HERE + ANSWER);
        assert_eq!(sends(&mut h, Vec::new(), none), vec![Io::Get { id: A, subscribe: false }]);
        assert!(sends(&mut h, Vec::new(), none).is_empty(), "once");
    }

    /// What the node keeps: read where it is held; one let go is got back by the page, an open one or the next.
    #[test]
    fn what_the_node_keeps_waits_on_no_network() {
        let mut h = Map::default();
        assert!(matches!(identity::serve(&mut h, identity::Request::Provision { seed: [5; 32], did: [0x44; 32], pin: "246810".into(), data: vec![] }, [9; 32]), identity::Answer::Unlocked { .. }));
        identity::serve(&mut h, identity::Request::Keep { name: "t/a".into(), ids: vec![A, B] }, [9; 32]);
        heard(&mut h);
        crate::duty::set_free(false);
        let io = crate::kept::woke(&mut h, 1_000_000_000_000);
        assert_eq!(sends(&mut h, io, |_, id| *id == A), vec![Io::Get { id: A, subscribe: false }]);
        assert_eq!(identity::upkeep_first(&h), vec![B]);
        // No page: the same, and nothing asked of the network.
        let mut h = Map::default();
        assert!(matches!(identity::serve(&mut h, identity::Request::Provision { seed: [5; 32], did: [0x44; 32], pin: "246810".into(), data: vec![] }, [9; 32]), identity::Answer::Unlocked { .. }));
        identity::serve(&mut h, identity::Request::Keep { name: "app".into(), ids: vec![A, B] }, [9; 32]);
        crate::duty::set_free(false);
        let io = crate::kept::woke(&mut h, 1_000_000_000_000);
        assert_eq!(io.len(), 2);
        assert_eq!(sends(&mut h, io, |_, id| *id == A), vec![get(A)], "a site held: followed; one let go: not asked for");
        assert!(identity::upkeep_first(&h).is_empty());
    }

    /// A contract to follow: held, subscribed with its GET; found on the network, then, and read once more; not there,
    /// given up.
    #[test]
    fn followed_once_it_is_here() {
        let mut h = Map::default();
        let io = asked(&mut h, &[A, B]);
        assert_eq!(sends(&mut h, io, |_, id| *id == B), vec![Io::Get { id: A, subscribe: false }, get(B)]);
        assert_eq!(got(&mut h, &B, Some(b"b")), Next::Nothing);
        assert_eq!(got(&mut h, &A, Some(b"a")), Next::Follow);
        crate::door::got(&mut h, &A, Some(b"a"));
        crate::door::subscribed(&mut h, &A, true);
        assert_eq!(got(&mut h, &A, Some(b"a2")), Next::Again { moved: true });
        assert_eq!(got(&mut h, &A, Some(b"a2")), Next::Nothing, "once");
        let c = [3; 32];
        let io = asked(&mut h, &[c]);
        sends(&mut h, io, none);
        assert_eq!(got(&mut h, &c, None), Next::Unfollow);
        crate::door::subscribed(&mut h, &c, false);
        assert_eq!(got(&mut h, &c, None), Next::Nothing);
    }
}
