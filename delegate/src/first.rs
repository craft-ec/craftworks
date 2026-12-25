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
/// A PAGE IS READING FOR THE DELEGATE WHILE IT WAS JUST HEARD (its last request's time, ms, kept to `HEARD_EVERY`): an
/// open page asks every 10 s, and every 0.7 while it gets something (`identity.js` `stillHere`), so `HERE` after its last word it is
/// gone. A CHANGE FROM THE NETWORK (`notified`) finds one or does not wait for it: silent for `QUIET`, it is taken as
/// gone at once, until it asks again — peers are there, the read is short. (12-25: judged by wake-ups, a page was "here"
/// up to 2 minutes after it closed. An owner's node left what a newcomer's ask needed to its closed page: the newcomer
/// read the space after 82 to 144 s, v472 6 to 36.)
const PAGE: &[u8] = b"first/page";
const HERE: u64 = 15_000;
const QUIET: u64 = 1_500;
const HEARD_EVERY: u64 = 300;
fn silent_for<H: Host>(h: &H) -> Option<u64> {
    let at = h.get_secret(PAGE).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes)?;
    Some(crate::door::now_ms().saturating_sub(at))
}
/// A page asked something (`node::page_asked`).
pub fn heard<H: Host>(h: &mut H) {
    if silent_for(h).is_none_or(|ms| ms >= HEARD_EVERY) {
        h.set_secret(PAGE, &crate::door::now_ms().to_le_bytes());
    }
}
/// A contract followed changed (`node::notified`).
pub fn notified<H: Host>(h: &mut H) {
    if silent_for(h).is_some_and(|ms| ms >= QUIET) {
        h.set_secret(PAGE, &[]);
    }
}
/// Another member's ask came just now (`node::notified`): what its answer reads waits for no page, one just heard
/// neither. A peer brought the ask, so the reads are short — and the page may have closed since its last word.
pub fn asked<H: Host>(h: &mut H) {
    h.set_secret(PAGE, &[]);
}
pub(crate) fn here<H: Host>(h: &H) -> bool {
    silent_for(h).is_some_and(|ms| ms < HERE)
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
        assert_eq!(sends(&mut h, Vec::new(), none), vec![Io::Get { id: A, subscribe: false }], "never subscribed before it is found");
        assert!(identity::upkeep_first(&h).is_empty());
    }

    /// A change from the network waits for no page that went quiet: what was left to it goes out in that run; one just
    /// heard still gets it, and one that asks again gets the next.
    #[test]
    fn a_change_waits_for_no_page_gone_quiet() {
        let mut h = Map::default();
        crate::door::set_now_ms(1_000_000);
        heard(&mut h);
        let io = asked(&mut h, &[A]);
        crate::door::set_now_ms(1_000_000 + QUIET - 1);
        notified(&mut h);
        assert!(sends(&mut h, io, none).is_empty(), "just heard: it gets it");
        crate::door::set_now_ms(1_000_000 + QUIET);
        assert!(sends(&mut h, Vec::new(), none).is_empty(), "quiet, and nothing changed: it still may");
        notified(&mut h);
        assert_eq!(sends(&mut h, Vec::new(), none), vec![Io::Get { id: A, subscribe: false }]);
        heard(&mut h);
        let io = asked(&mut h, &[B]);
        assert!(sends(&mut h, io, none).is_empty(), "back");
        assert_eq!(identity::upkeep_first(&h), vec![B]);
    }

    /// What the node keeps: read where it is held; one let go is got back by the page, an open one or the next.
    #[test]
    fn what_the_node_keeps_waits_on_no_network() {
        let mut h = Map::default();
        assert!(matches!(identity::serve(&mut h, identity::Request::Provision { seed: [5; 32], did: [0x44; 32], pin: "246810".into(), data: vec![] }, [9; 32]), identity::Answer::Unlocked { .. }));
        identity::serve(&mut h, identity::Request::Keep { name: "app".into(), ids: vec![A, B] }, [9; 32]);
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
        assert_eq!(sends(&mut h, io, |_, id| *id == A), vec![Io::Get { id: A, subscribe: false }]);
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
