use super::*;
use craftec_register_contract::wire::{Params, Signed};
use ed25519_dalek::{Signature, Verifier};
use std::collections::HashMap;

#[derive(Default)]
struct Map {
    s: HashMap<Vec<u8>, Vec<u8>>,
    /// Refuse every write (a full disk).
    refuse: bool,
}

impl Host for Map {
    fn get_secret(&self, key: &[u8]) -> Option<Vec<u8>> {
        self.s.get(key).cloned()
    }
    fn set_secret(&mut self, key: &[u8], value: &[u8]) -> bool {
        if self.refuse {
            return false;
        }
        self.s.insert(key.to_vec(), value.to_vec());
        true
    }
}

/// Alice and Bob share a computer; each is a member (a node key) of their own DID.
const ALICE: [u8; 32] = [7; 32];
const BOB: [u8; 32] = [8; 32];
/// A second member of Alice's DID on the same node.
const ALICE2: [u8; 32] = [9; 32];
const ALICE_DID: [u8; 32] = [0xD1; 32];
const BOB_DID: [u8; 32] = [0xD2; 32];
const ALICE_PIN: &str = "432101";
const ALICE2_PIN: &str = "432102";
const BOB_PIN: &str = "987601";
/// The app (site) that makes the members, and another app on the same node.
const APP: [u8; 32] = [0xA1; 32];
const OTHER: [u8; 32] = [0xB2; 32];
/// The accounts' data keys (every member of one account holds its account's).
const ALICE_DATA: [u8; 32] = [0xDA; 32];
const BOB_DATA: [u8; 32] = [0xDB; 32];

fn public(seed: [u8; 32]) -> [u8; 32] {
    SigningKey::from_bytes(&seed).verifying_key().to_bytes()
}

fn data_of(did: [u8; 32]) -> [u8; 32] {
    if did == BOB_DID { BOB_DATA } else { ALICE_DATA }
}

fn opened(seed: [u8; 32], did: [u8; 32]) -> Answer {
    Answer::Unlocked { public: public(seed), did, data: Some(public(data_of(did))) }
}

fn alice() -> Answer {
    opened(ALICE, ALICE_DID)
}

fn bob() -> Answer {
    opened(BOB, BOB_DID)
}

/// One-key Register params: `RG01 ‖ 0 ‖ key ‖ label`.
fn params(key: [u8; 32], label: &[u8]) -> Vec<u8> {
    [&b"RG01"[..], &[0], &key, label].concat()
}

fn provision(m: &mut Map, seed: [u8; 32], did: [u8; 32], pin: &str, app: [u8; 32]) -> Answer {
    serve(m, Request::Provision { seed, did, pin: pin.into(), data: data_of(did).to_vec() }, app)
}

/// Alice's member made from `app`, which then holds a session on it.
fn provisioned(app: [u8; 32]) -> Map {
    let mut m = Map::default();
    assert_eq!(provision(&mut m, ALICE, ALICE_DID, ALICE_PIN, app), alice());
    m
}

/// A login as the page makes it: the account picked, then its PIN.
fn pick(m: &mut Map, did: [u8; 32], pin: &str, app: [u8; 32]) -> Answer {
    serve(m, Request::ForAccount { did, ask: PinAsk::Unlock, pin: pin.into() }, app)
}

/// `pick`, the account the one the PIN is of here (Bob's own PIN Bob; any other: Alice).
fn unlock(m: &mut Map, pin: &str, app: [u8; 32]) -> Answer {
    pick(m, if pin == BOB_PIN { BOB_DID } else { ALICE_DID }, pin, app)
}

fn who(m: &mut Map, app: [u8; 32]) -> Answer {
    serve(m, Request::Who, app)
}

fn lock(m: &mut Map, app: [u8; 32]) -> Answer {
    serve(m, Request::Lock, app)
}

fn sign(m: &mut Map, app: [u8; 32], p: &[u8], seq: u64, v: [u8; 32]) -> Answer {
    serve(m, Request::Sign { params: p.to_vec(), seq, value_hash: v, space: None, table: None }, app)
}


/// The page's answer bytes (a request that is not a grant is always answered at once).
fn now(o: Out) -> Vec<u8> {
    match o {
        Out::Answer(a) => a,
        Out::Ask(p) => panic!("asked the person: {p:?}"),
    }
}

/// Table `table` of an account, under its data key.
fn table(data: [u8; 32], table: &str) -> Vec<u8> {
    params(public(data), &[&TABLE[..], table.as_bytes()].concat())
}

/// Ask for a grant, and answer the node's prompt with `choice`: the page's answer.
fn ask(m: &mut Map, app: [u8; 32], t: &str, choice: &str) -> Answer {
    asks(m, app, &[t], choice)
}

fn asks(m: &mut Map, app: [u8; 32], ts: &[&str], choice: &str) -> Answer {
    let t = ts.join(" ");
    match serve_bytes(m, &encode_request(77, &Request::Grant { tables: ts.iter().map(|t| t.to_string()).collect() }), Some(app)) {
        Out::Answer(a) => decode_answer(&a).unwrap().1,
        Out::Ask(p) => {
            for one in t.split(' ') {
                assert!(p.message.contains(one), "the prompt names {one}: {}", p.message);
            }
            assert_eq!(p.choices, [ALLOW, DENY]);
            let (id, answer) = decode_answer(&serve_answer(m, p.id, p.choices_bytes(choice)).unwrap()).unwrap();
            assert_eq!(id, 77, "the page that asked is answered, under its own id");
            answer
        }
    }
}

impl Prompt {
    fn choices_bytes<'a>(&self, c: &'a str) -> &'a [u8] {
        c.as_bytes()
    }
}

#[test]
fn the_gate_answers_only_a_web_app_the_node_names() {
    let mut m = provisioned(APP);
    // No origin (the node cannot say who asks), or another delegate: refused before anything is read or done.
    let out = serve_bytes(&mut m, &encode_request(9, &Request::Who), None);
    assert_eq!(decode_answer(&now(out)), Some((9, Answer::Refused(Why::NotAttested))));
    let out = serve_bytes(&mut m, &encode_request(10, &Request::Grants), None);
    assert_eq!(decode_answer(&now(out)), Some((10, Answer::Refused(Why::NotAttested))));
    // The same request from the app the node names is served.
    let out = serve_bytes(&mut m, &encode_request(11, &Request::Who), Some(APP));
    assert_eq!(decode_answer(&now(out)), Some((11, alice())));
    // Garbage is refused, never a panic.
    for junk in [&b""[..], b"ID01", b"ID01\xff\xff\xff\xff\xff", b"SG02whatever"] {
        assert_eq!(decode_answer(&now(serve_bytes(&mut m, junk, Some(APP)))), Some((0, Answer::Refused(Why::Unreadable))));
    }
}

#[test]
fn same_node_same_pin_opens_the_same_member_another_pin_another_person() {
    let mut m = provisioned(APP);
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, APP), bob());
    assert_eq!(who(&mut m, APP), bob(), "the session is Bob's now");
    assert_eq!(lock(&mut m, APP), Answer::LoggedOut);
    assert_eq!(who(&mut m, APP), Answer::Refused(Why::NoSession));
    for _ in 0..2 {
        assert_eq!(unlock(&mut m, ALICE_PIN, APP), alice());
        assert_eq!(who(&mut m, APP), alice());
        assert_eq!(unlock(&mut m, BOB_PIN, APP), bob());
        assert_eq!(who(&mut m, APP), bob());
    }
    // The session is the app's on this node: every later ask is still Bob until he logs out. Another app has none.
    assert_eq!(who(&mut m, APP), bob());
    assert_eq!(who(&mut m, OTHER), Answer::Refused(Why::NoSession));
}

/// A PIN SET ANEW with the account's words cancels the one before (12-24: it is set anew because someone may know the
/// old one): the old PIN is a wrong PIN, and no site stays logged in by it. CONTROL: the site that set it is, as the new
/// member; another account here keeps its PIN and session. (Before: both PINs opened the account, each its member.)
#[test]
fn the_words_with_a_new_pin_cancel_the_old_one_and_its_sessions() {
    let mut m = provisioned(APP);
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, [0xC3; 32]), bob());
    assert_eq!(provision(&mut m, ALICE2, ALICE_DID, ALICE2_PIN, APP), opened(ALICE2, ALICE_DID));
    assert_eq!(who(&mut m, OTHER), Answer::Refused(Why::NoSession), "logged in with the old PIN: out");
    assert_eq!(who(&mut m, APP), opened(ALICE2, ALICE_DID));
    assert_eq!(who(&mut m, [0xC3; 32]), bob());
    assert_eq!(unlock(&mut m, ALICE_PIN, APP), Answer::WrongPin { tries_left: MAX_TRIES - 1 });
    assert_eq!(unlock(&mut m, ALICE2_PIN, APP), opened(ALICE2, ALICE_DID));
    assert_eq!(unlock(&mut m, BOB_PIN, APP), bob());
}

/// THE MEMBER ON THE WORDS (`MemberByWords`): handed to its home for the account's data key alone — then the same member
/// given another PIN is the same member, its old PIN cancelled (what a page does in an earlier build).
#[test]
fn the_account_s_member_is_handed_on_its_words_to_its_home_only() {
    let mut m = provisioned(APP);
    provision(&mut m, BOB, BOB_DID, BOB_PIN, APP);
    let ask = |m: &mut Map, did, data: &[u8], app| serve(m, Request::MemberByWords { did, data: data.to_vec() }, app);
    assert_eq!(ask(&mut m, ALICE_DID, &ALICE_DATA, APP), Answer::Handed { seed: ALICE, did: ALICE_DID, data: Some(ALICE_DATA) });
    assert_eq!(ask(&mut m, ALICE_DID, &ALICE_DATA, OTHER), Answer::Refused(Why::NotHome));
    for (did, data) in [(ALICE_DID, &BOB_DATA[..]), (ALICE_DID, &[][..]), (ALICE_DID, &[1; 20][..]), ([0xD9; 32], &ALICE_DATA[..])] {
        assert_eq!(ask(&mut m, did, data, APP), Answer::Refused(Why::NotTheAccount));
    }
    assert_eq!(provision(&mut m, ALICE, ALICE_DID, "777777", APP), alice());
    assert_eq!(pick(&mut m, ALICE_DID, "777777", APP), alice());
    assert!(matches!(pick(&mut m, ALICE_DID, ALICE_PIN, APP), Answer::WrongPin { .. }));
}

/// THE ACCOUNT PICKED (12-24): Alice picked, Bob's PIN opens nothing and counts against HER — Bob's session never opened,
/// one that is open left as it was; Alice's own opens her.
#[test]
fn a_pin_of_another_account_is_a_wrong_pin_for_the_one_picked() {
    let mut m = provisioned(APP);
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, APP), bob());
    assert_eq!(serve(&mut m, Request::Lock, APP), Answer::LoggedOut);
    // THE SAME ANSWER as a PIN nobody has, at every try: nothing tells them apart.
    let mut n = Map { s: m.s.clone(), refuse: false };
    for _ in 0..=MAX_TRIES {
        assert_eq!(pick(&mut m, ALICE_DID, BOB_PIN, APP), pick(&mut n, ALICE_DID, "000000", APP));
        assert_eq!(m.s, n.s, "nor does anything the node keeps");
    }
    assert_eq!(who(&mut m, APP), Answer::Refused(Why::NoSession), "nobody logged in");
    assert_eq!(pick(&mut m, ALICE_DID, ALICE_PIN, APP), Answer::Locked, "guesses at Alice with Bob's PIN lock like any");
    assert_eq!(pick(&mut m, BOB_DID, BOB_PIN, APP), bob(), "Bob is not locked out by them");
    let mut m = provisioned(APP);
    provision(&mut m, BOB, BOB_DID, BOB_PIN, OTHER);
    assert!(matches!(pick(&mut m, ALICE_DID, BOB_PIN, APP), Answer::WrongPin { .. }));
    assert_eq!(who(&mut m, APP), alice(), "the session there was stays");
    assert_eq!(pick(&mut m, ALICE_DID, ALICE_PIN, APP), alice());
}

/// TWO ACCOUNTS, ONE PIN (owner 12-24): Bob takes the PIN Alice has and is told nothing; each opens its own, through the
/// handover to the next build too. Naming no account, the PIN opens neither and says nothing.
#[test]
fn two_accounts_here_may_have_one_pin_and_each_opens_its_own() {
    let mut m = provisioned(APP);
    let mut free = provisioned(APP);
    assert_eq!(provision(&mut m, BOB, BOB_DID, ALICE_PIN, APP), provision(&mut free, BOB, BOB_DID, BOB_PIN, APP), "answered as a PIN nobody has");
    for _ in 0..2 {
        assert_eq!(pick(&mut m, ALICE_DID, ALICE_PIN, APP), alice());
        assert_eq!(pick(&mut m, BOB_DID, ALICE_PIN, APP), bob());
    }
    let ask = |m: &mut Map, did, ask| serve(m, Request::ForAccount { did, ask, pin: ALICE_PIN.into() }, APP);
    assert_eq!(ask(&mut m, ALICE_DID, PinAsk::Handover), Answer::Handed { seed: ALICE, did: ALICE_DID, data: Some(ALICE_DATA) });
    assert_eq!(ask(&mut m, BOB_DID, PinAsk::Handover), Answer::Handed { seed: BOB, did: BOB_DID, data: Some(BOB_DATA) });
    assert!(matches!(ask(&mut m, BOB_DID, PinAsk::HandoverKeys), Answer::HandedKeys { .. }));
    assert!(matches!(ask(&mut m, BOB_DID, PinAsk::HandoverSpaces), Answer::HandedSpaces { .. }));
    assert!(matches!(ask(&mut m, BOB_DID, PinAsk::HandoverNames), Answer::HandedNames { .. }));
    // NAMING NOBODY: the same answer for a PIN both have and one nobody has; no try counted.
    let before = m.s.clone();
    for pin in [ALICE_PIN, "000000"] {
        for a in [PinAsk::Unlock, PinAsk::Handover] {
            assert_eq!(serve(&mut m, a.unnamed(pin.into()), APP), Answer::Refused(Why::NameTheAccount));
        }
    }
    assert_eq!(m.s, before);
    // Bob's PIN changed (his member's own key): Alice's, the same until then, still opens her; the old one not him.
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, APP), bob());
    assert_eq!(pick(&mut m, ALICE_DID, ALICE_PIN, APP), alice());
    assert!(matches!(pick(&mut m, BOB_DID, ALICE_PIN, APP), Answer::WrongPin { .. }));
    // Bob forgotten: Alice still opens.
    assert_eq!(provision(&mut m, BOB, BOB_DID, ALICE_PIN, APP), bob());
    assert_eq!(serve(&mut m, Request::Forget, APP), Answer::LoggedOut);
    assert_eq!(pick(&mut m, ALICE_DID, ALICE_PIN, APP), alice());
    assert_eq!(provision(&mut Map::default(), BOB, BOB_DID, "1234", APP), Answer::Refused(Why::BadPin));
}

