//! The Craftworks app's one wasm package: the node's message framing (`wire`), the identity delegate's questions and
//! answers, and the account: its recovery words and the DID they name. It holds no key after a call returns and makes no decision: it
//! frames what the page asks and names what the node answers, as JSON the components can show.

/// The account: its own crate (shared with mls), under its old name here.
pub use craftworks_account as account;
/// A table as a tail: its own crate (the identity delegate drives it too).
pub use craftworks_data as data;

use craftworks_identity::{decode_answer, encode_request, hex, Answer, Request};
pub use craftworks_identity::unhex;
use serde_json::{json, Value};
use wire::{AckKind, Incoming, Reassembler};

mod contracts;
mod identity_frames;
#[cfg(all(target_arch = "wasm32", feature = "page"))]
mod js;
mod pieces;
mod said;
mod tails;
#[cfg(test)]
mod tests;
mod tree;

pub use said::{answer_json, describe};
pub use tree::{AssetOut, FlushOut, HistoryOut, OldRead};

/// One page's connection state: the reassembler for chunked answers and the identity delegate it asks.
pub struct Core {
    r: Reassembler,
    /// This release's build of the identity delegate: every question to the identity is addressed to it. Only its NAME (12-25:
    /// deriving it from the 3.2 MB of code, a question, was over 40% of a long list's processor time; and a first load
    /// fetched the code for nodes that hold it already).
    identity_named: freenet_stdlib::prelude::DelegateKey,
    next_id: u32,
    next_stream: u32,
    /// How a contract is made (its code, its parameters), of those asked whole and not yet told (`frames_copies_made`).
    made: std::collections::HashMap<[u8; 32], (Vec<u8>, Vec<u8>)>,
    /// Contract states the node sent (a GET's answer), by contract id: read by the account readers, never handed to
    /// the page as bytes.
    got: std::collections::HashMap<[u8; 32], Vec<u8>>,
    /// Open tails (this member's, to write; the account's other members', to read), by contract id.
    tails: std::collections::HashMap<[u8; 32], data::Open>,
    /// The Block contract's code: a tree from before sealing whole lives in Block contracts.
    block_code: Vec<u8>,
    /// The Sealed contract's code: a table's tree blocks, sealed whole, each at its address.
    sealed_code: Vec<u8>,
    /// The `piece` contract's code: a file's pieces since burning (a burn hash in each).
    piece_code: Vec<u8>,
    /// A feed's TAIL and a writers BAG code — set only to carry the node's writes (`frames_carry`).
    tail_code: Vec<u8>,
    bag_code: Vec<u8>,
    /// The last ASSET listed per tail (`tail_asset`): its groups, for coding a parity block again.
    assets: std::collections::HashMap<[u8; 32], Vec<data::AssetGroup>>,
    /// Tree blocks asked of the network: Block contract id -> EVERY tail that needs it (with the block's id) — one
    /// answer serves them all.
    wanted: std::collections::HashMap<[u8; 32], Vec<([u8; 32], freenet_prolly::Cid)>>,
    /// READ ONCE: every tree block the node sent, by its contract — content-addressed, so any table (any version of
    /// it) that needs it again takes it from here, never asking the network twice.
    held: std::collections::HashMap<[u8; 32], Vec<u8>>,
    /// Repairs under way: the lost block's contract id -> (its tail, its group).
    repairs: std::collections::HashMap<[u8; 32], ([u8; 32], engine::repair::Group)>,
    /// A block REBUILT, by the contract it was lost at → its cid: what a read puts back (`tail_keep_put`) is named by
    /// that contract (owner 10-07: named so, the put found nothing and was never made — rebuilt blocks never went back).
    rebuilt: std::collections::HashMap<[u8; 32], freenet_prolly::Cid>,
    /// HISTORY: the blocks of OLD trees asked for or listed, by (tail, the contract the block lives in) → the tree it is
    /// of and its id: put back and rebuilt where THAT tree has it (`data::OldTree`), never at the current tree's key.
    old: std::collections::HashMap<([u8; 32], [u8; 32]), (data::OldTree, freenet_prolly::Cid)>,
    /// How each tree of a tail was found BEFORE its last flush (`data::Open::found`: the flush drops it), for the step
    /// that logs the replaced root (`tail_log_root`).
    found: std::collections::HashMap<[u8; 32], std::collections::BTreeMap<freenet_prolly::Cid, data::Found>>,
    /// A WRITE IS SPACED (`data::update_wait`): when this page last sent an UPDATE of each tail (ms), and the step
    /// held to the gap's end.
    sent_at: std::collections::HashMap<[u8; 32], u64>,
    held_send: std::collections::HashMap<[u8; 32], data::Send>,
}

/// A BUILD of the identity delegate by its name, `<key>:<code hash>` (base58: `identity-build`, the manifest's
/// `identity_prior`), and the name of one.
pub fn build_named(name: &str) -> Result<freenet_stdlib::prelude::DelegateKey, String> {
    let b32 = |s: &str| -> Result<[u8; 32], String> {
        bs58::decode(s).into_vec().ok().and_then(|v| v.try_into().ok()).ok_or_else(|| format!("not a 32-byte base58 id: {s}"))
    };
    let (k, c) = name.split_once(':').ok_or("a build is <key>:<code hash>")?;
    Ok(freenet_stdlib::prelude::DelegateKey::new(b32(k)?, freenet_stdlib::prelude::CodeHash::new(b32(c)?)))
}
fn build_name(key: &freenet_stdlib::prelude::DelegateKey) -> String {
    format!("{}:{}", key.encode(), key.code_hash().encode())
}

