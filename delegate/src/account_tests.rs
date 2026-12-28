//! K8.5 THE NODE KEEPS THE ACCOUNT's TREE (`account_round`): a real account (key log, devices contract, this node's
//! device's MLS state), its channel as pages write it (device A's root, both devices' signed leaves), and a scripted
//! network. The node, A's page away, adds B (one key change), escrows the generations, keeps them as the account's.

use super::account_round;
use super::upkeep::Io;
use craftworks_data as data;
use craftworks_groups::{Account as Member, Group};
use craftworks_identity::{self as identity, hex, Host, Request};
use ed25519_dalek::{Signer, SigningKey};

/// (The contracts' codes and a contract's id: `testnet`, the tests' one network.)
use crate::testnet::{id, BAG, BLOCK, DEVICES, IDLOG, PIECE, SEALED, TAIL};
const SEED: [u8; 32] = [0x31; 32];
/// The account's MLS epochs this node's identity keeps (K8.6: frozen — no MLS code reads or moves them).
const MLS_EARLIER: (u64, [u8; 32]) = (2, [0x2E; 32]);
const MLS_LAST: (u64, [u8; 32]) = (3, [0x3E; 32]);
use crate::testhost::Map as Secrets;

/// A SAVED MLS STATE as a device from before the tree kept it (`CWMS`, then length-prefixed: the signer's secret, its
/// public key, the credential, the group's store — empty here: nothing reads it since K8.6 6c), then not removed.
fn saved_mls_state(seed: &[u8; 32], public: &[u8; 32], cred: &[u8]) -> Vec<u8> {
    let mut b = b"CWMS".to_vec();
    for x in [&[seed.as_slice(), public].concat()[..], public, cred, &[]] {
        b.extend_from_slice(&(x.len() as u32).to_le_bytes());
        b.extend_from_slice(x);
    }
    b.push(0);
    b
}

/// (The tests' one network: `testnet`, the follower's and the simulation's too.)
use crate::testnet::Net;

pub(crate) struct World {
    pub(crate) h: Secrets,
    pub(crate) member: [u8; 32],
    pub(crate) net: Net,
    pub(crate) did: [u8; 32],
    pub(crate) data: [u8; 32],
    pub(crate) a: Member,
    pub(crate) b: Member,
    pub(crate) root: Vec<u8>,
}

/// The channel as a page reads it: its rows (key → value).
pub(crate) fn channel_rows(w: &World) -> std::collections::BTreeMap<String, String> {
    let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &data_pub, &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    o.absorb(&w.net.st[&o.id_bytes()]);
    // (A flushed channel's tree read through its blocks, as the network holds them.)
    let rows = loop {
        match o.opened() {
            Ok(data::Step::Ready(rows)) => break rows,
            Ok(data::Step::Need(cids)) => {
                for cid in cids {
                    let bid = crate::table::block_id(&o, &cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK)).expect("a block's place");
                    assert!(o.absorb_block(&cid, w.net.st.get(&bid).expect("the channel's block on the network")), "a block absorbed");
                }
            }
            _ => panic!("the channel opens"),
        }
    };
    rows.into_iter().map(|(k, v)| (String::from_utf8(k).unwrap(), String::from_utf8(v).unwrap())).collect()
}