/// NO GUESSING ON (12-24: one count for the node, a right PIN taking a try back — an account of one's own bought a guess
/// at another's with each login, for ever): Bob's logins between his guesses at Alice change nothing of her count, and he
/// cannot make a member under her name to take her tries back. CONTROL: her own right PIN takes one back.
#[test]
fn a_member_s_own_pin_buys_no_guess_at_another_account() {
    let mut m = provisioned(APP);
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, APP), bob());
    for left in (1..MAX_TRIES).rev() {
        assert_eq!(pick(&mut m, ALICE_DID, "000000", APP), Answer::WrongPin { tries_left: left });
        assert_eq!(pick(&mut m, BOB_DID, BOB_PIN, APP), bob());
        let fake = |data: Vec<u8>| Request::Provision { seed: [0x31; 32], did: ALICE_DID, pin: "555555".into(), data };
        assert_eq!(serve(&mut m, fake([0xEE; 32].to_vec()), APP), Answer::Refused(Why::NotTheAccount));
        assert_eq!(serve(&mut m, fake(vec![]), APP), Answer::Refused(Why::NotTheAccount));
    }
    assert_eq!(pick(&mut m, ALICE_DID, "000000", APP), Answer::Locked);
    let mut m = provisioned(APP);
    assert_eq!(pick(&mut m, ALICE_DID, "000000", APP), Answer::WrongPin { tries_left: MAX_TRIES - 1 });
    assert_eq!(pick(&mut m, ALICE_DID, ALICE_PIN, APP), alice());
    assert_eq!(pick(&mut m, ALICE_DID, "000000", APP), Answer::WrongPin { tries_left: MAX_TRIES - 1 });
}

#[test]
fn five_wrong_pins_lock_the_account_until_its_words_reopen_it() {
    let mut m = provisioned(APP);
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, APP), bob());
    for left in (1..MAX_TRIES).rev() {
        assert_eq!(unlock(&mut m, "000000", APP), Answer::WrongPin { tries_left: left });
    }
    assert_eq!(unlock(&mut m, "000000", APP), Answer::Locked);
    assert_eq!(unlock(&mut m, ALICE_PIN, APP), Answer::Locked);
    assert_eq!(unlock(&mut m, BOB_PIN, APP), bob(), "another account's PIN still opens it");
    // Someone without Alice's words: no member of her account.
    let fresh = [0x31; 32];
    assert_eq!(serve(&mut m, Request::Provision { seed: fresh, did: ALICE_DID, pin: "555555".into(), data: [0xEE; 32].to_vec() }, APP), Answer::Refused(Why::NotTheAccount));
    assert_eq!(unlock(&mut m, ALICE_PIN, APP), Answer::Locked);
    // Alice's WORDS (her account's data key): a new member of her account, all its tries back.
    assert_eq!(provision(&mut m, fresh, ALICE_DID, "555555", APP), opened(fresh, ALICE_DID));
    assert_eq!(unlock(&mut m, "000000", APP), Answer::WrongPin { tries_left: MAX_TRIES - 1 });
    assert_eq!(unlock(&mut m, "555555", APP), opened(fresh, ALICE_DID));
    // A handover's own key again still sets a member's PIN anew.
    assert_eq!(provision(&mut m, ALICE, ALICE_DID, "777777", OTHER), alice());
    assert_eq!(provision(&mut m, ALICE, BOB_DID, "666666", APP), Answer::Refused(Why::OtherDid));
}

#[test]
fn a_wrong_pin_that_cannot_be_counted_is_not_answered() {
    let mut m = provisioned(APP);
    m.refuse = true;
    assert_eq!(unlock(&mut m, "000000", APP), Answer::Refused(Why::NotSaved));
}

/// A NEW BUILD holding no member yet: an unknown PIN is not counted (nothing here to guess; the page moves the member in
/// from the earlier build next) — so a slow update never locks anyone out. Control: once a member is here, it counts.
#[test]
fn a_pin_is_not_counted_before_this_build_holds_a_member() {
    let mut m = Map::default();
    for _ in 0..(MAX_TRIES + 2) {
        assert_eq!(unlock(&mut m, ALICE_PIN, APP), Answer::WrongPin { tries_left: MAX_TRIES });
    }
    let mut m = provisioned(APP);
    assert_eq!(unlock(&mut m, "000000", APP), Answer::WrongPin { tries_left: MAX_TRIES - 1 });
}

