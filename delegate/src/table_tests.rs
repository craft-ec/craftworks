//! A SPACE TABLE READ against a scripted network built with the real pieces (`data` tails sealed with epoch keys, a
//! flushed tree in Sealed contracts, `feed` versions, a writers bag sealed AES-GCM): the merge comes out as a page's.

use super::table::{self, Codes, Reading};
use super::upkeep::{self, Io};
use craftworks_data as data;
use craftworks_identity as identity;
use ed25519_dalek::{Signer, SigningKey};
use std::collections::{BTreeMap, HashMap};
use super::write::{self, Next};
use craftworks_identity::Request;
use crate::testhost::Map as Secrets;
use super::rekey;
use super::recode::{self, End, Recode, Target};
use craftworks_files as files;

const TAIL: &[u8] = b"the tail contract's code";
const BAG: &[u8] = b"the bag contract's code";
const SEALED: &[u8] = b"the sealed contract's code";
const BLOCK: &[u8] = b"the block contract's code";
const IDLOG: &[u8] = b"the key log contract's code";
const DEVICES: &[u8] = b"the devices contract's code";
const SPACE: [u8; 32] = [0x5A; 32];

fn codes() -> Codes<'static> {
    Codes { tail: TAIL, tail_hash: contract_keys::code_hash(TAIL), bag_hash: contract_keys::code_hash(BAG), sealed_hash: contract_keys::code_hash(SEALED), block_hash: contract_keys::code_hash(BLOCK), idlog_hash: contract_keys::code_hash(IDLOG), devices_hash: contract_keys::code_hash(DEVICES) }
}

/// The network: contract id → state.
#[derive(Default, Clone)]
struct Net(HashMap<[u8; 32], Vec<u8>>);

/// A writer's FEED of a space table, as a page writes it: sealed with the table's key and the newest epoch's.
struct Feed {
    key: SigningKey,
    o: data::Open,
}
impl Feed {
    fn new(key: &SigningKey, table: &str, label: &str, epochs: &[(u64, [u8; 32])]) -> Feed {
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), label);
        o.set_table_key(identity::space_table_key(&SPACE, table));
        for (e, s) in epochs {
            o.epoch_key(*e, Some(identity::epoch_table_key(s, table)), true);
        }
        Feed { key: key.clone(), o }
    }
    fn sign(&self, seq: u64, hash: [u8; 32]) -> [u8; 64] {
        let p = craftec_register_contract::wire::Params::parse(&self.o.params).unwrap();
        self.key.sign(&p.signed_message(false, seq, &hash)).to_bytes()
    }
    /// A row as a VERSION (replacing `after`), written and on the network. Its id.
    fn put(&mut self, net: &mut Net, k: &str, v: &str, after: Option<craftworks_feed::Id>) -> craftworks_feed::Id {
        let id = (self.key.verifying_key().to_bytes(), self.o.writer.seq() + 1);
        let env = craftworks_feed::envelope(id, after, Some(v.as_bytes()));
        let (seq, h) = self.o.prepare_row(k.as_bytes(), &env).unwrap();
        self.o.commit(self.sign(seq, h)).unwrap();
        net.0.insert(self.o.id_bytes(), self.o.state());
        id
    }
    /// Its rows FLUSHED into its tree: the blocks put in their Sealed contracts first.
    fn flush(&mut self, net: &mut Net) {
        let Ok(data::Step::Ready(f)) = self.o.flush() else { panic!("a flush of held rows is ready") };
        let ak = f.address_key.expect("a sealed tree");
        for (cid, state) in &f.blocks {
            net.0.insert(upkeep::id_of(&contract_keys::code_hash(SEALED), &data::block_address(&ak, cid)), state.clone());
        }
        self.o.commit(self.sign(f.seq, f.hash)).unwrap();
        net.0.insert(self.o.id_bytes(), self.o.state());
    }
}

fn writer(n: u8) -> SigningKey {
    SigningKey::from_bytes(&[n; 32])
}
fn pubkey(k: &SigningKey) -> [u8; 32] {
    k.verifying_key().to_bytes()
}
/// A writer's catalog listing `tables` (blinded).
fn catalog(net: &mut Net, k: &SigningKey, epochs: &[(u64, [u8; 32])], tables: &[&str]) {
    let cat = table::table_name(&SPACE, "tables");
    let mut f = Feed::new(k, &cat, &cat, epochs);
    for t in tables {
        f.put(net, &table::table_name(&SPACE, t), r#"{"at":1,"b":1}"#, None);
    }
}
fn blinded(name: &str) -> String {
    let t = table::table_name(&SPACE, name);
    identity::blind_name(&identity::space_table_key(&SPACE, &t), &t)
}
/// The writers bag: each writer listed, sealed with epoch 0's key.
fn writers_bag(net: &mut Net, s0: &[u8; 32], ws: &[[u8; 32]]) {
    use aes_gcm::aead::{Aead, KeyInit};
    let address = table::sealed_bag_address(&SPACE, "writers");
    let key = identity::epoch_table_key(s0, "bag-writers");
    let cipher = aes_gcm::Aes256Gcm::new_from_slice(&key).unwrap();
    let items: Vec<Vec<u8>> = ws
        .iter()
        .enumerate()
        .map(|(i, w)| {
            let nonce = [i as u8; 12];
            let ct = cipher.encrypt(aes_gcm::Nonce::from_slice(&nonce), serde_json::json!({ "w": table::hex(w) }).to_string().as_bytes()).unwrap();
            let item = [0u32.to_be_bytes().as_slice(), &nonce, &ct].concat();
            craftworks_bag_contract::grind(&address, &item)
        })
        .collect();
    net.0.insert(upkeep::id_of(&contract_keys::code_hash(BAG), &address), craftworks_bag_contract::encode(&address, &items));
}

/// Drive a read to its end against `net`; every GET made.
fn run(r: &mut Reading, first: Vec<Io>, net: &Net) -> Vec<[u8; 32]> {
    let c = codes();
    let mut asked = Vec::new();
    let mut todo = first;
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        let Io::Get { id, .. } = io else { panic!("a read only GETs") };
        asked.push(id);
        todo.extend(r.got(&c, id, net.0.get(&id).cloned()));
    }
    asked
}

// THE TESTS, a file per subject (`table_tests/`). A helper several of them use is taken in here, so each sees it.
mod reading;
mod writing;
mod rekey_due;
mod recoding;
mod rekey_rounds;
mod kept_marks;
mod rekey_cost;
mod own_tables;
use writing::{DATA, SEED, node};
use recoding::{PIECE, live_piece, piece_hash, read_file, sha256, store_file};
use rekey_rounds::{Host2, Shape, World, files_after, round_after_a_removal_full, world_of_shape};
use rekey_cost::{FILES, FILE_SIZE};