pub(crate) fn world(b_current: bool) -> World {
    let entropy = [0x77u8; 16];
    let ev = craftworks_account::inception(&entropy).unwrap();
    let did = ev.id();
    let log = craftworks_idlog_contract::Log { events: vec![ev] };
    let owner = craftworks_account::owner_seed(&entropy).unwrap();
    let data_seed = craftworks_account::data_seed(&entropy).unwrap();
    let mut h = Secrets::default();
    identity::serve(&mut h, Request::Provision { seed: SEED, did, pin: "246810".into(), data: data_seed.to_vec() }, [9; 32]);
    let member = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    // THIS NODE's DEVICE (A): its MLS state kept here (from before the tree: no MLS code reads it — K8.6 6c) — its
    // signer is A's member in the account's tree.
    let signer = SigningKey::from_bytes(&[0xA5; 32]);
    let state = saved_mls_state(&[0xA5; 32], &signer.verifying_key().to_bytes(), &identity::credential(&did, &member, &signer.verifying_key().to_bytes(), &owner));
    h.set_secret(&[identity::MLS, &member[..]].concat(), &state);
    let a_seed = identity::mls_signer_seed(&state).unwrap();
    assert_eq!(a_seed, [0xA5; 32], "the signer read from the saved state");
    let a = Member::of(&a_seed);
    let b = Member::of(&[0xB2; 32]);
    // ITS PRE-TREE EPOCHS, as the identity keeps them (an MLS-era account): the LAST is what `m/` is sealed with.
    assert!(identity::keep_epoch(&mut h, &member, None, MLS_EARLIER.0, &MLS_EARLIER.1));
    assert!(identity::keep_epoch(&mut h, &member, None, MLS_LAST.0, &MLS_LAST.1));
    // Upkeep's codes, its randomness, its clock.
    for (k, v) in [(identity::UPKEEP_TAIL, TAIL), (identity::UPKEEP_BAG, BAG), (identity::UPKEEP_SEALED, SEALED), (identity::UPKEEP_PIECE, PIECE)] {
        h.set_secret(k, v);
    }
    h.set_secret(identity::UPKEEP_BLOCK, &contract_keys::code_hash(BLOCK));
    h.set_secret(identity::UPKEEP_DEVICES, &contract_keys::code_hash(DEVICES));
    h.set_secret(identity::UPKEEP_IDLOG, &contract_keys::code_hash(IDLOG));
    h.set_secret(identity::UPKEEP_WAKEUPS, &30u64.to_le_bytes());
    // (ENLISTED as a page enlists it: its inbox watch.)
    identity::serve(&mut h, Request::UpkeepWatch { inbox: [0x1B; 32], seed: [7; 32], now: 1_800_000_000 }, [9; 32]);
    // THE DEVICES LIST: A, and B (current or not).
    let mut net = Net::default();
    net.st.insert(id(IDLOG, &did), log.encode());
    let mut creds = vec![identity::credential(&did, &member, &a.id.0.to_bytes(), &owner)];
    if b_current {
        creds.push(identity::credential(&did, &[0xB1; 32], &b.id.0.to_bytes(), &owner));
    }
    net.st.insert(id(DEVICES, &craftworks_devices_contract::params(&did, &contract_keys::code_hash(IDLOG))), craftworks_devices_contract::encode(&creds));
    // THE ACCOUNT's CARD, as a page writes it once it put the devices contract: `devices` marked (`directory.putNodes`).
    put_card(&mut net, &did, &data_seed, &[("devices", "1".into())]);
    // THE CHANNEL as pages write it: A's root, both leaves.
    let (_, root) = Group::create(&did, a.clone()).unwrap();
    let data_key = SigningKey::from_bytes(&data_seed);
    let name = account_round::channel_name(&did);
    let mut o = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), &name);
    o.set_table_key(identity::table_key(&data_seed, &name, 0));
    let leaf = |m: &Member| {
        let (l, s) = m.signed_leaf();
        serde_json::json!({ "leaf": hex(&l), "sig": hex(&s) }).to_string().into_bytes()
    };
    let rows = vec![
        (format!("o/{}", craftworks_rules::members::keyop_key(&root)).into_bytes(), hex(&root).into_bytes()),
        (format!("d/{}", hex(&a.id.0.to_bytes())).into_bytes(), leaf(&a)),
        (format!("d/{}", hex(&b.id.0.to_bytes())).into_bytes(), leaf(&b)),
    ];
    let (seq, hh) = o.prepare_rows(&rows).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(data_key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    net.params.insert(o.id_bytes(), o.params.clone());
    net.st.insert(o.id_bytes(), o.state());
    World { h, member, net, did, data: data_seed, a, b, root }
}

/// The account's CARD (public, under its data key) with these rows — and its MEMBER (`beekem`), as its node writes it
/// once it reads the card without one (G2c 3c/3d.4): a card as it stands after its account's first round.
fn put_card(net: &mut Net, did: &[u8; 32], data_seed: &[u8; 32], rows: &[(&str, String)]) -> [u8; 32] {
    let mut rows = rows.to_vec();
    rows.push(("beekem", member_value(did, data_seed)));
    put_card_rows(net, data_seed, &rows)
}
/// THIS ACCOUNT's MEMBER as its card names it — the page's form (`directory.setMember` before 3c/3d.4): `{ cred, leaf }`
/// in hex, the identity's `SpaceMember` credential and the member's first leaf key.
pub(crate) fn member_value(did: &[u8; 32], data_seed: &[u8; 32]) -> String {
    let seed = identity::space_member_seed(data_seed);
    let public = SigningKey::from_bytes(&seed).verifying_key().to_bytes();
    serde_json::json!({ "cred": hex(identity::space_member_credential(did, data_seed, &public)), "leaf": hex(Member::of(&seed).leaf_key().to_bytes()) }).to_string()
}
/// The account's CARD with exactly these rows (no member unless named).
pub(crate) fn put_card_rows(net: &mut Net, data_seed: &[u8; 32], rows: &[(&str, String)]) -> [u8; 32] {
    let key = SigningKey::from_bytes(data_seed);
    let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
    o.public = true;
    let rows: Vec<(Vec<u8>, Vec<u8>)> = rows.iter().map(|(k, v)| (k.as_bytes().to_vec(), v.as_bytes().to_vec())).collect();
    let (seq, hh) = o.prepare_rows(&rows).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    net.params.insert(o.id_bytes(), o.params.clone());
    net.st.insert(o.id_bytes(), o.state());
    o.id_bytes()
}
pub(crate) fn devices_id(w: &World) -> [u8; 32] {
    id(DEVICES, &craftworks_devices_contract::params(&w.did, &contract_keys::code_hash(IDLOG)))
}
fn asked(sent: &[Io], x: &[u8; 32]) -> usize {
    sent.iter().filter(|io| matches!(io, Io::Get { id, .. } if id == x)).count()
}

// THE TESTS, a file per subject (`account_tests/`). A helper several of them use is taken in here, so each sees it.
mod tree_kept;
mod lost_channel;
mod page_steps;
mod node_alone;
mod own_files;
mod own_rekey;
mod rotation;
mod circles;
use tree_kept::{channel_with_no_operation, run};
use page_steps::{land, page_decides_account};
use node_alone::{next_wakeup, tree_from_channel, with_switch};
use own_files::{own_catalog, own_directory, own_files, own_round, own_row};