impl Core {
    /// `identity`: this release's build, which the core talks to (its code is needed only to register it).
    pub fn new(identity: freenet_stdlib::prelude::DelegateKey) -> Core {
        Core {
            r: Reassembler::new(),
            identity_named: identity,
            next_id: 1,
            next_stream: 1,
            made: Default::default(),
            got: Default::default(),
            tails: Default::default(),
            block_code: Vec::new(),
            sealed_code: Vec::new(),
            piece_code: Vec::new(),
            tail_code: Vec::new(),
            bag_code: Vec::new(),
            wanted: Default::default(),
            held: Default::default(),
            repairs: Default::default(),
            rebuilt: Default::default(),
            old: Default::default(),
            found: Default::default(),
            assets: Default::default(),
            sent_at: Default::default(),
            held_send: Default::default(),
        }
    }

    pub fn identity_key(&self) -> String {
        self.identity_named.to_string()
    }

    fn stream(&mut self) -> u32 {
        self.next_stream += 1;
        self.next_stream
    }

    pub fn take(&mut self, bytes: &[u8]) -> Value {
        // (A GET with its contract — `frames_get_whole` — is the same answer to whoever else waits on it.)
        let incoming = match wire::unframe(&mut self.r, bytes) {
            Incoming::GotWhole { id, state, code, params } => {
                self.made.insert(id, (code, params));
                Incoming::Got { id, state }
            }
            x => x,
        };
        match incoming {
            Incoming::Got { id, state } => {
                if let Some(v) = self.tail_state(id, &state) {
                    return v;
                }
                // A tree block: HELD (any table that needs it again takes it from here), into EVERY table that asked
                // for it, and the answer always names its block — whoever waits on it is answered.
                if let Some(wanters) = self.wanted.remove(&id) {
                    self.held.insert(id, state.clone());
                    let mut first = None;
                    for (tail, cid) in wanters {
                        if let Some(o) = self.tails.get_mut(&tail) {
                            if !o.absorb_block(&cid, &state) {
                                let mut v = json!({ "kind": "tail-unreadable", "id": hex(&tail), "said": format!("block {} is not what was asked: sealed tree {}, its header {:?}, this table writes with {:?}, {} bytes", hex(&cid), o.sealed_tree(), data::KeyRef::of(&state).map(|(k, _)| k), o.writes, state.len()) });
                                v["block"] = json!(hex(&id));
                                return v;
                            }
                        }
                        first.get_or_insert(tail);
                    }
                    if let Some(tail) = first {
                        let mut v = self.tail_view(&tail);
                        v["block"] = json!(hex(&id)); // which fetch this answers
                        return v;
                    }
                }
                if self.held.contains_key(&id) {
                    // A block already held (a second answer): still named, so its waiter is answered.
                    return json!({ "kind": "got", "id": hex(&id), "block": hex(&id) });
                }
                self.got.insert(id, state);
                // Named as a block answer too: a block whose race was already won (rebuilt from its group first) still
                // releases the request that waits on it.
                json!({ "kind": "got", "id": hex(&id), "block": hex(&id) })
            }
            Incoming::HeadChanged {
                key,
                state: Some(state),
            } => {
                let Some(id) = freenet_stdlib::prelude::ContractInstanceId::from_base58(&key).ok().map(|i| *i) else {
                    return json!({ "kind": "changed", "key": key });
                };
                match self.tail_state(id, &state) {
                    Some(v) => v,
                    // ANY OTHER followed contract (a bag, a key log, a register): its pushed state HELD as its copy
                    // (FOUNDATION §2 R6) — a read of it answers from here, never another GET (10-15: the state was dropped
                    // and every reader asked the node again).
                    None => {
                        self.got.insert(id, state);
                        json!({ "kind": "changed", "key": key, "id": hex(&id) })
                    }
                }
            }
            // (WITH the contract's summary after it: the answer alone does not say the step landed — `tail_landed`.)
            Incoming::Ack(AckKind::Updated(key, summary)) => json!({ "kind": "updated", "key": key, "summary": hex(&summary) }),
            Incoming::GetFailed { id, why } => {
                json!({ "kind": "get-failed", "id": hex(&id), "why": format!("{why:?}") })
            }
            other => describe(other),
        }
    }
}

/// 32 bytes from hex, or an error naming what.
pub fn bytes32(what: &str, h: &str) -> Result<[u8; 32], String> {
    unhex(h)
        .and_then(|b| b.try_into().ok())
        .ok_or_else(|| format!("{what}: not 32 bytes of hex"))
}

/// (Here, not in `reputation`: that is in the login build, whose bytes change with what it is made from.)
pub mod tally;
pub mod vouching;

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (82a575a's core): a tail opens empty whatever the page already holds of the contract.
    static NO_GOT_INTO_TAIL: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