#[test]
fn the_signature_verifies_as_a_register_record_of_the_data_key() {
    let mut m = provisioned(APP);
    assert_eq!(ask(&mut m, APP, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    let p = table(ALICE_DATA, "notes");
    let v = [3; 32];
    let Answer::Signed { sig } = sign(&mut m, APP, &p, 1, v) else { panic!("not signed") };
    let parsed = Params::parse(&p).unwrap();
    let Authority::One(k) = parsed.authority.clone() else { unreachable!() };
    let sig = Signature::from_bytes(&sig.try_into().unwrap());
    assert!(k.verify(&parsed.signed_message(false, 1, &v), &sig).is_ok());
    let signed = Signed { terminal: false, seq: 1, value_hash: v, bitmap: 0, sigs: vec![sig.to_bytes()] };
    assert!(signed.verify(&parsed));
    assert!(!Signed { seq: 2, ..signed }.verify(&parsed));
}

/// BLINDED NAMES: a tail labelled by its blinded name signs only with the name it stands for (under the table's key),
/// and only with that name's grant; no name, or another, is refused. Control: the plain label still signs.
#[test]
fn a_blinded_label_signs_only_with_its_name_and_grant() {
    let mut m = provisioned(APP);
    assert_eq!(ask(&mut m, APP, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    let blind = blind_name(&table_key(&ALICE_DATA, "notes", 0), "notes");
    assert!(blind.starts_with('~') && blind.len() == 31);
    let p = table(ALICE_DATA, &blind);
    let signed = |m: &mut Map, name: Option<&str>, seq| serve(m, Request::Sign { params: p.clone(), seq, value_hash: [seq as u8; 32], space: None, table: name.map(String::from) }, APP);
    assert!(matches!(signed(&mut m, Some("notes"), 1), Answer::Signed { .. }));
    assert_eq!(signed(&mut m, None, 2), Answer::Refused(Why::NotATable));
    assert_eq!(signed(&mut m, Some("pins"), 2), Answer::Refused(Why::NotATable));
    // Another table's blinded label, named rightly, needs ITS grant.
    let pins = table(ALICE_DATA, &blind_name(&table_key(&ALICE_DATA, "pins", 0), "pins"));
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    let got = serve(&mut m, Request::Sign { params: pins, seq: 1, value_hash: [1; 32], space: None, table: Some("pins".into()) }, OTHER);
    assert!(matches!(got, Answer::Refused(Why::NotGranted { .. })), "{got:?}");
    // Control: the plain label.
    assert!(matches!(sign(&mut m, APP, &table(ALICE_DATA, "notes"), 1, [1; 32]), Answer::Signed { .. }));
}

#[test]
fn a_site_writes_a_table_only_with_the_persons_grant() {
    let mut m = provisioned(APP);
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    let notes = table(ALICE_DATA, "notes");
    // Nothing is signed for a table the site was never allowed.
    assert_eq!(sign(&mut m, OTHER, &notes, 1, [1; 32]), Answer::Refused(Why::NotGranted { table: "notes".into() }));
    // The person says no: still nothing.
    assert_eq!(ask(&mut m, OTHER, "notes", DENY), Answer::Refused(Why::Denied));
    assert_eq!(sign(&mut m, OTHER, &notes, 1, [1; 32]), Answer::Refused(Why::NotGranted { table: "notes".into() }));
    // The person allows: signed; and asking again is answered at once, no prompt.
    assert_eq!(ask(&mut m, OTHER, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    assert!(matches!(sign(&mut m, OTHER, &notes, 1, [1; 32]), Answer::Signed { .. }));
    let again = serve_bytes(&mut m, &encode_request(5, &Request::Grant { tables: vec!["notes".into()] }), Some(OTHER));
    assert!(matches!(again, Out::Answer(_)), "an existing grant needs no prompt");
    // A grant is for one table.
    assert_eq!(sign(&mut m, OTHER, &table(ALICE_DATA, "pins"), 2, [1; 32]), Answer::Refused(Why::NotGranted { table: "pins".into() }));
    // The home (the site the member was made with) is granted without a prompt, and writes the same table.
    let home = serve_bytes(&mut m, &encode_request(6, &Request::Grant { tables: vec!["notes".into()] }), Some(APP));
    assert!(matches!(home, Out::Answer(_)), "the home is not prompted");
    assert!(matches!(sign(&mut m, APP, &notes, 2, [2; 32]), Answer::Signed { .. }));
    // A prompt nobody waits on is ignored; a bad name is refused without one.
    assert_eq!(serve_answer(&mut m, 999, ALLOW.as_bytes()), None);
    assert_eq!(ask(&mut m, OTHER, "Bad Name!", ALLOW), Answer::Refused(Why::BadTable));
}

#[test]
fn grants_are_per_person_and_the_home_lists_and_revokes_them() {
    let mut m = provisioned(APP);
    assert_eq!(ask(&mut m, APP, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(ask(&mut m, OTHER, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    // Bob on the same node has none of Alice's grants.
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, APP), bob());
    assert_eq!(sign(&mut m, APP, &table(BOB_DATA, "notes"), 1, [1; 32]), Answer::Refused(Why::NotGranted { table: "notes".into() }));
    assert_eq!(serve(&mut m, Request::Grants, APP), Answer::Grants { list: vec![] });
    // Alice's home lists all of hers; another site sees only its own.
    assert_eq!(unlock(&mut m, ALICE_PIN, APP), alice());
    assert_eq!(serve(&mut m, Request::Grants, APP), Answer::Grants { list: vec![(APP, "notes".into()), (OTHER, "notes".into())] });
    assert_eq!(serve(&mut m, Request::Grants, OTHER), Answer::Grants { list: vec![(OTHER, "notes".into())] });
    // Another site may not revoke the home's grant; the home revokes any.
    assert_eq!(serve(&mut m, Request::Revoke { app: APP, table: "notes".into() }, OTHER), Answer::Refused(Why::NotHome));
    assert_eq!(serve(&mut m, Request::Revoke { app: OTHER, table: "notes".into() }, APP), Answer::Revoked);
    assert_eq!(sign(&mut m, OTHER, &table(ALICE_DATA, "notes"), 1, [1; 32]), Answer::Refused(Why::NotGranted { table: "notes".into() }));
    assert_eq!(serve(&mut m, Request::Grants, APP), Answer::Grants { list: vec![(APP, "notes".into())] });
}

#[test]
fn only_the_members_own_feed_or_the_accounts_data_key_signs_and_only_a_table() {
    let mut m = provisioned(APP);
    assert_eq!(ask(&mut m, APP, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    // The member's own key signs its own FEED of a table: a signature that verifies under that key.
    let own = params(public(ALICE), b"t/notes");
    let Answer::Signed { sig } = sign(&mut m, APP, &own, 1, [1; 32]) else { panic!("its own feed is signed") };
    let vk = ed25519_dalek::VerifyingKey::from_bytes(&public(ALICE)).unwrap();
    let msg = Params::parse(&own).unwrap().signed_message(false, 1, &[1; 32]);
    assert!(vk.verify(&msg, &Signature::from_slice(&sig).unwrap()).is_ok());
    // Its own key, but not a table label.
    assert_eq!(sign(&mut m, APP, &params(public(ALICE), b"head"), 1, [1; 32]), Answer::Refused(Why::NotATable));
    // Anyone else's key signs nothing.
    assert_eq!(sign(&mut m, APP, &table([3; 32], "notes"), 1, [1; 32]), Answer::Refused(Why::NotThisKey));
    assert_eq!(sign(&mut m, APP, b"nonsense", 1, [1; 32]), Answer::Refused(Why::BadParams));
    // The data key, but not a table label.
    assert_eq!(sign(&mut m, APP, &params(public(ALICE_DATA), b"head"), 1, [1; 32]), Answer::Refused(Why::NotATable));
    let mut ks = [public(ALICE_DATA), public([3; 32])];
    ks.sort();
    let quorum = [&b"RG01"[..], &[1, 1, 2], &ks[0], &ks[1], b"t/notes"].concat();
    assert_eq!(sign(&mut m, APP, &quorum, 1, [1; 32]), Answer::Refused(Why::NotThisKey));
    // A member given no data key signs nothing.
    let mut n = Map::default();
    let r = serve(&mut n, Request::Provision { seed: BOB, did: BOB_DID, pin: BOB_PIN.into(), data: vec![] }, APP);
    assert!(matches!(r, Answer::Unlocked { data: None, .. }));
    assert_eq!(sign(&mut n, APP, &table(BOB_DATA, "notes"), 1, [1; 32]), Answer::Refused(Why::NoDataKey));
}

#[test]
fn never_two_values_at_one_seq_never_backwards_a_reask_is_answered_the_same() {
    let mut m = provisioned(APP);
    assert_eq!(ask(&mut m, APP, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    assert_eq!(ask(&mut m, APP, "other", ALLOW), Answer::Granted { tables: vec!["other".into()] });
    let p = table(ALICE_DATA, "notes");
    let first = sign(&mut m, APP, &p, 5, [1; 32]);
    assert!(matches!(first, Answer::Signed { .. }));
    assert_eq!(sign(&mut m, APP, &p, 5, [1; 32]), first, "identical re-ask");
    assert_eq!(sign(&mut m, APP, &p, 5, [2; 32]), Answer::Refused(Why::WouldFork { last_seq: 5 }));
    assert_eq!(sign(&mut m, APP, &p, 4, [9; 32]), Answer::Refused(Why::WouldFork { last_seq: 5 }));
    assert!(matches!(sign(&mut m, APP, &p, 6, [2; 32]), Answer::Signed { .. }));
    assert!(matches!(sign(&mut m, APP, &table(ALICE_DATA, "other"), 1, [2; 32]), Answer::Signed { .. }));
    // A corrupt guard signs nothing.
    m.s.insert([GUARD, &Params::parse(&table(ALICE_DATA, "other")).unwrap().hash[..]].concat(), vec![1, 2, 3]);
    assert!(matches!(sign(&mut m, APP, &table(ALICE_DATA, "other"), 2, [1; 32]), Answer::Refused(Why::WouldFork { .. })));
}

#[test]
fn nothing_is_signed_unless_the_guard_was_saved() {
    let mut m = provisioned(APP);
    assert_eq!(ask(&mut m, APP, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    m.refuse = true;
    let p = table(ALICE_DATA, "notes");
    assert_eq!(sign(&mut m, APP, &p, 1, [1; 32]), Answer::Refused(Why::NotSaved));
    m.refuse = false;
    assert!(matches!(sign(&mut m, APP, &p, 1, [2; 32]), Answer::Signed { .. }));
}
#[test]
fn every_node_of_an_account_signs_its_data_with_the_one_data_key() {
    let mut m = provisioned(APP);
    assert_eq!(ask(&mut m, APP, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    let notes = table(ALICE_DATA, "notes");
    assert!(matches!(sign(&mut m, APP, &notes, 1, [1; 32]), Answer::Signed { .. }));
    // A second member of the account (another node's, here on one node) signs the next write of the same table.
    assert_eq!(provision(&mut m, ALICE2, ALICE_DID, ALICE2_PIN, APP), opened(ALICE2, ALICE_DID));
    assert_eq!(ask(&mut m, APP, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    assert!(matches!(sign(&mut m, APP, &notes, 2, [2; 32]), Answer::Signed { .. }));
    let r = serve(&mut m, Request::Provision { seed: [4; 32], did: BOB_DID, pin: "888888".into(), data: vec![1; 20] }, APP);
    assert_eq!(r, Answer::Refused(Why::BadDataKey));
    // A key file brings no data key, and does not erase the one held.
    let r = serve(&mut m, Request::Provision { seed: ALICE, did: ALICE_DID, pin: "777777".into(), data: vec![] }, APP);
    assert_eq!(r, alice());
}

#[test]
fn a_member_is_handed_to_the_next_version_on_its_pin_to_its_home_only() {
    const DATA: [u8; 32] = ALICE_DATA;
    let mut old = Map::default();
    let r = serve(&mut old, Request::Provision { seed: ALICE, did: ALICE_DID, pin: ALICE_PIN.into(), data: DATA.to_vec() }, APP);
    assert!(matches!(r, Answer::Unlocked { .. }));
    assert_eq!(provision(&mut old, BOB, BOB_DID, BOB_PIN, APP), bob());
    // Another app, even with the right PIN, gets nothing: it never held this member.
    let from_other = serve(&mut old, Request::ForAccount { did: ALICE_DID, ask: PinAsk::Handover, pin: ALICE_PIN.into() }, OTHER);
    assert_eq!(from_other, Answer::Refused(Why::NotHome));
    // A wrong PIN is a counted try, like an unlock.
    let wrong = serve(&mut old, Request::ForAccount { did: ALICE_DID, ask: PinAsk::Handover, pin: "000000".into() }, APP);
    assert_eq!(wrong, Answer::WrongPin { tries_left: MAX_TRIES - 1 });
    // The right PIN, from the home: exactly that member, and nobody else's.
    let handed = serve(&mut old, Request::ForAccount { did: ALICE_DID, ask: PinAsk::Handover, pin: ALICE_PIN.into() }, APP);
    assert_eq!(handed, Answer::Handed { seed: ALICE, did: ALICE_DID, data: Some(DATA) });
    // The next version takes it in with a Provision: the same member, the same PIN, the same data key.
    let Answer::Handed { seed, did, data } = handed else { unreachable!() };
    let mut new = Map::default();
    let r = serve(&mut new, Request::Provision { seed, did, pin: ALICE_PIN.into(), data: data.unwrap().to_vec() }, APP);
    assert_eq!(r, Answer::Unlocked { public: public(ALICE), did: ALICE_DID, data: Some(public(DATA)) });
    assert_eq!(unlock(&mut new, BOB_PIN, APP), Answer::WrongPin { tries_left: MAX_TRIES }, "Bob was not carried: nothing here to guess");
    let _ = DATA;
}

#[test]
fn one_prompt_for_every_table_an_app_uses_and_later_only_for_a_new_one() {
    let mut m = provisioned(APP);
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    // One prompt names both.
    let out = serve_bytes(&mut m, &encode_request(8, &Request::Grant { tables: vec!["notes".into(), "pins".into()] }), Some(OTHER));
    let Out::Ask(p) = out else { panic!("expected one prompt") };
    assert!(p.message.contains("“notes” and “pins”"), "{}", p.message);
    let (_, a) = decode_answer(&serve_answer(&mut m, p.id, ALLOW.as_bytes()).unwrap()).unwrap();
    assert_eq!(a, Answer::Granted { tables: vec!["notes".into(), "pins".into()] });
    assert!(matches!(sign(&mut m, OTHER, &table(ALICE_DATA, "notes"), 1, [1; 32]), Answer::Signed { .. }));
    assert!(matches!(sign(&mut m, OTHER, &table(ALICE_DATA, "pins"), 1, [1; 32]), Answer::Signed { .. }));
    // The same list again: no prompt. A new table: a prompt for it alone.
    assert!(matches!(serve_bytes(&mut m, &encode_request(9, &Request::Grant { tables: vec!["notes".into(), "pins".into()] }), Some(OTHER)), Out::Answer(_)));
    let out = serve_bytes(&mut m, &encode_request(10, &Request::Grant { tables: vec!["notes".into(), "labels".into()] }), Some(OTHER));
    let Out::Ask(p) = out else { panic!("expected a prompt for the new table") };
    assert!(p.message.contains("“labels”") && !p.message.contains("notes"), "{}", p.message);
    // A list that is empty or too long, or a bad name in it, is refused without a prompt.
    assert_eq!(asks(&mut m, OTHER, &[], ALLOW), Answer::Refused(Why::BadTable));
    assert_eq!(asks(&mut m, OTHER, &["ok", "Bad!"], ALLOW), Answer::Refused(Why::BadTable));
    // Up to MAX_GRANT tables in one grant (an app's `uses`: 17 once the `keep` table joined); one more is refused.
    let names: Vec<String> = (0..=crate::MAX_GRANT).map(|i| format!("t{i}")).collect();
    let most: Vec<&str> = names[..crate::MAX_GRANT].iter().map(String::as_str).collect();
    assert!(matches!(asks(&mut m, OTHER, &most, ALLOW), Answer::Granted { .. }), "{:?}", asks(&mut m, OTHER, &most, ALLOW));
    let over: Vec<&str> = names.iter().map(String::as_str).collect();
    assert_eq!(asks(&mut m, OTHER, &over, ALLOW), Answer::Refused(Why::BadTable));
}

#[test]
fn the_catalog_is_written_by_the_home_site_or_a_site_allowed_some_table() {
    let mut m = provisioned(APP);
    // The home site: no grant asked.
    assert!(matches!(sign(&mut m, APP, &table(ALICE_DATA, CATALOG), 1, [1; 32]), Answer::Signed { .. }));
    // Another site: not until the person allows it some table.
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(sign(&mut m, OTHER, &table(ALICE_DATA, CATALOG), 2, [2; 32]), Answer::Refused(Why::NotGranted { table: CATALOG.into() }));
    assert_eq!(ask(&mut m, OTHER, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    assert!(matches!(sign(&mut m, OTHER, &table(ALICE_DATA, CATALOG), 2, [2; 32]), Answer::Signed { .. }));
}

#[test]
fn a_table_key_is_given_to_the_home_site_and_to_a_site_only_once_granted() {
    let mut m = provisioned(APP);
    let key = |m: &mut Map, app, t: &str, gen| serve(m, Request::TableKey { table: t.into(), gen }, app);
    let Answer::TableKey { key: home } = key(&mut m, APP, "notes", 0) else { panic!("the home site holds its tables") };
    assert_eq!(home, table_key(&ALICE_DATA, "notes", 0), "derived from the data key");
    assert_ne!(home, table_key(&ALICE_DATA, "pins", 0), "each table its own");
    assert_ne!(home, table_key(&ALICE_DATA, "notes", 1), "each generation its own");
    // Another site: nothing until the person allows it that table; then the same key.
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(key(&mut m, OTHER, "notes", 0), Answer::Refused(Why::NotGranted { table: "notes".into() }));
    assert_eq!(ask(&mut m, OTHER, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    assert_eq!(key(&mut m, OTHER, "notes", 0), Answer::TableKey { key: home });
    assert_eq!(key(&mut m, OTHER, "pins", 0), Answer::Refused(Why::NotGranted { table: "pins".into() }), "only what was granted");
    assert_eq!(key(&mut m, OTHER, "Bad!", 0), Answer::Refused(Why::BadTable));
}

#[test]
fn the_vault_keeps_mls_state_for_the_home_site_and_gives_epoch_table_keys_to_granted_sites() {
    let mut m = provisioned(APP);
    let at = |m: &mut Map, app, t: &str, epoch| serve(m, Request::TableKeyAt { table: t.into(), epoch, space: None }, app);
    assert_eq!(at(&mut m, APP, "notes", None), Answer::Refused(Why::NoEpoch), "nothing before the group exists");
    assert_eq!(serve(&mut m, Request::MlsLoad { space: None }, APP), Answer::MlsState { state: None });
    assert_eq!(serve(&mut m, Request::MlsSave { space: None, state: b"s1".to_vec(), epoch: 1, secret: [1; 32] }, APP), Answer::MlsSaved);
    assert_eq!(serve(&mut m, Request::MlsSave { space: None, state: b"s2".to_vec(), epoch: 2, secret: [2; 32] }, APP), Answer::MlsSaved);
    assert_eq!(serve(&mut m, Request::MlsLoad { space: None }, APP), Answer::MlsState { state: Some(b"s2".to_vec()) });
    // (The state saved, its epochs HELD: none written with until the node names one — `write_epoch`.)
    assert_eq!(at(&mut m, APP, "notes", None), Answer::Refused(Why::NoEpoch), "saved: none to write with yet");
    assert!(write_epoch(&mut m, &public(ALICE), None, Some(2)));
    // The one written with by default; an older one by name (blocks sealed then).
    assert_eq!(at(&mut m, APP, "notes", None), Answer::TableKeyAt { epoch: 2, key: epoch_table_key(&[2; 32], "notes") });
    assert_eq!(at(&mut m, APP, "notes", Some(1)), Answer::TableKeyAt { epoch: 1, key: epoch_table_key(&[1; 32], "notes") });
    assert_eq!(at(&mut m, APP, "notes", Some(7)), Answer::Refused(Why::NoEpoch));
    // An earlier epoch recovered from escrow: kept, readable by its number, the newest unchanged.
    assert_eq!(serve(&mut m, Request::EpochKeep { space: None, epoch: 0, secret: [9; 32] }, APP), Answer::MlsSaved);
    assert_eq!(at(&mut m, APP, "notes", Some(0)), Answer::TableKeyAt { epoch: 0, key: epoch_table_key(&[9; 32], "notes") });
    assert_eq!(at(&mut m, APP, "notes", None), Answer::TableKeyAt { epoch: 2, key: epoch_table_key(&[2; 32], "notes") });
    // Another site: no state at all, and table keys only for what it was granted.
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(serve(&mut m, Request::MlsLoad { space: None }, OTHER), Answer::Refused(Why::NotHome));
    assert_eq!(serve(&mut m, Request::MlsSave { space: None, state: vec![], epoch: 3, secret: [3; 32] }, OTHER), Answer::Refused(Why::NotHome));
    assert_eq!(serve(&mut m, Request::EpochKeep { space: None, epoch: 3, secret: [3; 32] }, OTHER), Answer::Refused(Why::NotHome));
    assert_eq!(at(&mut m, OTHER, "notes", None), Answer::Refused(Why::NotGranted { table: "notes".into() }));
    assert_eq!(ask(&mut m, OTHER, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    assert_eq!(at(&mut m, OTHER, "notes", None), Answer::TableKeyAt { epoch: 2, key: epoch_table_key(&[2; 32], "notes") });
}

#[test]
fn a_removed_node_forgets_its_member_and_every_key_it_held() {
    let mut m = provisioned(APP);
    let at = |m: &mut Map, app, epoch| serve(m, Request::TableKeyAt { table: "notes".into(), epoch, space: None }, app);
    assert_eq!(serve(&mut m, Request::MlsSave { space: None, state: b"s".to_vec(), epoch: 2, secret: [2; 32] }, APP), Answer::MlsSaved);
    assert_eq!(serve(&mut m, Request::EpochKeep { space: None, epoch: 0, secret: [9; 32] }, APP), Answer::MlsSaved);
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(ask(&mut m, OTHER, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    // Bob on the same node, as a control: untouched.
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, APP), bob());
    assert_eq!(unlock(&mut m, ALICE_PIN, APP), alice());
    // Only the home site forgets.
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(serve(&mut m, Request::Forget, OTHER), Answer::Refused(Why::NotHome));
    assert!(matches!(at(&mut m, APP, Some(0)), Answer::TableKeyAt { .. }), "control: the keys are there before");
    assert_eq!(serve(&mut m, Request::Forget, APP), Answer::LoggedOut);
    // Gone: its PIN opens nothing, no session anywhere, no state, no epoch, no grant.
    assert!(matches!(unlock(&mut m, ALICE_PIN, APP), Answer::WrongPin { .. }));
    assert_eq!(who(&mut m, OTHER), Answer::Refused(Why::NoSession));
    let alice_key = public(ALICE);
    for (k, v) in &m.s {
        if k.windows(32).any(|w| w == alice_key) {
            assert!(v.is_empty(), "a secret still names the forgotten member: {:?}", String::from_utf8_lossy(&k[..k.len().min(24)]));
        }
    }
    assert!(!m.s.values().any(|v| v.windows(32).any(|w| w == [2; 32] || w == [9; 32])), "an epoch secret is still held");
    // Bob still opens.
    assert_eq!(unlock(&mut m, BOB_PIN, APP), bob());
}

#[test]
fn a_members_keys_go_to_the_next_build_on_its_pin_to_its_home_only() {
    let mut m = provisioned(APP);
    assert_eq!(serve(&mut m, Request::MlsSave { space: None, state: b"group".to_vec(), epoch: 3, secret: [3; 32] }, APP), Answer::MlsSaved);
    assert_eq!(serve(&mut m, Request::EpochKeep { space: None, epoch: 1, secret: [1; 32] }, APP), Answer::MlsSaved);
    let keys = |m: &mut Map, pin: &str, app| serve(m, Request::ForAccount { did: if pin == BOB_PIN { BOB_DID } else { ALICE_DID }, ask: PinAsk::HandoverKeys, pin: pin.into() }, app);
    assert_eq!(
        keys(&mut m, ALICE_PIN, APP),
        Answer::HandedKeys { mls: Some(b"group".to_vec()), epochs: vec![(1, [1; 32]), (3, [3; 32])] }
    );
    assert_eq!(keys(&mut m, ALICE_PIN, OTHER), Answer::Refused(Why::NotHome));
    assert!(matches!(keys(&mut m, "000000", APP), Answer::WrongPin { .. }), "a wrong PIN is a guess, counted");
    // A member with no group yet: nothing to hand.
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, APP), bob());
    assert_eq!(keys(&mut m, BOB_PIN, APP), Answer::HandedKeys { mls: None, epochs: vec![] });
}

#[test]
fn the_members_table_is_read_with_any_grant_and_written_by_the_home_only() {
    let mut m = provisioned(APP);
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    let key = |m: &mut Map, app| serve(m, Request::TableKey { table: MEMBERS.into(), gen: 0 }, app);
    // Another site with no grant at all: nothing. With a grant for something else: the members' key too.
    assert_eq!(key(&mut m, OTHER), Answer::Refused(Why::NotGranted { table: MEMBERS.into() }));
    assert_eq!(ask(&mut m, OTHER, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    assert!(matches!(key(&mut m, OTHER), Answer::TableKey { .. }));
    // Writing it: the home site signs its own feed of it; another site, even granted, does not.
    let feed = params(public(ALICE), b"t/members");
    assert!(matches!(sign(&mut m, APP, &feed, 1, [1; 32]), Answer::Signed { .. }));
    assert_eq!(sign(&mut m, OTHER, &feed, 2, [2; 32]), Answer::Refused(Why::NotGranted { table: MEMBERS.into() }));
}

/// WHAT THE ACCOUNT RUNS ON IS THE HOME SITE's (`home_only`): another site's ask naming one is refused with no prompt, alone
/// or among others, and one recorded all the same gives neither key nor signature. CONTROL: an ordinary table is asked for
/// and given; the home site has them all, unasked.
#[test]
fn no_grant_names_what_the_account_runs_on() {
    let mut m = provisioned(APP);
    assert_eq!(serve(&mut m, Request::MlsSave { space: None, state: b"s".to_vec(), epoch: 2, secret: [2; 32] }, APP), Answer::MlsSaved);
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    for t in [KEYSTORE, CHANNEL, MEMBERS, CATALOG, CARD] {
        let no = Answer::Refused(Why::NotGranted { table: t.into() });
        for list in [vec![t.to_string()], vec!["notes".into(), t.to_string()]] {
            let Out::Answer(b) = serve_bytes(&mut m, &encode_request(9, &Request::Grant { tables: list }), Some(OTHER)) else { panic!("{t}: a prompt") };
            assert_eq!(decode_answer(&b).unwrap().1, no, "{t}");
        }
        // (One recorded before this rule.)
        assert_eq!(record_grant(&mut m, &public(ALICE), OTHER, t), Answer::Granted { tables: vec![t.into()] });
        if !with_any_grant(t) {
            assert_eq!(serve(&mut m, Request::TableKey { table: t.into(), gen: 0 }, OTHER), no, "{t}: its key");
            assert_eq!(serve(&mut m, Request::TableKeyAt { table: t.into(), epoch: None, space: None }, OTHER), no, "{t}: its key now");
        }
        if t != CATALOG {
            assert_eq!(sign(&mut m, OTHER, &table(ALICE_DATA, t), 1, [1; 32]), no, "{t}: a write");
        }
        assert_eq!(ask(&mut m, APP, t, ALLOW), Answer::Granted { tables: vec![t.into()] }, "{t}: the home site");
        assert!(matches!(serve(&mut m, Request::TableKey { table: t.into(), gen: 0 }, APP), Answer::TableKey { .. }));
    }
    assert_eq!(ask(&mut m, OTHER, "notes", ALLOW), Answer::Granted { tables: vec!["notes".into()] });
    assert!(matches!(serve(&mut m, Request::TableKey { table: "notes".into(), gen: 0 }, OTHER), Answer::TableKey { .. }));
    assert!(matches!(sign(&mut m, OTHER, &table(ALICE_DATA, "notes"), 1, [1; 32]), Answer::Signed { .. }));
}

#[test]
fn an_epochs_log_is_signed_only_with_that_epochs_secret_by_the_home_site() {
    let mut m = provisioned(APP);
    assert_eq!(serve(&mut m, Request::MlsSave { space: None, state: b"s".to_vec(), epoch: 2, secret: [2; 32] }, APP), Answer::MlsSaved);
    assert_eq!(ask(&mut m, APP, "mls", ALLOW), Answer::Granted { tables: vec!["mls".into()] });
    let log = |secret: [u8; 32]| params(epoch_log_key(&secret).verifying_key().to_bytes(), b"t/mls");
    // Epoch 2's log: signed, and the signature holds under that log's key.
    let Answer::Signed { sig } = sign(&mut m, APP, &log([2; 32]), 1, [1; 32]) else { panic!("epoch 2's log is signed") };
    let vk = epoch_log_key(&[2; 32]).verifying_key();
    assert!(vk.verify(&Params::parse(&log([2; 32])).unwrap().signed_message(false, 1, &[1; 32]), &Signature::from_slice(&sig).unwrap()).is_ok());
    // An epoch whose secret it does not hold (a removed node never gets the next one): refused.
    assert_eq!(sign(&mut m, APP, &log([3; 32]), 1, [1; 32]), Answer::Refused(Why::NotThisKey));
    // Another site, even for a held epoch: refused.
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(sign(&mut m, OTHER, &log([2; 32]), 2, [2; 32]), Answer::Refused(Why::NotThisKey));
}

#[test]
fn a_joiner_signs_the_log_of_an_epoch_it_kept_before_it_has_a_group() {
    let mut m = provisioned(APP);
    assert_eq!(ask(&mut m, APP, "mls", ALLOW), Answer::Granted { tables: vec!["mls".into()] });
    let log = |secret: [u8; 32]| params(epoch_log_key(&secret).verifying_key().to_bytes(), b"t/mls");
    // Control: nothing kept, nothing signed.
    assert_eq!(sign(&mut m, APP, &log([4; 32]), 1, [1; 32]), Answer::Refused(Why::NotThisKey));
    // Epochs 3 and 4 kept from the walk (no group state yet): epoch 4's log is signed, and 3's too.
    assert_eq!(serve(&mut m, Request::EpochKeep { space: None, epoch: 3, secret: [3; 32] }, APP), Answer::MlsSaved);
    assert_eq!(serve(&mut m, Request::EpochKeep { space: None, epoch: 4, secret: [4; 32] }, APP), Answer::MlsSaved);
    assert!(matches!(sign(&mut m, APP, &log([4; 32]), 1, [1; 32]), Answer::Signed { .. }));
    assert!(matches!(sign(&mut m, APP, &log([3; 32]), 1, [1; 32]), Answer::Signed { .. }));
    // Kept, none written with until the node names it (`write_epoch`); an OLDER one kept later does not move it.
    assert_eq!(serve(&mut m, Request::TableKeyAt { table: "mls".into(), epoch: None, space: None }, APP), Answer::Refused(Why::NoEpoch));
    assert!(write_epoch(&mut m, &public(ALICE), None, Some(4)));
    assert_eq!(serve(&mut m, Request::EpochKeep { space: None, epoch: 1, secret: [1; 32] }, APP), Answer::MlsSaved);
    assert_eq!(serve(&mut m, Request::TableKeyAt { table: "mls".into(), epoch: None, space: None }, APP), Answer::TableKeyAt { epoch: 4, key: epoch_table_key(&[4; 32], "mls") });
}

#[test]
fn each_space_keeps_its_own_group_and_epochs_apart_and_forget_clears_them_all() {
    let mut m = provisioned(APP);
    let (x, y) = (Some([0x51; 32]), Some([0x52; 32]));
    let save = |m: &mut Map, space, state: &[u8], epoch, secret| serve(m, Request::MlsSave { space, state: state.to_vec(), epoch, secret }, APP);
    let load = |m: &mut Map, space| serve(m, Request::MlsLoad { space }, APP);
    let key = |m: &mut Map, space, epoch| serve(m, Request::TableKeyAt { table: "chat".into(), epoch, space }, APP);
    assert_eq!(save(&mut m, None, b"account", 4, [4; 32]), Answer::MlsSaved);
    assert_eq!(save(&mut m, x, b"server x", 1, [0x11; 32]), Answer::MlsSaved);
    assert_eq!(save(&mut m, y, b"server y", 7, [0x77; 32]), Answer::MlsSaved);
    // (Each one's writing generation named by the node — `write_epoch`.)
    for (sp, e) in [(None, 4), (x, 1), (y, 7)] {
        assert!(write_epoch(&mut m, &public(ALICE), sp, Some(e)));
    }
    // Each its own state, newest epoch and keys.
    assert_eq!(load(&mut m, None), Answer::MlsState { state: Some(b"account".to_vec()) });
    assert_eq!(load(&mut m, x), Answer::MlsState { state: Some(b"server x".to_vec()) });
    assert_eq!(key(&mut m, x, None), Answer::TableKeyAt { epoch: 1, key: epoch_table_key(&[0x11; 32], "chat") });
    assert_eq!(key(&mut m, y, None), Answer::TableKeyAt { epoch: 7, key: epoch_table_key(&[0x77; 32], "chat") });
    assert_eq!(key(&mut m, x, Some(4)), Answer::Refused(Why::NoEpoch), "the account's epoch 4 is not server x's");
    // Another site: no space's keys, even a granted table name.
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(ask(&mut m, OTHER, "chat", ALLOW), Answer::Granted { tables: vec!["chat".into()] });
    assert_eq!(serve(&mut m, Request::TableKeyAt { table: "chat".into(), epoch: None, space: x }, OTHER), Answer::Refused(Why::NotGranted { table: "chat".into() }));
    // A space's epoch log is signed in its own space only.
    let log = params(epoch_log_key(&[0x11; 32]).verifying_key().to_bytes(), b"t/chat");
    assert!(matches!(serve(&mut m, Request::Sign { params: log.clone(), seq: 1, value_hash: [1; 32], space: x, table: None }, APP), Answer::Signed { .. }));
    assert_eq!(serve(&mut m, Request::Sign { params: log, seq: 2, value_hash: [2; 32], space: y, table: None }, APP), Answer::Refused(Why::NotThisKey));
    // Forget: every space's group goes with the member.
    assert_eq!(unlock(&mut m, ALICE_PIN, APP), alice());
    assert_eq!(serve(&mut m, Request::Forget, APP), Answer::LoggedOut);
    assert!(!m.s.values().any(|v| v.windows(8).any(|w| w == b"server x" || w == b"server y")), "a space's state is still held");
    assert!(!m.s.values().any(|v| v.windows(32).any(|w| w == [0x11; 32] || w == [0x77; 32])), "a space's epoch secret is still held");
}

#[test]
fn the_inbox_is_opened_by_the_accounts_nodes_for_the_home_site_only() {
    let mut m = provisioned(APP);
    let Answer::InboxKey { public } = serve(&mut m, Request::InboxKey, APP) else { panic!("an inbox key") };
    assert_eq!(public, inbox_public(&ALICE_DATA), "from the account's data key: the same on every node");
    let sealed = seal_to(&public, b"a welcome", [3; 32]);
    let other = seal_to(&inbox_public(&BOB_DATA), b"not alice's", [4; 32]);
    let open = |m: &mut Map, app| serve(m, Request::InboxOpen { items: vec![sealed.clone(), other.clone(), b"junk".to_vec()] }, app);
    assert_eq!(open(&mut m, APP), Answer::Opened { items: vec![Some(b"a welcome".to_vec()), None, None] });
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(open(&mut m, OTHER), Answer::Refused(Why::NotHome));
}

#[test]
fn a_members_spaces_go_to_the_next_build_on_its_pin_to_its_home_only() {
    let mut m = provisioned(APP);
    let x = [0x51; 32];
    assert_eq!(serve(&mut m, Request::MlsSave { space: Some(x), state: b"server x".to_vec(), epoch: 2, secret: [2; 32] }, APP), Answer::MlsSaved);
    assert_eq!(serve(&mut m, Request::EpochKeep { space: Some(x), epoch: 0, secret: [9; 32] }, APP), Answer::MlsSaved);
    // The account's own group is not a space: not in the list.
    assert_eq!(serve(&mut m, Request::MlsSave { space: None, state: b"account".to_vec(), epoch: 1, secret: [1; 32] }, APP), Answer::MlsSaved);
    let spaces = |m: &mut Map, pin: &str, app| serve(m, Request::HandoverSpaces { pin: pin.into() }, app);
    assert_eq!(
        spaces(&mut m, ALICE_PIN, APP),
        Answer::HandedSpaces { spaces: vec![(x, Some(b"server x".to_vec()), vec![(0, [9; 32]), (2, [2; 32])])] }
    );
    assert_eq!(spaces(&mut m, ALICE_PIN, OTHER), Answer::Refused(Why::NotHome));
    assert!(matches!(spaces(&mut m, "000000", APP), Answer::WrongPin { .. }));
}

/// A DID's MEMBER in a space is the same on every device of the account (two members of Alice's DID), is Bob's for
/// Bob, and its credential is signed by the account's data key; its feed key signs in a space only, from the home site.
#[test]
fn a_dids_space_member_is_the_same_on_every_device_and_signs_in_spaces_only() {
    let mut m = provisioned(APP);
    let Answer::SpaceMember { seed, public: mls_pub, credential: cred } = serve(&mut m, Request::SpaceMember, APP) else { panic!("a space member") };
    // The writer its credential names: the DID's space writer (from its data key; the answer no longer carries it).
    let writer = crate::space_writer(&ALICE_DATA).verifying_key().to_bytes();
    assert_eq!(mls_pub, public(seed));
    // Its credential: Alice's DID, signed by Alice's DATA key (the key log names it), writer and MLS key as given.
    let (did, signer, w, mls) = read_credential(&cred).expect("a credential that holds");
    assert_eq!((did, signer, w, mls), (ALICE_DID, public(ALICE_DATA), writer, mls_pub.to_vec()));
    // A second device of the same DID: the same member.
    assert_eq!(provision(&mut m, ALICE2, ALICE_DID, ALICE2_PIN, APP), opened(ALICE2, ALICE_DID));
    assert_eq!(serve(&mut m, Request::SpaceMember, APP), Answer::SpaceMember { seed, public: mls_pub, credential: cred.clone() });
    // Bob's is Bob's (control: a different data key gives a different member).
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, APP), bob());
    let Answer::SpaceMember { public: bobs, .. } = serve(&mut m, Request::SpaceMember, APP) else { panic!("bob's member") };
    assert_ne!(bobs, mls_pub);
    // Another site: not its to have.
    assert_eq!(unlock(&mut m, ALICE2_PIN, OTHER), opened(ALICE2, ALICE_DID));
    assert_eq!(serve(&mut m, Request::SpaceMember, OTHER), Answer::Refused(Why::NotHome));
    // The feed key signs a space's table (the DID's feed there), and nothing of the account's own.
    assert_eq!(unlock(&mut m, ALICE2_PIN, APP), opened(ALICE2, ALICE_DID));
    let feed = params(writer, b"t/x0123456789ab-messages");
    assert!(matches!(serve(&mut m, Request::Sign { params: feed.clone(), seq: 1, value_hash: [1; 32], space: Some([0x5A; 32]), table: None }, APP), Answer::Signed { .. }));
    assert_eq!(serve(&mut m, Request::Sign { params: feed, seq: 2, value_hash: [2; 32], space: None, table: None }, APP), Answer::Refused(Why::NotThisKey));
}

#[test]
fn upkeep_draws_nothing_before_a_page_stirs_and_never_repeats_a_draw() {
    let mut m = Map::default();
    assert_eq!(upkeep_random(&mut m), None);
    upkeep_stir(&mut m, &[1; 32]);
    let (a, b) = (upkeep_random(&mut m).unwrap(), upkeep_random(&mut m).unwrap());
    assert_ne!(a, b);
    // Stirred with another seed from the same pool: not the draw the pool alone would have made.
    let mut same = Map { s: m.s.clone(), refuse: false };
    let alone = upkeep_random(&mut same).unwrap();
    upkeep_stir(&mut m, &[2; 32]);
    assert_ne!(upkeep_random(&mut m).unwrap(), alone);
    // A pool that cannot move on draws nothing (a draw it could not ratchet past would come again).
    m.refuse = true;
    assert_eq!(upkeep_random(&mut m), None);
}

#[test]
fn upkeep_clock_is_the_pages_time_plus_a_minute_per_wake_up_since() {
    let mut m = Map::default();
    assert_eq!(upkeep_now(&m), None);
    upkeep_woke(&mut m);
    upkeep_set_clock(&mut m, 1_000);
    assert_eq!(upkeep_now(&m), Some(1_000));
    upkeep_woke(&mut m);
    upkeep_woke(&mut m);
    assert_eq!(upkeep_now(&m), Some(1_000 + 2 * UPKEEP_EVERY));
    upkeep_set_clock(&mut m, 5_000);
    assert_eq!(upkeep_now(&m), Some(5_000));
}

#[test]
fn an_invite_address_is_the_one_pages_named_before_it_moved_here() {
    // SHA-256 of `craftworks invite <code, trimmed, lower case>` by Node's own crypto (as index.js computed it), then the
    // inbox derivation over it.
    let h = |x: &str| -> [u8; 32] { (0..32).map(|i| u8::from_str_radix(&x[2 * i..2 * i + 2], 16).unwrap()).collect::<Vec<_>>().try_into().unwrap() };
    let a = h("30432b2a2ddd7042a8c522c4e7a15fe601437062455ef4d931971abe15cfe2fb");
    assert_eq!(invite_address("ab12-cd34-ef56-7890"), inbox_address(&a));
    assert_eq!(invite_address(" AB12-CD34-EF56-7890 "), inbox_address(&a));
    let o = h("0dad123e7d7c6e717eb661f3bf60e937663ac7aaf646e3de15caaf852ff517fb");
    assert_eq!(invite_address("open 637d16a1c5a6fae78b6bb4c6c7b4ad6b48743a49f87a8be6bb9e2ba92bd6d997"), inbox_address(&o));
}

#[test]
fn a_mandate_older_than_upkeep_s_own_group_is_not_taken() {
    let mut m = provisioned(APP);
    let space = [0x5A; 32];
    let mandate = |epoch: u64| Mandate { space, name: "s".into(), kind: "server".into(), owner: "did:o".into(), nonce: None, channel: "c".into(), epoch, state: vec![epoch as u8], group: None };
    let Answer::Unlocked { public: me, .. } = who(&mut m, APP) else { panic!("a session") };
    let ask = |m: &mut Map, spaces: Vec<Mandate>| serve(m, Request::UpkeepMandate { me: "did:me".into(), spaces, spent: vec![] }, APP);
    ask(&mut m, vec![mandate(3)]);
    // Upkeep moved the group to 4 meanwhile.
    let (did, mut spaces) = upkeep_mandate(&m, &me).unwrap();
    spaces[0].epoch = 4;
    spaces[0].state = vec![4];
    upkeep_set_mandate(&mut m, &me, &did, &spaces);
    let Answer::Upkeep { stale, .. } = ask(&mut m, vec![mandate(3)]) else { panic!("an upkeep answer") };
    let (_, held) = upkeep_mandate(&m, &me).unwrap();
    assert_eq!((held[0].epoch, held[0].state.clone()), (4, vec![4]));
    assert_eq!(stale, vec![space]);
    // A page that loaded 4 hands 4 over: taken.
    ask(&mut m, vec![mandate(5)]);
    assert_eq!(upkeep_mandate(&m, &me).unwrap().1[0].epoch, 5);
    // The group the page loaded acknowledged: no longer reported as moved.
    upkeep_set_moved(&mut m, &me, &space, true);
    let Answer::Upkeep { groups, .. } = serve(&mut m, Request::UpkeepAck { groups: vec![space] }, APP) else { panic!("an upkeep answer") };
    assert!(groups.is_empty());
}

/// A PAGE HOLDS NO GENERATION (G2c 3c/3d): its `EpochHold` — of a space or the account, deeper than the mark, the same
/// depth, shallower — is REFUSED (`NodeOnly`): nothing held, and the MARK NEVER MOVES BY IT. Before, a page's hold deeper
/// than the mark cleared it (3a's rule for the page's own key change) — and the last page path that held, conversation.js
/// `keepHistory`, cleared the node's mark for epochs the node held already (live k90-kick-closed run5, 11-30: "mark
/// cleared by a page's deeper generation 55634267"). CONTROL: the node's own `hold_epoch` holds, `write_epoch` marks.
#[test]
fn a_page_holds_no_generation_and_never_moves_the_mark() {
    let mut m = provisioned(APP);
    let me = public(ALICE);
    let gen = |depth: u64, low: u64| depth << 24 | low;
    for space in [None, Some([0x5D; 32])] {
        let latest = |m: &Map| latest_in(m, &me, &space);
        let hold = |m: &mut Map, e: u64| serve(m, Request::EpochHold { space, epoch: e, secret: [e as u8; 32] }, APP);
        assert!(hold_epoch(&mut m, &me, space, gen(4, 7), &[7; 32]), "control: the node's own hold");
        assert!(write_epoch(&mut m, &me, space, Some(gen(4, 7))), "control: the node marks");
        for e in [gen(6, 2), gen(4, 9), gen(2, 1)] {
            assert_eq!(hold(&mut m, e), Answer::Refused(Why::NodeOnly), "a page's hold of {e}: refused");
            assert!(secret_in(&m, &me, &space, e).is_none(), "…nothing held");
            assert_eq!(latest(&m), Some(gen(4, 7)), "…the mark stands");
        }
    }
}

/// A WORDS LOGIN's ESCROWS ARE OPENED BY THE IDENTITY (G2c 3d — keys.js `enroll` opened each `g/<n>` itself and held it
/// with a page `EpochHold`): `AccountEscrowsOpen` holds every account generation whose escrow opens with the words'
/// encryption seed — the mark untouched, a generation held already never replaced, an MLS epoch number (below the first
/// generation) not taken. CONTROLS: another seed opens nothing; a site not the home is refused.
#[test]
fn a_words_login_s_escrows_are_opened_and_held_by_the_identity() {
    let mut m = provisioned(APP);
    let me = public(ALICE);
    let enc = [0xE1; 32];
    let public = x25519_dalek::PublicKey::from(&x25519_dalek::StaticSecret::from(enc)).to_bytes();
    let g = |n: u64| FIRST_GENERATION + n;
    let blob = |s: [u8; 32], eph: u8| seal_to(&public, &s, [eph; 32]);
    assert!(hold_epoch(&mut m, &me, None, g(1), &[0x11; 32]));
    let escrows = vec![(g(1), blob([0x99; 32], 1)), (g(2), blob([0x22; 32], 2)), (g(3), blob([0x33; 32], 3)), (5, blob([0x55; 32], 5))];
    assert_eq!(serve(&mut m, Request::AccountEscrowsOpen { enc: [0xE2; 32], escrows: escrows.clone() }, APP), Answer::EscrowsHeld { n: 0 }, "control: another seed opens nothing");
    assert_eq!(serve(&mut m, Request::AccountEscrowsOpen { enc, escrows: escrows.clone() }, OTHER), Answer::Refused(Why::NoSession), "control: not the home site (no session there)");
    assert_eq!(serve(&mut m, Request::AccountEscrowsOpen { enc, escrows }, APP), Answer::EscrowsHeld { n: 2 });
    assert_eq!(account_epoch_secret(&m, &me, g(2)), Some([0x22; 32]));
    assert_eq!(account_epoch_secret(&m, &me, g(3)), Some([0x33; 32]));
    assert_eq!(account_epoch_secret(&m, &me, g(1)), Some([0x11; 32]), "held already: never replaced");
    assert_eq!(account_epoch_secret(&m, &me, 5), None, "an MLS epoch's number: not a generation");
    assert_eq!(latest_in(&m, &me, &None), None, "the mark untouched");
}

/// A `Decide` FOR A SPACE THE NODE IS NOT HANDED (G2c 3a: a space made a moment ago, its first write asking) is answered
/// `unmandated` — the page hands the mandate at once; once handed, said as the last round said (CONTROL); the account's
/// tree (no space) is never unmandated.
#[test]
fn a_decide_for_a_space_not_handed_says_so() {
    let mut m = provisioned(APP);
    let space = [0x5B; 32];
    let why_of = |a: Answer| match a {
        Answer::Decided { why, .. } => why,
        x => panic!("{x:?}"),
    };
    let decide = |m: &mut Map, space| serve(m, Request::Decide { space, stir: [1; 32], why: DECIDE_WRITE }, APP);
    assert_eq!(why_of(decide(&mut m, Some(space))), DECIDE_UNMANDATED, "not handed: said");
    assert_ne!(why_of(decide(&mut m, None)), DECIDE_UNMANDATED, "the account's tree: never");
    let mandate = Mandate { space, name: "s".into(), kind: "server".into(), owner: "did:o".into(), nonce: None, channel: "c".into(), epoch: 0, state: vec![], group: None };
    serve(&mut m, Request::UpkeepMandate { me: "did:me".into(), spaces: vec![mandate], spent: vec![] }, APP);
    assert_ne!(why_of(decide(&mut m, Some(space))), DECIDE_UNMANDATED, "control: handed — as the last round said");
    assert_eq!(why_of(decide(&mut m, Some([0x5C; 32]))), DECIDE_UNMANDATED, "another space, not handed");
}

/// A VOUCH is signed with the member's key for the home site only, and only a message under the vouch domain.
#[test]
fn a_vouch_is_signed_by_the_member_for_its_home_only() {
    let mut m = provisioned(APP);
    let Answer::Unlocked { public, .. } = unlock(&mut m, ALICE_PIN, APP) else { panic!("unlocked") };
    let msg = [VOUCH_DOMAIN, b"from to at on"].concat();
    let Answer::Signed { sig } = serve(&mut m, Request::VouchSign { message: msg.clone() }, APP) else { panic!("signed") };
    let key = ed25519_dalek::VerifyingKey::from_bytes(&public).unwrap();
    assert!(key.verify_strict(&msg, &ed25519_dalek::Signature::from_bytes(&sig.try_into().unwrap())).is_ok(), "by the member's key");
    for other in [&b"from to at on"[..], b"craftworks token entry\0seq prev"] {
        assert_eq!(serve(&mut m, Request::VouchSign { message: other.to_vec() }, APP), Answer::Refused(Why::NotAVouch), "another domain: not signed");
    }
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(serve(&mut m, Request::VouchSign { message: msg.clone() }, OTHER), Answer::Refused(Why::NotHome));
    assert_eq!(serve(&mut m, Request::Lock, APP), Answer::LoggedOut);
    assert_eq!(serve(&mut m, Request::VouchSign { message: msg }, APP), Answer::Refused(Why::NoSession));
}

/// THE RETIRED REQUESTS (the token's, 12-28) do nothing: each refused, nothing kept.
#[test]
fn a_retired_request_is_refused_and_keeps_nothing() {
    let mut m = provisioned(APP);
    let _ = unlock(&mut m, ALICE_PIN, APP);
    let before = m.s.clone();
    for r in [Request::Retired1, Request::Retired2, Request::Retired3, Request::Retired4, Request::Retired5] {
        assert_eq!(serve(&mut m, r, APP), Answer::Refused(Why::Unreadable));
    }
    assert_eq!(m.s, before);
}

/// GUESSING BETWEEN ITS OWN UNLOCKS (audit 10-11): a site that knows its own member's PIN unlocking it between wrong
/// guesses at another's took the node's count back to nothing — unlimited guesses. Now a right PIN takes one try back:
/// two wrong guesses and one right a round, the node locks.
#[test]
fn guessing_between_ones_own_unlocks_still_locks_the_node() {
    let mut m = provisioned(APP);
    let mut locked = false;
    for _ in 0..10 {
        for _ in 0..2 {
            if unlock(&mut m, "999999", OTHER) == Answer::Locked {
                locked = true;
            }
        }
        if locked {
            break;
        }
        let _ = unlock(&mut m, ALICE_PIN, OTHER);
    }
    assert!(locked, "locked within a few rounds");
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), Answer::Locked, "and stays locked to a right PIN");
}

/// AN EPOCH OF u64::MAX (audit 10-11): kept by a site for its own member, every walk over the member's epochs is a
/// window back from the newest — never from 0 (it hung the delegate).
#[test]
fn a_huge_kept_epoch_never_makes_a_walk_from_zero() {
    let mut m = provisioned(APP);
    let Answer::Unlocked { .. } = unlock(&mut m, ALICE_PIN, APP) else { panic!("unlocked") };
    assert_eq!(serve(&mut m, Request::EpochKeep { space: None, epoch: u64::MAX, secret: [3; 32] }, APP), Answer::MlsSaved);
    let t = std::time::Instant::now();
    let _ = serve(&mut m, Request::HandoverKeys { pin: ALICE_PIN.into() }, APP);
    let _ = serve(&mut m, Request::Forget, APP);
    assert!(t.elapsed().as_secs() < 5, "walked a window, not 2^64 epochs");
}

/// THE UPKEEP SITE (audit 10-11): the node-wide upkeep settings are the first site's; another site — home of a member
/// of its own — may not rewrite them (it would send every member's upkeep writes to its own contracts).
#[test]
fn only_the_upkeep_site_rewrites_the_node_wide_upkeep_settings() {
    let mut m = provisioned(APP);
    let _ = unlock(&mut m, ALICE_PIN, APP);
    let codes = |b: u8| Request::UpkeepCodes { bag: vec![b], tail: vec![b], idlog: [b; 32], sealed: vec![b], piece: vec![b], block: [b; 32], devices: [b; 32] };
    assert!(matches!(serve(&mut m, codes(1), APP), Answer::Upkeep { .. }), "the first site sets them");
    // Another site, home of its own member.
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, OTHER), bob());
    assert_eq!(serve(&mut m, codes(2), OTHER), Answer::Refused(Why::NotHome), "never other codes");
    assert!(matches!(serve(&mut m, codes(1), OTHER), Answer::Upkeep { .. }), "the same codes: fine");
    assert_eq!(serve(&mut m, Request::UpkeepWatch { inbox: [0; 32], seed: [0; 32], now: u64::MAX }, OTHER), Answer::Refused(Why::NotHome));
    assert!(matches!(serve(&mut m, codes(3), APP), Answer::Upkeep { .. }), "the upkeep site changes them");
}

/// FORGOTTEN (audit 10-11): a member forgotten here is no longer one upkeep serves — its mandate gone with it.
#[test]
fn a_forgotten_member_s_upkeep_stops() {
    let mut m = provisioned(APP);
    let Answer::Unlocked { public, .. } = unlock(&mut m, ALICE_PIN, APP) else { panic!("unlocked") };
    let mandate = Mandate { space: [0x5B; 32], name: "s".into(), kind: "server".into(), owner: "did:o".into(), nonce: None, channel: "c".into(), epoch: 0, state: vec![], group: None };
    serve(&mut m, Request::UpkeepMandate { me: "did:me".into(), spaces: vec![mandate], spent: vec![] }, APP);
    assert_eq!(upkeep_members(&m), vec![public]);
    assert_eq!(serve(&mut m, Request::Forget, APP), Answer::LoggedOut);
    assert!(upkeep_members(&m).is_empty(), "not served any more");
}

/// 10-18 (v401 → v403): a space's epochs are MLS epochs (small numbers) AND BeeKEM generations (depth × 2^24 + a
/// hash part: sparse, far above them). The handover hands EVERY kept epoch — before, only the numbers just below the
/// latest, so a member moved to the next build kept the newest generation alone and its channel did not read.
/// Control: the old walk (`epochs_back(latest)`) reaches one of them.
#[test]
fn a_handover_carries_every_epoch_mls_and_generations_alike() {
    let mut m = provisioned(APP);
    let x = [0x52; 32];
    let gens: Vec<u64> = vec![(3 << 24) | 0x0a0b0c, (5 << 24) | 0x010203, (9 << 24) | 0xffeedd];
    assert_eq!(serve(&mut m, Request::MlsSave { space: Some(x), state: b"server x".to_vec(), epoch: 4, secret: [4; 32] }, APP), Answer::MlsSaved);
    for e in 0..4u64 {
        assert_eq!(serve(&mut m, Request::EpochKeep { space: Some(x), epoch: e, secret: [e as u8; 32] }, APP), Answer::MlsSaved);
    }
    for (i, g) in gens.iter().enumerate() {
        assert_eq!(serve(&mut m, Request::EpochKeep { space: Some(x), epoch: *g, secret: [0x60 + i as u8; 32] }, APP), Answer::MlsSaved);
    }
    let Answer::HandedSpaces { spaces } = serve(&mut m, Request::HandoverSpaces { pin: ALICE_PIN.into() }, APP) else { panic!("handed") };
    let handed: Vec<u64> = spaces[0].2.iter().map(|(e, _)| *e).collect();
    let want: Vec<u64> = (0..=4u64).chain(gens.iter().copied()).collect();
    assert_eq!(handed, want, "every MLS epoch and every generation");
    // CONTROL: the old walk from the latest (the newest generation) reaches only it.
    let old: Vec<u64> = (gens[2].saturating_sub(EPOCHS_BACK)..=gens[2]).filter(|e| want.contains(e)).collect();
    assert_eq!(old, vec![gens[2]], "the old walk carried the newest generation alone");
    // A later member's HISTORY (below an epoch) reaches every kept one below it, generations too.
    let Answer::EpochSecrets { epochs } = serve(&mut m, Request::EpochSecrets { space: x, below: gens[1] + 1 }, APP) else { panic!("history") };
    assert_eq!(epochs.iter().map(|(e, _)| *e).collect::<Vec<_>>(), (0..=4u64).chain([gens[0], gens[1]]).collect::<Vec<_>>());
}

/// A sealed bag item, page and node one format: opens with its key only, says its epoch; an open bag's under the
/// space's own key.
#[test]
fn a_bag_item_opens_with_its_key_and_names_its_epoch() {
    let k = [7u8; 32];
    let item = bag_seal(&k, 3, b"{\"w\":1}", [1; 12]);
    assert_eq!(bag_item_epoch(&item), Some(3));
    assert_eq!(bag_open(&k, &item).as_deref(), Some(b"{\"w\":1}".as_slice()));
    assert!(bag_open(&[8; 32], &item).is_none(), "another key opens nothing");
    assert!(bag_item_epoch(&item[..16]).is_none() && bag_open(&k, &item[..16]).is_none(), "too short: not an item");
    let open = bag_seal(&bag_open_key(&[2; 32]), BAG_OPEN, b"{}", [0; 12]);
    assert!(bag_open(&space_table_key(&[2; 32], "bag-writers-open"), &open).is_some());
    assert!(bag_is_open("writers") && bag_is_open("door-4") && !bag_is_open("acts"));
}

/// HEX, the one implementation: whole bytes of hex digits only — none for an odd digit, a sign or a non-ASCII string
/// (the copies before took "+f" as a byte, one dropped an odd last digit, three panicked slicing a non-ASCII one).
#[test]
fn hex_takes_whole_bytes_only() {
    assert_eq!(hex([0xab, 0x01]), "ab01");
    assert_eq!(unhex("AB01"), Some(vec![0xab, 1]));
    assert!(unhex("abc").is_none() && unhex("+f").is_none());
    assert!(unhex32("é".repeat(32)).is_none() && unhex32("00".repeat(31)).is_none());
    assert_eq!(unhex32("07".repeat(32)), Some([7; 32]));
}

/// THE WIRE AN EARLIER BUILD SPEAKS: what a new page asks an earlier identity build (handover, retirement) and what it
/// answers keep their bincode index — the v449 indices, pinned. 10-27: `DeviceMember` put in the middle of both enums had
/// every handover answer read as another variant, and no build retired (upgrade gate). A new variant goes LAST.
#[test]
fn the_requests_and_answers_an_earlier_build_speaks_keep_their_index() {
    let idx = |b: Vec<u8>| u32::from_le_bytes(b[..4].try_into().unwrap());
    let pin = || "1".to_string();
    let reqs = [
        (Request::Unlock { pin: pin() }, 1),
        (Request::Handover { pin: pin() }, 5),
        (Request::HandoverKeys { pin: pin() }, 15),
        (Request::HandoverSpaces { pin: pin() }, 18),
        (Request::UpkeepMandate { me: String::new(), spaces: vec![], spent: vec![] }, 23),
        (Request::EpochSecrets { space: [0; 32], below: 0 }, 25),
        (Request::Retired4, 30),
        (Request::ForAccount { did: [0; 32], ask: PinAsk::Unlock, pin: pin() }, 56),
        (Request::MemberByWords { did: [0; 32], data: vec![] }, 57),
    ];
    for (r, i) in reqs {
        assert_eq!(idx(bincode::serialize(&r).unwrap()), i, "{r:?}");
    }
    let answers = [
        (Answer::Unlocked { public: [0; KEY_LEN], did: [0; 32], data: None }, 0),
        (Answer::Handed { seed: [0; 32], did: [0; 32], data: None }, 5),
        (Answer::Refused(Why::NotSaved), 9),
        (Answer::HandedKeys { mls: None, epochs: vec![] }, 14),
        (Answer::HandedSpaces { spaces: vec![] }, 17),
        (Answer::EpochSecrets { epochs: vec![] }, 20),
        (Answer::Retired3, 23),
    ];
    for (a, i) in answers {
        assert_eq!(idx(bincode::serialize(&a).unwrap()), i, "{a:?}");
    }
}

/// K8.7 TWO SEEDS (after a rotation): a member provisioned with `names ‖ data` keys every table from the NAMES seed
/// (none moves — its channel's write authority moves with the data key, not its key); its member, kept and read back, keeps both; the
/// next build is handed the names seed. CONTROL: one seed — every key from it, nothing handed apart.
#[test]
fn two_seeds_private_tables_by_the_names_seed_the_channel_by_the_data_seed() {
    let key = |m: &mut Map, t: &str| match serve(m, Request::TableKey { table: t.into(), gen: 0 }, APP) {
        Answer::TableKey { key } => key,
        x => panic!("{x:?}"),
    };
    // CONTROL: one seed.
    let mut one = provisioned(APP);
    assert_eq!(key(&mut one, "notes"), table_key(&ALICE_DATA, "notes", 0));
    assert_eq!(key(&mut one, CHANNEL), table_key(&ALICE_DATA, CHANNEL, 0));
    assert_eq!(serve(&mut one, Request::HandoverNames { pin: ALICE_PIN.into() }, APP), Answer::HandedNames { names: None, old: vec![] });
    // TWO SEEDS: names = the original, data = a rotated one.
    let rotated = [0xD7; 32];
    let mut m = Map::default();
    let seeds = [&ALICE_DATA[..], &rotated[..]].concat();
    assert!(matches!(serve(&mut m, Request::Provision { seed: ALICE, did: ALICE_DID, pin: ALICE_PIN.into(), data: seeds }, APP), Answer::Unlocked { data: Some(d), .. } if d == public(rotated)), "its data key is the rotated one");
    assert_eq!(key(&mut m, "notes"), table_key(&ALICE_DATA, "notes", 0), "private tables: the names seed");
    assert_eq!(key(&mut m, CHANNEL), table_key(&ALICE_DATA, CHANNEL, 0), "the channel too: the names seed (it never moves)");
    // Kept and read back (locked, unlocked): both still.
    assert_eq!(serve(&mut m, Request::Lock, APP), Answer::LoggedOut);
    assert!(matches!(unlock(&mut m, ALICE_PIN, APP), Answer::Unlocked { .. }));
    assert_eq!(key(&mut m, "notes"), table_key(&ALICE_DATA, "notes", 0));
    assert_eq!(serve(&mut m, Request::HandoverNames { pin: ALICE_PIN.into() }, APP), Answer::HandedNames { names: Some(ALICE_DATA), old: vec![] });
}

/// K8.7 THE NEW DATA SEED KEPT (`DataKeep`): the member's data key is the new one; its private tables keep their keys
/// (the names seed: the old data seed); its channel's key is the new seed's; the old seed is kept. CONTROL: before it,
/// the channel's key is the old seed's; the same seed again changes nothing.
#[test]
fn a_new_data_seed_is_kept_and_the_private_tables_do_not_move() {
    let key = |m: &mut Map, t: &str| match serve(m, Request::TableKey { table: t.into(), gen: 0 }, APP) {
        Answer::TableKey { key } => key,
        x => panic!("{x:?}"),
    };
    let mut m = provisioned(APP);
    assert_eq!(key(&mut m, CHANNEL), table_key(&ALICE_DATA, CHANNEL, 0), "before: the names seed's");
    assert_eq!(serve(&mut m, Request::DataKeep { data: ALICE_DATA }, APP), alice(), "the same seed: nothing changes");
    let new = [0xD8; 32];
    assert!(matches!(serve(&mut m, Request::DataKeep { data: new }, APP), Answer::Unlocked { data: Some(d), .. } if d == public(new)));
    assert_eq!(key(&mut m, "notes"), table_key(&ALICE_DATA, "notes", 0), "private tables: unmoved");
    assert_eq!(key(&mut m, CHANNEL), table_key(&ALICE_DATA, CHANNEL, 0), "the channel: still the names seed's");
    let old: Vec<[u8; 32]> = bincode::deserialize(&m.get_secret(&[DATA_OLD, &public(ALICE)[..]].concat()).unwrap()).unwrap();
    assert_eq!(old, vec![ALICE_DATA], "the old seed kept");
    assert_eq!(serve(&mut m, Request::HandoverNames { pin: ALICE_PIN.into() }, APP), Answer::HandedNames { names: Some(ALICE_DATA), old: vec![ALICE_DATA] }, "the names seed handed on, and the seed replaced");
}

/// K8.7 THE INBOX after a rotation: what was sealed to the OLD inbox key still opens (the old seed kept), and what is
/// sealed to the new one. CONTROL: before the rotation, the new key's item does not open.
#[test]
fn the_inbox_opens_what_was_sealed_before_and_after_a_rotation() {
    let mut m = provisioned(APP);
    let new = [0xD9; 32];
    let to = |d: &[u8; 32], msg: &[u8]| seal_to(&inbox_public(d), msg, [3; 32]);
    let (before, after) = (to(&ALICE_DATA, b"before"), to(&new, b"after"));
    let open = |m: &mut Map, items: Vec<Vec<u8>>| match serve(m, Request::InboxOpen { items }, APP) {
        Answer::Opened { items } => items,
        x => panic!("{x:?}"),
    };
    assert_eq!(open(&mut m, vec![before.clone(), after.clone()]), vec![Some(b"before".to_vec()), None], "control: not yet the new key's");
    serve(&mut m, Request::DataKeep { data: new }, APP);
    assert_eq!(open(&mut m, vec![before, after]), vec![Some(b"before".to_vec()), Some(b"after".to_vec())]);
}

/// K8.7 A ROTATION BEGUN (`DataPending`): read back; its key SIGNS the tables it moves before it is kept; `DataKeep`
/// (the commit) clears it. CONTROL: with none pending, that key signs nothing.
#[test]
fn a_rotation_begun_signs_with_its_pending_key_until_kept() {
    let mut m = provisioned(APP);
    let new = [0xDC; 32];
    let p = params(public(new), b"card");
    let sign = |m: &mut Map| serve(m, Request::Sign { params: p.clone(), seq: 1, value_hash: [1; 32], space: None, table: None }, APP);
    assert!(matches!(sign(&mut m), Answer::Refused(_)), "control: not pending — the new key signs nothing");
    assert_eq!(serve(&mut m, Request::DataPending { data: new, seq: 2 }, APP), Answer::DataPendingIs { pending: Some((new, 2)) });
    assert_eq!(serve(&mut m, Request::DataPendingRead, APP), Answer::DataPendingIs { pending: Some((new, 2)) });
    assert!(!matches!(sign(&mut m), Answer::Refused(Why::NotThisKey) | Answer::Refused(Why::NoDataKey)), "pending: its key signs");
    let kept = serve(&mut m, Request::DataKeep { data: new }, APP);
    assert!(matches!(kept, Answer::Unlocked { .. }), "kept: {kept:?}");
    assert_eq!(serve(&mut m, Request::DataPendingRead, APP), Answer::DataPendingIs { pending: None }, "kept: no longer pending");
}

/// A GENERATION HELD FOR READING never becomes the one written with; the WRITING mark is set only to a held one (by the
/// node, `write_epoch`), and may go below a generation held (a clean tree's current one under a rogue's deeper one).
/// CONTROL: `EpochKeep` raises it.
#[test]
fn a_generation_held_for_reading_is_never_written_with() {
    let mut m = provisioned(APP);
    let me = public(ALICE);
    let latest = |m: &Map| latest_in(m, &me, &None);
    // (`EpochKeep`, an earlier build's request: held too — the mark moves by the node's `write_epoch` alone.)
    assert_eq!(serve(&mut m, Request::EpochKeep { space: None, epoch: 5, secret: [5; 32] }, APP), Answer::MlsSaved);
    assert_eq!(latest(&m), None, "kept: the writing mark untouched");
    assert!(write_epoch(&mut m, &me, None, Some(5)));
    assert_eq!(latest(&m), Some(5), "control: named — written with");
    assert!(hold_epoch(&mut m, &me, None, 9, &[9; 32]));
    assert_eq!(latest(&m), Some(5), "held for reading: the mark untouched");
    assert_eq!(account_epoch_secret(&m, &me, 9), Some([9; 32]), "…and it reads");
    assert!(!write_epoch(&mut m, &me, None, Some(7)), "not held: refused");
    assert!(hold_epoch(&mut m, &me, None, 7, &[7; 32]));
    assert!(write_epoch(&mut m, &me, None, Some(7)));
    assert_eq!(latest(&m), Some(7), "written with: 7, below the 9 held");
    // CLEARED (the tree not clean): no generation to write with; read still.
    assert!(write_epoch(&mut m, &me, None, None));
    assert_eq!(latest(&m), None, "cleared: nothing written with");
    assert_eq!(account_epoch_secret(&m, &me, 7), Some([7; 32]), "…held still");
}

/// THE WRITING MARK IS THE NODE's (G2c phase 3a): a PAGE's `EpochWrite` — a generation held, none (clear), its own home
/// site or another — is REFUSED (`NodeOnly`) and moves nothing; the node's (`write_epoch`, its rounds'
/// `decide::keep_generations`) is taken (CONTROL), for the account and a space alike.
#[test]
fn a_page_never_sets_the_writing_mark() {
    let mut m = provisioned(APP);
    let me = public(ALICE);
    let sp = Some([0x51; 32]);
    for space in [None, sp] {
        let latest = |m: &Map| latest_in(m, &me, &space);
        assert!(hold_epoch(&mut m, &me, space, 3, &[3; 32]));
        assert!(hold_epoch(&mut m, &me, space, 4, &[4; 32]));
        assert_eq!(serve(&mut m, Request::EpochWrite { space, epoch: Some(3) }, APP), Answer::Refused(Why::NodeOnly), "a page names a held one: refused");
        assert_eq!(latest(&m), None, "...the mark untouched");
        // CONTROL: the node's mark is taken.
        assert!(write_epoch(&mut m, &me, space, Some(3)));
        assert_eq!(latest(&m), Some(3), "control: the node's mark is the one written with");
        // A page's — moving it on, clearing it, from another site — refused, the node's mark standing.
        assert_eq!(serve(&mut m, Request::EpochWrite { space, epoch: Some(4) }, APP), Answer::Refused(Why::NodeOnly));
        assert_eq!(serve(&mut m, Request::EpochWrite { space, epoch: None }, APP), Answer::Refused(Why::NodeOnly), "a page's clear: refused");
        assert_eq!(serve(&mut m, Request::EpochWrite { space, epoch: Some(4) }, OTHER), Answer::Refused(Why::NodeOnly));
        assert_eq!(latest(&m), Some(3), "the node's mark stands");
        assert_eq!(serve(&mut m, Request::TableKeyAt { table: "notes".into(), epoch: None, space }, APP), Answer::TableKeyAt { epoch: 3, key: epoch_table_key(&[3; 32], "notes") }, "...and a write seals with it");
        // (CONTROL: the node moves it on.)
        assert!(write_epoch(&mut m, &me, space, Some(4)));
        assert_eq!(latest(&m), Some(4));
    }
}

/// THE KEY STORE is keyed by the DATA seed (a device removed holds the names seed for ever, never the new data seed —
/// 10-28 review); every other table by the names seed. After a rotation the store's key moves, a table's does not.
#[test]
fn the_key_store_is_keyed_by_the_data_seed() {
    let key = |m: &mut Map, t: &str| match serve(m, Request::TableKey { table: t.into(), gen: 0 }, APP) {
        Answer::TableKey { key } => key,
        x => panic!("{x:?}"),
    };
    let mut m = provisioned(APP);
    let before = (key(&mut m, KEYSTORE), key(&mut m, "notes"));
    assert_eq!(before.0, table_key(&ALICE_DATA, KEYSTORE, 0), "the store: the data seed's");
    assert!(matches!(serve(&mut m, Request::DataKeep { data: [0xD7; 32] }, APP), Answer::Unlocked { .. }));
    assert_eq!(key(&mut m, KEYSTORE), table_key(&[0xD7; 32], KEYSTORE, 0), "rotated: the new data seed's");
    assert_eq!(key(&mut m, "notes"), before.1, "a table's: the names seed's, unmoved");
}

/// THE KEY STORE's write signs under the label its OWN key blinds (`table_seed`: the data seed's — `TableKey`'s rule):
/// after a rotation, the new data seed's. CONTROL: the label the names seed blinds — refused (10-28 live: the store's
/// label and the signing check were blinded by different seeds once the data seed rotated).
#[test]
fn the_key_store_signs_under_its_data_seed_label() {
    let mut m = provisioned(APP);
    assert_eq!(ask(&mut m, APP, KEYSTORE, ALLOW), Answer::Granted { tables: vec![KEYSTORE.into()] });
    let new = [0xD7; 32];
    assert!(matches!(serve(&mut m, Request::DataKeep { data: new }, APP), Answer::Unlocked { .. }));
    let signed = |m: &mut Map, seed: [u8; 32]| {
        let p = table(new, &blind_name(&table_key(&seed, KEYSTORE, 0), KEYSTORE));
        serve(m, Request::Sign { params: p, seq: 1, value_hash: [1; 32], space: None, table: Some(KEYSTORE.into()) }, APP)
    };
    let got = signed(&mut m, new);
    assert!(matches!(got, Answer::Signed { .. }), "its label under the data seed: signed — {got:?}");
    assert_eq!(signed(&mut m, ALICE_DATA), Answer::Refused(Why::NotATable), "control: under the names seed — refused");
}

/// THE OLD RANGES WALKED ONCE (10-29: walked every call — ~8,000 secret reads with generation numbers past 2^24 — the
/// node's rounds timed out): an epoch kept before the index is found by the walk and put in the index; after it,
/// `kept_epochs` reads the index alone. CONTROL: an epoch written past the index after the walk is not found (no walk).
#[test]
fn the_old_epoch_ranges_are_walked_once_into_the_index() {
    let mut m = provisioned(APP);
    let me = public(ALICE);
    let raw = |m: &mut Map, e: u64, s: [u8; 32]| assert!(m.set_secret(&[in_space(EPOCH, &me, &None), e.to_be_bytes().to_vec()].concat(), &s));
    // (A member from before the index: not walked yet — its session opened before this build.)
    assert!(m.set_secret(&in_space(EPOCH_WALKED, &me, &None), &[]));
    // (Kept before the index: the secret and the latest mark only.)
    raw(&mut m, 3, [3; 32]);
    assert!(m.set_secret(&in_space(EPOCH_LATEST, &me, &None), &5u64.to_be_bytes()));
    assert_eq!(kept_epochs(&m, &me, &None), vec![3], "before the walk: found by the ranges");
    assert!(walk_epochs(&mut m, &me, &None));
    assert_eq!(kept_epochs(&m, &me, &None), vec![3], "walked into the index");
    raw(&mut m, 4, [4; 32]);
    assert_eq!(kept_epochs(&m, &me, &None), vec![3], "after the walk: the index alone — no range walked again");
    assert!(hold_epoch(&mut m, &me, None, 4, &[4; 32]));
    assert_eq!(kept_epochs(&m, &me, &None), vec![3, 4], "held: indexed");
}

/// An MLS state whose signer's seed is `seed` (`CWMS ‖ len ‖ seed`, as `mls_signer_seed` reads it).
fn mls_state(seed: [u8; 32]) -> Vec<u8> {
    [&b"CWMS"[..], &32u32.to_le_bytes(), &seed].concat()
}

/// THE PRE-TREE HISTORY READ WITH NO MLS CODE (K8.6 6c): a saved state's signer seed and its CREDENTIAL — what a device
/// from before the tree carries into the devices list — and none for a state that says it was removed (a device put
/// out never carries itself back). CONTROL: the same state, not removed, gives it.
#[test]
fn a_saved_mls_state_gives_its_credential_unless_removed() {
    let field = |x: &[u8]| [&(x.len() as u32).to_le_bytes()[..], x].concat();
    let state = |removed: u8| [&b"CWMS"[..], &field(&[[0x5A; 32], [0x5B; 32]].concat()), &field(&[0x5B; 32]), &field(b"the credential"), &field(b"store"), &[removed], b"key packages"].concat();
    assert_eq!(mls_signer_seed(&state(0)), Some([0x5A; 32]));
    assert_eq!(mls_credential(&state(0)), Some(b"the credential".to_vec()), "control: not removed, carried");
    assert_eq!(mls_credential(&state(1)), None, "removed: never carried back");
    assert_eq!(mls_signer_seed(&state(1)), Some([0x5A; 32]), "its seed still read (the history's)");
    assert_eq!(mls_credential(&mls_state([0x5A; 32])), None, "a state cut short: nothing");
    assert_eq!(mls_credential(b"not a state"), None);
}

/// THE ACCOUNT's PRE-TREE EPOCHS KEPT (`AccountEpochSecrets`, K8.6 6c — what `m/` is sealed and opened with): its MLS
/// epochs, oldest first, never a generation (2^24 and above) nor a space's; to the home site only.
#[test]
fn the_accounts_kept_mls_epochs_are_given_to_its_home_alone() {
    let mut m = provisioned(APP);
    let me = public(ALICE);
    assert!(keep_epoch(&mut m, &me, None, 3, &[3; 32]) && keep_epoch(&mut m, &me, None, 1, &[1; 32]));
    assert!(keep_epoch(&mut m, &me, None, FIRST_GENERATION + 5, &[9; 32]), "a generation of the tree");
    assert!(keep_epoch(&mut m, &me, Some([0x5A; 32]), 2, &[2; 32]), "a space's epoch");
    assert_eq!(serve(&mut m, Request::AccountEpochSecrets { below: u64::MAX }, APP), Answer::EpochSecrets { epochs: vec![(1, [1; 32]), (3, [3; 32])] });
    assert_eq!(serve(&mut m, Request::AccountEpochSecrets { below: 3 }, APP), Answer::EpochSecrets { epochs: vec![(1, [1; 32])] }, "below");
    assert_eq!(account_mls_epochs(&m, &me).last(), Some(&(3, [3; 32])), "the node's the same: the last is 3");
    assert!(matches!(serve(&mut m, Request::AccountEpochSecrets { below: u64::MAX }, OTHER), Answer::Refused(_)), "another site: no epochs");
}

/// 10-29, live v452: the owner's MLS-era device unlocked on a new build, and a seed was MINTED (`DeviceMember` with the
/// page's fresh bytes) before the hand-over carried its MLS state — the device's credential names its MLS signer's key,
/// so the minted seed was never placed and every account write was refused. The signer's seed, once held, is the one.
#[test]
fn an_mls_device_keeps_its_signer_seed_though_one_was_minted_first() {
    let mut m = Map::default();
    assert_eq!(provision(&mut m, ALICE, ALICE_DID, ALICE_PIN, APP), alice());
    assert_eq!(serve(&mut m, Request::DeviceMember { fresh: [0x11; 32] }, APP), Answer::DeviceMember { seed: [0x11; 32] }, "nothing held: the fresh one kept");
    assert_eq!(serve(&mut m, Request::MlsSave { space: None, state: mls_state([0x5A; 32]), epoch: 3, secret: [3; 32] }, APP), Answer::MlsSaved);
    assert_eq!(serve(&mut m, Request::DeviceMember { fresh: [0x22; 32] }, APP), Answer::DeviceMember { seed: [0x5A; 32] }, "the signer's seed, the key its credential names");
    assert_eq!(upkeep_device_seed(&m, &public(ALICE)), Some([0x5A; 32]), "the node's the same");
}

/// The seed the member moved from (`DeviceSeedKeep`, the hand-over) replaces one MINTED here meanwhile — a page asked
/// before the hand-over carried it (10-29) — never one carried before.
#[test]
fn a_carried_seed_replaces_one_minted_here_never_one_carried() {
    let mut m = Map::default();
    assert_eq!(provision(&mut m, ALICE, ALICE_DID, ALICE_PIN, APP), alice());
    assert_eq!(serve(&mut m, Request::DeviceMember { fresh: [0x11; 32] }, APP), Answer::DeviceMember { seed: [0x11; 32] });
    assert_eq!(serve(&mut m, Request::DeviceSeedKeep { seed: [0x33; 32] }, APP), Answer::DeviceMember { seed: [0x33; 32] }, "the carried one replaces the minted one");
    assert_eq!(serve(&mut m, Request::DeviceMember { fresh: [0x44; 32] }, APP), Answer::DeviceMember { seed: [0x33; 32] }, "and is kept");
    assert_eq!(serve(&mut m, Request::DeviceSeedKeep { seed: [0x55; 32] }, APP), Answer::Refused(Why::NotThisKey), "a carried one is never replaced");
    assert_eq!(serve(&mut m, Request::DeviceMember { fresh: [0x66; 32] }, APP), Answer::DeviceMember { seed: [0x33; 32] });
}

/// THE NODE's DEBUG TRACE: lines kept in order, the oldest dropped past the cap, answered whole (`UpkeepTrace`).
#[test]
fn the_nodes_trace_keeps_the_last_lines_and_answers_them() {
    let mut m = Map::default();
    upkeep_trace(&mut m, &["first".into()]);
    for i in 0..TRACE_CAP {
        upkeep_trace(&mut m, &[format!("line {i}")]);
    }
    match serve(&mut m, Request::UpkeepTrace, APP) {
        Answer::Trace { lines } => {
            assert_eq!(lines.len(), TRACE_CAP);
            assert!(!lines.iter().any(|l| l.ends_with(" first")), "the oldest dropped");
            assert!(lines.last().unwrap().ends_with(&format!("line {}", TRACE_CAP - 1)), "the newest last");
        }
        other => panic!("{other:?}"),
    }
}

/// THE ACCOUNTS ON THIS NODE (`Accounts`, no PIN — what a login lists, so a PIN goes only to the build holding the
/// account chosen): each account provisioned is listed once — a second member of the same account (another device's
/// PIN) adds no second entry.
#[test]
fn the_accounts_here_are_listed_once_each_without_a_pin() {
    let mut m = Map::default();
    assert!(matches!(serve(&mut m, Request::Accounts, APP), Answer::Accounts { ref dids } if dids.is_empty()), "none yet");
    let (a, b) = ([0xA1; 32], [0xB2; 32]);
    assert!(matches!(serve(&mut m, Request::Provision { seed: [1; 32], did: a, pin: "111111".into(), data: vec![] }, APP), Answer::Unlocked { .. }));
    assert!(matches!(serve(&mut m, Request::Provision { seed: [2; 32], did: b, pin: "222222".into(), data: vec![] }, APP), Answer::Unlocked { .. }));
    assert!(matches!(serve(&mut m, Request::Provision { seed: [3; 32], did: a, pin: "333333".into(), data: vec![] }, APP), Answer::Unlocked { .. }));
    let Answer::Accounts { dids } = serve(&mut m, Request::Accounts, APP) else { panic!("accounts") };
    assert_eq!(dids, vec![a, b], "each once, as provisioned");
}

/// A SESSION OPENED is a member the node upkeeps — at once, before any page hands anything over (10-30: a page that
/// closed right after logging in left its node never knowing the member). Control: none before.
#[test]
fn a_member_is_upkept_from_its_first_session() {
    let mut m = Map::default();
    assert!(upkeep_members(&m).is_empty(), "control: nobody yet");
    let Answer::Unlocked { public, .. } = serve(&mut m, Request::Provision { seed: [7; 32], did: [8; 32], pin: "123456".into(), data: vec![] }, APP) else { panic!("unlocked") };
    assert_eq!(upkeep_members(&m), vec![public], "enlisted as its session opened");
}

#[test]
fn an_unregistered_builds_accounts_are_kept_listed_by_build() {
    let mut m = provisioned(APP);
    assert_eq!(serve(&mut m, Request::ParkedAccounts, APP), Answer::Parked { builds: vec![] });
    let (a, b) = ([1u8; 32], [2u8; 32]);
    serve(&mut m, Request::Park { prior: "k1:c1".into(), dids: Some(vec![a]) }, APP);
    serve(&mut m, Request::Park { prior: "k2:c2".into(), dids: None }, APP);
    // Kept again (swept again): replaced, never a second entry; "cannot say" kept as such (FOUNDATION B1).
    let got = serve(&mut m, Request::Park { prior: "k1:c1".into(), dids: Some(vec![b]) }, APP);
    assert_eq!(got, Answer::Parked { builds: vec![("k2:c2".into(), None), ("k1:c1".into(), Some(vec![b]))] });
}

#[test]
fn a_build_in_use_by_a_login_is_reported_for_ten_wake_ups() {
    let mut m = provisioned(APP);
    let wakeups = |m: &mut Map, n: u64| m.set_secret(UPKEEP_WAKEUPS, &n.to_le_bytes());
    wakeups(&mut m, 5);
    assert_eq!(serve(&mut m, Request::InUseBuilds, APP), Answer::InUse { priors: vec![] });
    assert_eq!(serve(&mut m, Request::Using { prior: "k1:c1".into() }, APP), Answer::InUse { priors: vec!["k1:c1".into()] });
    wakeups(&mut m, 8);
    serve(&mut m, Request::Using { prior: "k1:c1".into() }, APP);
    wakeups(&mut m, 17);
    assert_eq!(serve(&mut m, Request::InUseBuilds, APP), Answer::InUse { priors: vec!["k1:c1".into()] }, "9 wake-ups after the last mark: in use");
    wakeups(&mut m, 18);
    assert_eq!(serve(&mut m, Request::InUseBuilds, APP), Answer::InUse { priors: vec![] }, "10 after: no longer");
}

/// THE TRACE RING: at most TRACE_CAP lines, the oldest let go first, in order across its chunks; one call adds lines of
/// its own wake-up and time.
#[test]
fn the_trace_keeps_its_newest_lines_in_order() {
    let mut h = Map::default();
    for i in 0..3100 {
        upkeep_trace(&mut h, &[format!("line {i}")]);
    }
    let lines = upkeep_trace_lines(&h);
    assert_eq!(lines.len(), TRACE_CAP);
    assert!(lines.last().unwrap().ends_with("line 3099"), "newest last: {:?}", lines.last());
    let nums: Vec<usize> = lines.iter().map(|l| l.rsplit(' ').next().unwrap().parse().unwrap()).collect();
    assert!(nums.windows(2).all(|w| w[1] == w[0] + 1), "in order, none lost between chunks");
    upkeep_trace(&mut h, &["a".into(), "b".into()]);
    assert!(upkeep_trace_lines(&h).ends_with(&["w0 t0 a".to_string(), "w0 t0 b".to_string()]));
}

/// THIS DEVICE's OWN CREDENTIAL KEPT (`DeviceCredKeep`, `DeviceCred`, 11-06): what a page lists its device again by when
/// its card is unmarked or does not list it — kept only when it is THIS member's, of the session's account; read back;
/// a newer one (a rotation credentials it again) replaces it. Controls: another node's or another account's is refused;
/// another site reads nothing.
#[test]
fn a_device_keeps_its_own_credential_and_only_its_own() {
    let mut m = Map::default();
    assert_eq!(provision(&mut m, ALICE, ALICE_DID, ALICE_PIN, APP), alice());
    assert_eq!(serve(&mut m, Request::DeviceCred, APP), Answer::DeviceCred { cred: None }, "none kept yet");
    let mine = credential(&ALICE_DID, &public(ALICE), &[0x5A; 32], &[0x0E; 32]);
    assert_eq!(serve(&mut m, Request::DeviceCredKeep { cred: mine.clone() }, APP), Answer::DeviceCred { cred: Some(mine.clone()) });
    assert_eq!(serve(&mut m, Request::DeviceCred, APP), Answer::DeviceCred { cred: Some(mine.clone()) }, "read back");
    let again = credential(&ALICE_DID, &public(ALICE), &[0x5A; 32], &[0x0F; 32]);
    assert_eq!(serve(&mut m, Request::DeviceCredKeep { cred: again.clone() }, APP), Answer::DeviceCred { cred: Some(again.clone()) }, "a newer one replaces it");
    let other_node = credential(&ALICE_DID, &public(BOB), &[0x5A; 32], &[0x0E; 32]);
    assert_eq!(serve(&mut m, Request::DeviceCredKeep { cred: other_node }, APP), Answer::Refused(Why::NotThisKey), "control: another node's");
    let other_did = credential(&[0xD2; 32], &public(ALICE), &[0x5A; 32], &[0x0E; 32]);
    assert_eq!(serve(&mut m, Request::DeviceCredKeep { cred: other_did }, APP), Answer::Refused(Why::NotThisKey), "control: another account's");
    let mut forged = again.clone();
    *forged.last_mut().unwrap() ^= 1;
    assert_eq!(serve(&mut m, Request::DeviceCredKeep { cred: forged }, APP), Answer::Refused(Why::NotThisKey), "control: a signature that does not hold");
    assert!(matches!(serve(&mut m, Request::DeviceCred, OTHER), Answer::Refused(_)), "control: another site reads nothing");
    assert_eq!(serve(&mut m, Request::DeviceCred, APP), Answer::DeviceCred { cred: Some(again) });
}

/// A READ MISSING A SPACE's EPOCH KEY IS NOTED FOR THE NODE (G2c 3c — the page's history-gap listener asked the members
/// itself): `TableKeyAt` of a space's epoch not held answers `NoEpoch` and notes `(space, epoch)` — the highest per space,
/// written only when it moves — for the node's history step. CONTROLS: an epoch held, the newest asked (`None`), the
/// account's own table: nothing noted.
#[test]
fn a_read_missing_a_space_key_notes_it_for_the_node() {
    let mut m = provisioned(APP);
    let me = public(ALICE);
    let sp = [0x5E; 32];
    assert!(hold_epoch(&mut m, &me, Some(sp), 3, &[3; 32]));
    assert!(write_epoch(&mut m, &me, Some(sp), Some(3)));
    let at = |m: &mut Map, epoch: Option<u64>, space: Option<[u8; 32]>| serve(m, Request::TableKeyAt { table: "notes".into(), epoch, space }, APP);
    assert!(matches!(at(&mut m, Some(3), Some(sp)), Answer::TableKeyAt { .. }), "control: held");
    assert!(matches!(at(&mut m, None, Some(sp)), Answer::TableKeyAt { .. }), "control: the mark (None)");
    assert_eq!(at(&mut m, Some(9), None), Answer::Refused(Why::NoEpoch), "control: the account's");
    assert!(upkeep_key_missing(&m, &me).is_empty(), "controls: nothing noted");
    assert_eq!(at(&mut m, Some(5), Some(sp)), Answer::Refused(Why::NoEpoch));
    assert_eq!(upkeep_key_missing(&m, &me), vec![(sp, 5)], "a space's epoch not held: noted");
    at(&mut m, Some(4), Some(sp));
    assert_eq!(upkeep_key_missing(&m, &me), vec![(sp, 5)], "a lower one: covered");
    at(&mut m, Some(8), Some(sp));
    assert_eq!(upkeep_key_missing(&m, &me), vec![(sp, 8)], "a higher one: the bound moves");
}

/// THE STEPS THE NODE's LIMIT DROPS ARE SAID (12-19: "2 of the node's steps dropped before a page read them" — a page
/// guessed a loss from a gap in the numbers): a case recorded again is re-numbered, its old number a gap with NOTHING
/// lost — `dropped` empty; past the newest 128, the dropped numbers said, in order.
#[test]
fn the_steps_the_node_s_limit_drops_are_said_and_a_renumbered_case_is_not_a_drop() {
    let mut m = Map::default();
    let me = [0x4D; KEY_LEN];
    let step = |space: u8, why: &str| Decided { space: [space; 32], did: String::new(), q: [0; 16], at: 1, step: "keys-short".into(), why: why.into(), seq: 0 };
    let dropped = |m: &Map| match upkeep_status(m, Some(&me)) {
        Answer::Upkeep { dropped, .. } => dropped,
        x => panic!("{x:?}"),
    };
    // A case, another space's, the first case again: re-numbered (seq 3), its seq 1 a gap.
    upkeep_decide(&mut m, &me, step(1, "a"));
    upkeep_decide(&mut m, &me, step(1, "b"));
    upkeep_decide(&mut m, &me, step(1, "a"));
    let seqs: Vec<u64> = upkeep_decided(&m, &me).iter().map(|d| d.seq).collect();
    assert_eq!(seqs, vec![2, 3], "re-numbered: a gap at 1");
    assert_eq!(dropped(&m), Vec::<u64>::new(), "…and nothing dropped");
    for i in 0..128 {
        upkeep_decide(&mut m, &me, step(2, &format!("c{i}")));
    }
    assert_eq!(upkeep_decided(&m, &me).len(), 128);
    assert_eq!(dropped(&m), vec![2, 3], "the limit's drops said, by number");
}

/// ANOTHER SITE's QUESTIONS: it is told of the accounts it holds, is logged in to or was granted something of, and keeps
/// its own list of earlier builds; the node's trace is the upkeep site's. CONTROL: the upkeep site is told of every one.
#[test]
fn another_site_is_told_only_of_its_own() {
    let mut m = provisioned(APP);
    assert_eq!(provision(&mut m, BOB, BOB_DID, BOB_PIN, OTHER), bob());
    let accounts = |m: &mut Map, app| match serve(m, Request::Accounts, app) {
        Answer::Accounts { dids } => dids,
        x => panic!("{x:?}"),
    };
    assert_eq!(accounts(&mut m, APP), vec![ALICE_DID, BOB_DID], "the upkeep site: all");
    assert_eq!(accounts(&mut m, OTHER), vec![BOB_DID], "its own member's");
    assert_eq!(accounts(&mut m, [0x77; 32]), Vec::<[u8; 32]>::new(), "a site with none");
    // Logged in to Alice there by her PIN: hers too.
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(accounts(&mut m, OTHER), vec![ALICE_DID, BOB_DID]);

    let parked = |builds: Vec<(&str, Option<Vec<[u8; 32]>>)>| Answer::Parked { builds: builds.into_iter().map(|(p, d)| (p.to_string(), d)).collect() };
    serve(&mut m, Request::Park { prior: "k1:c1".into(), dids: Some(vec![ALICE_DID]) }, APP);
    assert_eq!(serve(&mut m, Request::ParkedAccounts, OTHER), parked(vec![]));
    assert_eq!(serve(&mut m, Request::Park { prior: "k1:c1".into(), dids: Some(vec![]) }, OTHER), parked(vec![("k1:c1", Some(vec![]))]));
    assert_eq!(serve(&mut m, Request::ParkedAccounts, APP), parked(vec![("k1:c1", Some(vec![ALICE_DID]))]), "the other's word changed nothing");

    assert_eq!(serve(&mut m, Request::UpkeepTrace, OTHER), Answer::Refused(Why::NotHome));
    assert!(matches!(serve(&mut m, Request::UpkeepTrace, APP), Answer::Trace { .. }));
}

/// What a site has kept is bounded: a build's name, how many builds, how many marked in use — and one site's marks never
/// push another's out.
#[test]
fn what_a_site_has_kept_is_bounded() {
    let mut m = provisioned(APP);
    let long = "x".repeat(PRIOR_MAX + 1);
    assert_eq!(serve(&mut m, Request::Park { prior: long.clone(), dids: None }, APP), Answer::Refused(Why::NotSaved));
    assert_eq!(serve(&mut m, Request::Using { prior: long }, APP), Answer::Refused(Why::NotSaved));
    for i in 0..PARKED_MAX + 3 {
        serve(&mut m, Request::Park { prior: format!("k{i}"), dids: None }, APP);
    }
    let Answer::Parked { builds } = serve(&mut m, Request::ParkedAccounts, APP) else { panic!("parked") };
    assert_eq!((builds.len(), builds[0].0.as_str()), (PARKED_MAX, "k3"), "the oldest let go");
    serve(&mut m, Request::Using { prior: "mine".into() }, APP);
    for i in 0..IN_USE_MAX + 3 {
        serve(&mut m, Request::Using { prior: format!("k{i}") }, OTHER);
    }
    let Answer::InUse { priors } = serve(&mut m, Request::InUseBuilds, OTHER) else { panic!("in use") };
    assert_eq!(priors.len(), IN_USE_MAX + 1);
    assert!(priors.contains(&"mine".to_string()), "another site's mark stays");
}

/// WRONG PINS ON ANOTHER SITE never lock an account on its home site; every other site shares one count. CONTROL: five
/// at home lock it there. The account's words start both again.
#[test]
fn wrong_pins_elsewhere_do_not_lock_the_home_site() {
    let mut m = provisioned(APP);
    let third = [0x77; 32];
    for (n, app) in [OTHER, third, OTHER, third].into_iter().enumerate() {
        assert_eq!(unlock(&mut m, "000000", app), Answer::WrongPin { tries_left: MAX_TRIES - 1 - n as u8 }, "one count for them all");
    }
    assert_eq!(unlock(&mut m, "000000", OTHER), Answer::Locked);
    assert_eq!(unlock(&mut m, ALICE_PIN, third), Answer::Locked, "locked on every other site");
    assert_eq!(unlock(&mut m, "000000", APP), Answer::WrongPin { tries_left: MAX_TRIES - 1 }, "at home: its own count");
    assert_eq!(unlock(&mut m, ALICE_PIN, APP), alice());
    // A right PIN at home takes one of theirs back too, no more.
    assert_eq!(unlock(&mut m, "000000", OTHER), Answer::Locked);
    for _ in 0..MAX_TRIES {
        let _ = unlock(&mut m, "000000", APP);
    }
    assert_eq!(unlock(&mut m, ALICE_PIN, APP), Answer::Locked, "control: five at home lock it there");
    assert_eq!(provision(&mut m, [0x31; 32], ALICE_DID, "555555", APP), opened([0x31; 32], ALICE_DID));
    assert_eq!(unlock(&mut m, "000000", APP), Answer::WrongPin { tries_left: MAX_TRIES - 1 });
    assert_eq!(unlock(&mut m, "000000", OTHER), Answer::WrongPin { tries_left: MAX_TRIES - 1 });
}

/// THE ACCOUNT PROVEN by its key log's first event: seeds that are its own make its member even where another was made
/// under its name before — whose PIN and session then open nothing. CONTROLS: the same seeds without it, another
/// account's event, and seeds the event does not name are refused.
#[test]
fn the_key_logs_first_event_proves_an_account_s_seeds() {
    use craftworks_idlog_contract::{commit, Event, Log};
    let (names, data, key) = ([0x61; 32], [0x62; 32], [0x63; 32]);
    let first = |names: [u8; 32]| Event::signed(0, [0; 32], &key, commit(&public([0x64; 32])), public(names), [0; 32], vec![]).unwrap();
    let (event, other) = (first(names), first([0x65; 32]));
    let did = event.id();
    let log = |e: &Event| Log { events: vec![e.clone()] }.encode();
    let ask = |m: &mut Map, seed: u8, pin: &str, data: Vec<u8>, app| serve(m, Request::Provision { seed: [seed; 32], did, pin: pin.into(), data }, app);

    let mut m = Map::default();
    assert!(matches!(ask(&mut m, 1, "111111", vec![0xEE; 32], OTHER), Answer::Unlocked { .. }), "one made here before, unproven");
    let seeds = [names, data].concat();
    assert_eq!(ask(&mut m, 2, "222222", seeds.clone(), APP), Answer::Refused(Why::NotTheAccount), "control: no proof");
    assert_eq!(ask(&mut m, 2, "222222", [&seeds[..], &log(&other)].concat(), APP), Answer::Refused(Why::BadDataKey), "another account's event");
    let not_its = [&[0xEE; 32][..], &data, &log(&event)].concat();
    assert_eq!(ask(&mut m, 2, "222222", not_its, APP), Answer::Refused(Why::BadDataKey), "seeds it does not name");

    let Answer::Unlocked { public: p, .. } = ask(&mut m, 2, "222222", [&seeds[..], &log(&event)].concat(), APP) else { panic!("proven") };
    assert_eq!(p, public([2; 32]));
    assert_eq!(who(&mut m, OTHER), Answer::Refused(Why::NoSession), "the one before is out");
    assert_eq!(pick(&mut m, did, "111111", APP), Answer::WrongPin { tries_left: MAX_TRIES - 1 });
    assert!(matches!(pick(&mut m, did, "222222", APP), Answer::Unlocked { .. }));
    // The account's from here on, with the proof or without; never the one's before.
    assert!(matches!(ask(&mut m, 3, "333333", seeds.clone(), APP), Answer::Unlocked { .. }));
    assert_eq!(ask(&mut m, 4, "444444", vec![0xEE; 32], OTHER), Answer::Refused(Why::NotTheAccount));

    // One seed until the first rotation, given twice: kept as one.
    let mut m = Map::default();
    let e = first(names);
    assert!(matches!(ask(&mut m, 5, "555555", [&names[..], &names, &log(&e)].concat(), APP), Answer::Unlocked { .. }));
    assert_eq!(member(&m, &public([5; 32])).map(|a| (a.data, a.names)), Some((Some(names), None)));
}

/// A NOTICE is signed as a vouch is (the member's key, its home site), and is that person's word to that person: another
/// sender, recipient, kind, time or credential is not what was signed.
#[test]
fn a_notice_is_its_senders_word_to_one_person() {
    let mut m = provisioned(APP);
    let node = public(ALICE);
    let msg = notice_message(&ALICE_DID, &BOB_DID, "friend", 7, "");
    let Answer::Signed { sig } = serve(&mut m, Request::VouchSign { message: msg.clone() }, APP) else { panic!("signed") };
    assert!(notice_ok(&node, &sig, &msg));
    assert!(!notice_ok(&public(BOB), &sig, &msg), "another device");
    for other in [
        notice_message(&BOB_DID, &BOB_DID, "friend", 7, ""),
        notice_message(&ALICE_DID, &ALICE_DID, "friend", 7, ""),
        notice_message(&ALICE_DID, &BOB_DID, "unfriend", 7, ""),
        notice_message(&ALICE_DID, &BOB_DID, "friend", 8, ""),
        notice_message(&ALICE_DID, &BOB_DID, "frien", 7, "d"),
    ] {
        assert!(!notice_ok(&node, &sig, &other));
    }
    assert_eq!(unlock(&mut m, ALICE_PIN, OTHER), alice());
    assert_eq!(serve(&mut m, Request::VouchSign { message: msg }, OTHER), Answer::Refused(Why::NotHome));
}
