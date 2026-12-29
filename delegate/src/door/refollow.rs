//! AFTER THE NODE STARTS, WHAT THIS DELEGATE FOLLOWS IS ASKED FOR AGAIN. Freenet saves a delegate's subscriptions — 4,096
//! a node, those of earlier builds still registered counted too — and past that replaces some, telling nobody. After a
//! restart they are gone and the door goes on holding its copies as current (29 Dec 2026, a private 1.0.0 node, 15 saved
//! ones taken out: 7 back after 6 minutes, 8 never). One still there costs nothing to ask for: the node holds the
//! contract, so nothing goes out for it.
use super::*;

const AGAIN: &[u8] = b"door/refollow";
/// How many a wake-up asks for again: `SUBS_MAX` in a quarter of an hour.
pub const REFOLLOW_AT_ONCE: usize = 16;
/// Copies found changed meanwhile, taken a wake-up (each begins the rounds that read it).
const CHANGED_AT_ONCE: usize = 4;

/// The node started: all of them are due.
pub fn started<H: Host>(h: &mut H) {
    let subs: Vec<[u8; 32]> = list(h, SUBS);
    put_list(h, AGAIN, &subs);
}

/// What is to be SUBSCRIBED again now, and what CHANGED while nobody told this delegate (its state now, for
/// `node::notified`).
#[derive(Default)]
pub struct Refollow {
    pub ask: Vec<[u8; 32]>,
    pub changed: Vec<([u8; 32], Vec<u8>)>,
}

/// A WAKE-UP's STEP: the next ones due. One this node holds no longer is let go here: the next ask of it reads it, and
/// follows it, anew.
pub fn refollow<H: Host>(h: &mut H) -> Refollow {
    let mut due: Vec<[u8; 32]> = list(h, AGAIN);
    let mut r = Refollow::default();
    if due.is_empty() {
        return r;
    }
    let mut gone: Vec<[u8; 32]> = Vec::new();
    while r.ask.len() + gone.len() < REFOLLOW_AT_ONCE && r.changed.len() < CHANGED_AT_ONCE {
        let Some(id) = due.pop() else { break };
        // (Given back since, or its read on its way with its subscription: nothing to ask.)
        if !listed(h, SUBS, &id) || waits(h, &id) {
            continue;
        }
        match h.node_holds(&id) {
            Some(None) => gone.push(id),
            now => {
                r.ask.push(id);
                if let Some(now) = now.flatten().filter(|now| held_copy(h, &id) && h.get_secret(&key(super::H, &id)).as_ref() != Some(now)) {
                    r.changed.push((id, now));
                }
            }
        }
    }
    if !gone.is_empty() {
        for id in &gone {
            if let Some(e) = entry(h, id) {
                put_entry(h, id, Some(Entry { subscribed: false, ..e }));
            }
        }
        let subs: Vec<[u8; 32]> = list::<H, [u8; 32]>(h, SUBS).into_iter().filter(|x| !gone.contains(x)).collect();
        put_list(h, SUBS, &subs);
    }
    put_list(h, AGAIN, &due);
    identity::upkeep_trace(h, &[format!("door: the node started: {} followed again, {} changed meanwhile, {} not here any more; {} left", r.ask.len(), r.changed.len(), gone.len(), due.len())]);
    r
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testhost::{Map, NODE};

    /// Every one followed is asked for again, `REFOLLOW_AT_ONCE` a wake-up, and once a start; one changed is told; one the
    /// node has no longer is read anew at its next ask. CONTROL: no start — nothing.
    #[test]
    fn what_is_followed_is_asked_for_again_after_a_start() {
        let id = |n: u8| [n; 32];
        let mut h = Map::default();
        for n in 1..=40 {
            issue(&mut h, vec![Io::Get { id: id(n), subscribe: true }]);
            got(&mut h, &id(n), Some(&[n]));
            subscribed(&mut h, &id(n), true);
        }
        assert_eq!(subscriptions(&h), 40);
        // (The node holds all but 7; 9 changed while it was not told.)
        NODE.with(|x| *x.borrow_mut() = Some((1..=40).filter(|n| *n != 7).map(|n| (id(n), vec![if n == 9 { 99 } else { n }])).collect()));
        assert!(refollow(&mut h).ask.is_empty(), "control: no start");
        started(&mut h);
        let (mut asked, mut changed, mut turns) = (Vec::new(), Vec::new(), 0);
        loop {
            let r = refollow(&mut h);
            if r.ask.is_empty() {
                break;
            }
            assert!(r.ask.len() <= REFOLLOW_AT_ONCE);
            asked.extend(r.ask);
            changed.extend(r.changed);
            turns += 1;
        }
        NODE.with(|x| *x.borrow_mut() = None);
        asked.sort();
        assert_eq!(asked, (1..=40).filter(|n| *n != 7).map(id).collect::<Vec<_>>());
        assert_eq!((changed, turns), (vec![(id(9), vec![99])], 3));
        assert!(!followed(&h, &id(7)) && followed(&h, &id(8)));
        assert_eq!(issue(&mut h, vec![Io::Get { id: id(7), subscribe: true }]).0, vec![Io::Get { id: id(7), subscribe: true }], "read, and followed, anew");
    }
}
