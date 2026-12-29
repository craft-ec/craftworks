//! The account's devices: their credentials, their cards, and the keys their group agrees on.
use super::*;

#[wasm_bindgen]
impl CraftworksCore {
    /// THIS DEVICE's CREDENTIAL (K8.6, `craftworks_account::device_credential`): its node key and its member in the
    /// account's tree, signed with the key log's current owner key from the words. The key log read first.
    pub fn device_credential(&self, idlog_code: &[u8], did: &[u8], words: &[u8], node: &[u8], member: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        let did = b32(did)?;
        let log = self.log_of(idlog_code, &did, words)?;
        let c = account::device_credential(&did, &log, words, &b32(node)?, &b32(member)?).ok_or_else(|| err("these are not this account's current recovery words".into()))?;
        Ok(js_sys::Uint8Array::from(&c[..]))
    }

    /// The account's DEVICES contract with these credentials (each device puts its own: the node keeps the union).
    pub fn devices_put(&mut self, devices_code: &[u8], idlog_code: &[u8], did: &[u8], creds: js_sys::Array) -> Result<JsValue, JsValue> {
        let did = b32(did)?;
        self.put_obj(&account::devices_put(devices_code, idlog_code, &did, &bytes_list(&creds)))
    }

    /// The account's devices NOW — the one resolution (`craftworks_account::devices`, the node's too): its devices
    /// contract (when read: `got`) on the key log's current key, else its CARD's credentials (`card`: bytes each).
    /// Node keys, hex. The key log read first.
    pub fn account_devices(&self, devices_code: &[u8], idlog_code: &[u8], did: &[u8], card: js_sys::Array) -> Result<js_sys::Array, JsValue> {
        let did = b32(did)?;
        let dev = account::devices_put(devices_code, idlog_code, &did, &[]).id_bytes;
        let contract = match self.0.got(&dev) {
            Some(st) => Some(craftworks_devices_contract::decode(st).ok_or_else(|| err("the account's devices do not read".into()))?),
            None => None,
        };
        let id = account::idlog_put(idlog_code, &did, None).id_bytes;
        let st = self.0.got(&id).ok_or_else(|| err("the account's key log has not been read".into()))?;
        let log = craftworks_idlog_contract::read(&did, st).ok_or_else(|| err("the account's key log does not verify".into()))?;
        Ok(account::devices(&did, &log, contract.as_deref(), &bytes_list(&card)).iter().map(|n| JsValue::from(hex(n))).collect())
    }

    /// A member's DEVICES, one STEP (`craftworks_account::devices_step`, the node's too): their key log and devices
    /// contract as read here (`got`), their card's credentials (`card`: null — not read) and whether it says they
    /// have a contract (`marked`); `asked`: the contract was asked for. → JSON `{ "readDevices": true }` (ask it, then
    /// step again) or `{ "devices": [hex], "unread": why | null }`.
    pub fn account_devices_step(&self, devices_code: &[u8], idlog_code: &[u8], did: &[u8], card: JsValue, marked: bool, asked: bool) -> Result<String, JsValue> {
        let did = b32(did)?;
        let log = self.0.got(&account::idlog_put(idlog_code, &did, None).id_bytes).and_then(|st| craftworks_idlog_contract::read(&did, st));
        let dev = account::devices_put(devices_code, idlog_code, &did, &[]).id_bytes;
        let contract = asked.then(|| self.0.got(&dev).and_then(craftworks_devices_contract::decode));
        let creds = (!card.is_null() && !card.is_undefined()).then(|| bytes_list(&js_sys::Array::from(&card)));
        Ok(match account::devices_step(&did, log.as_ref(), creds.as_deref().map(|c| (c, marked)), contract.as_ref().map(|c| c.as_deref())) {
            account::DevicesStep::ReadDevices => serde_json::json!({ "readDevices": true }),
            account::DevicesStep::Done { devices, unread } => serde_json::json!({ "devices": devices.iter().map(|n| hex(n)).collect::<Vec<_>>(), "unread": unread }),
        }
        .to_string())
    }

    /// EVERY DEVICE the account has had (`craftworks_account::devices_ever`), its devices contract read (`got`):
    /// node keys, hex. Empty where the contract was not read.
    /// THE CREDENTIALS an account's devices are read from — `craftworks_account::device_creds`, the node's choice
    /// (`account_round`): its devices contract as held here ONLY where its card's `devices` mark lists it (`marked`;
    /// FOUNDATION §2 "NO READ IN CASE"), else its CARD's (`card`: bytes each; null — the card not read). None: its
    /// key log not held here, or the card's way with the card not read.
    pub(crate) fn device_creds_held(&self, devices_code: &[u8], idlog_code: &[u8], did: &[u8; 32], card: &JsValue, marked: bool) -> Result<Option<(craftworks_idlog_contract::Log, Vec<Vec<u8>>)>, JsValue> {
        let lid = account::idlog_put(idlog_code, did, None).id_bytes;
        let Some(lst) = self.0.got(&lid) else { return Ok(None) };
        let log = craftworks_idlog_contract::read(did, lst).ok_or_else(|| err("the account's key log does not read".into()))?;
        let contract = match marked.then(|| self.0.got(&account::devices_put(devices_code, idlog_code, did, &[]).id_bytes)).flatten() {
            Some(st) => Some(craftworks_devices_contract::decode(st).ok_or_else(|| err("the account's devices do not read".into()))?),
            None => None,
        };
        let card = (!card.is_null() && !card.is_undefined()).then(|| bytes_list(&js_sys::Array::from(card)));
        let (creds, from_contract) = account::device_creds(did, &log, contract.as_deref(), card.as_deref().unwrap_or(&[]));
        if !from_contract && card.is_none() {
            return Ok(None);
        }
        let creds = creds.to_vec();
        Ok(Some((log, creds)))
    }
    /// THE ACCOUNT TREE's MEMBERS (`craftworks_account::device_members`, K8.5): the group key each current
    /// credential of the account's devices names — over the credentials `device_creds_held` chooses (`card`,
    /// `marked`: its card's credentials and its `devices` mark). → `[member hex…]`.
    pub fn account_device_members(&self, devices_code: &[u8], idlog_code: &[u8], did: &[u8], card: JsValue, marked: bool) -> Result<js_sys::Array, JsValue> {
        let did = b32(did)?;
        let Some((log, creds)) = self.device_creds_held(devices_code, idlog_code, &did, &card, marked)? else { return Ok(js_sys::Array::new()) };
        Ok(account::device_members(&did, &log, &creds).iter().map(|n| JsValue::from(hex(n))).collect())
    }
    /// A card's SUPERSEDED member (K8.7, `account::beekem_superseded`): its `beekem-was/<n>` value checked against the
    /// DID's key log (read first) — signed by a data key it HAD, not the head's. → JSON `{ id, leaf }` or `{ why }`.
    pub fn beekem_superseded(&self, idlog_code: &[u8], did: &[u8], value: &str) -> String {
        let Ok(did) = <[u8; 32]>::try_from(did) else { return json!({ "why": "a DID is 32 bytes" }).to_string() };
        let lid = account::idlog_put(idlog_code, &did, None).id_bytes;
        let Some(log) = self.0.got(&lid).and_then(|st| craftworks_idlog_contract::read(&did, st)) else { return json!({ "why": "its key log not read" }).to_string() };
        match account::beekem_superseded(&did, &log, value.as_bytes()) {
            Ok((id, leaf)) => json!({ "id": hex(&id), "leaf": hex(&leaf) }).to_string(),
            Err(why) => json!({ "why": why }).to_string(),
        }
    }
    /// A MEMBER BOUND BY ITS ADD (#68, `account::beekem_bound`, the node's too): the `b/<member>` row's value checked
    /// against its DID's key log (read first: `beekem_binding_did` names it) — signed by a data key the log named.
    /// → JSON `{ did, id, leaf, current }` or `{ why }`.
    pub fn beekem_bound(&self, idlog_code: &[u8], value: &str) -> String {
        let Some(did) = account::beekem_binding_did(value.as_bytes()) else { return json!({ "why": "not a member's credential" }).to_string() };
        let lid = account::idlog_put(idlog_code, &did, None).id_bytes;
        let Some(log) = self.0.got(&lid).and_then(|st| craftworks_idlog_contract::read(&did, st)) else { return json!({ "why": "its key log not read" }).to_string() };
        match account::beekem_bound(&did, &account::data_keys(&log), value.as_bytes()) {
            Ok((id, leaf, current)) => json!({ "did": account::did(&did), "id": hex(&id), "leaf": hex(&leaf), "current": current }).to_string(),
            Err(why) => json!({ "why": why }).to_string(),
        }
    }
    /// THE ACCOUNT's DEVICES NOW (K8.6: the account's status, no MLS group): each credential on the key log's CURRENT
    /// key — `{ node, member, cred }` (hex), by node — and the log's `seq` (it moves with every removal): the one
    /// resolution (`craftworks_account::devices_now`, the node's too) over its devices contract where its card's
    /// mark lists it (`marked`), else its card's credentials (`card`). `null` until its key log is read here — and,
    /// the card's way, its card (`card` null).
    pub fn account_devices_now(&self, devices_code: &[u8], idlog_code: &[u8], did: &[u8], card: JsValue, marked: bool) -> Result<JsValue, JsValue> {
        let did = b32(did)?;
        let Some((log, creds)) = self.device_creds_held(devices_code, idlog_code, &did, &card, marked)? else { return Ok(JsValue::NULL) };
        let devices: Vec<serde_json::Value> = craftworks_devices_contract::current(&did, &log, &creds)
            .into_iter()
            .filter_map(|(node, c)| craftworks_identity::read_credential(&c).map(|(_, _, _, member)| serde_json::json!({ "node": hex(&node), "member": hex(&member), "cred": hex(&c) })))
            .collect();
        // (`data`: the key log head's data key — K8.7: a device whose own is not it learns of a rotation.)
        // (`since`: the seq of the event that brought the head's data key — the ROTATION's, which names the seed sealed for
        // the devices that stay; a later change of words keeps the key and moves the head.)
        let since = log.events.iter().find(|e| e.data == log.head().data).map(|e| e.seq).unwrap_or(0);
        Ok(JsValue::from(serde_json::json!({ "seq": log.head().seq, "data": hex(&log.head().data), "since": since, "devices": devices }).to_string()))
    }
    /// EVERY DEVICE THE ACCOUNT TREE EVER HAD (`craftworks_account::device_members_ever`): whose operations count as
    /// authored — over the credentials `device_creds_held` chooses (the node's, `account_round`). → `[member hex…]`.
    pub fn account_device_members_ever(&self, devices_code: &[u8], idlog_code: &[u8], did: &[u8], card: JsValue, marked: bool) -> Result<js_sys::Array, JsValue> {
        let did = b32(did)?;
        let Some((log, creds)) = self.device_creds_held(devices_code, idlog_code, &did, &card, marked)? else { return Ok(js_sys::Array::new()) };
        Ok(account::device_members_ever(&did, &log, &creds).iter().map(|n| JsValue::from(hex(n))).collect())
    }
    /// THE MLS BRIDGE OPEN (`account::mls_bridge_open`, the node's rule): every device the account ever credentialed
    /// is current — over the credentials `device_creds_held` chooses; false while they are not held here.
    pub fn account_mls_bridge_open(&self, devices_code: &[u8], idlog_code: &[u8], did: &[u8], card: JsValue, marked: bool) -> Result<bool, JsValue> {
        let did = b32(did)?;
        let Some((log, creds)) = self.device_creds_held(devices_code, idlog_code, &did, &card, marked)? else { return Ok(false) };
        Ok(account::mls_bridge_open(&did, &log, &creds))
    }
    /// A GENERATION's ESCROW (K8.5): its secret sealed to the account's encryption key (its key log's head) — any
    /// device seals it, only the words open it (`escrow_open`). `eph`: 32 fresh random bytes, the page's.
    pub fn account_escrow(&self, idlog_code: &[u8], did: &[u8], secret: &[u8], eph: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        let did = b32(did)?;
        let lid = account::idlog_put(idlog_code, &did, None).id_bytes;
        let lst = self.0.got(&lid).ok_or_else(|| err("the account's key log is not held".into()))?;
        let log = craftworks_idlog_contract::read(&did, lst).ok_or_else(|| err("the account's key log does not read".into()))?;
        Ok(js_sys::Uint8Array::from(&account::escrow_seal(&log.head().enc, &b32(secret)?, b32(eph)?)[..]))
    }
    /// An escrow's secret, with the words (the pre-tree history's walk when the words change: `e/<epoch>` and each
    /// commit's escrowed next secret).
    pub fn account_escrow_open(entropy: &[u8], blob: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        let s = account::escrow_open(entropy, blob).ok_or_else(|| err("that escrow does not open with these words".into()))?;
        Ok(js_sys::Uint8Array::from(&s[..]))
    }
    /// THE WORDS' ENCRYPTION SEED (index 0: what an escrow opens with, `account::escrow_open`) — handed to the identity,
    /// which opens a words login's escrows and holds them (`AccountEscrowsOpen`, G2c 3d: the page opened and held each
    /// itself).
    pub fn account_words_enc(entropy: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        let s = account::enc_seed_at(entropy, 0).ok_or_else(|| err("these words do not make an encryption key".into()))?;
        Ok(js_sys::Uint8Array::from(&s[..]))
    }
    /// NEW WORDS: an escrow sealed for the old words, sealed again for the new (both in hand while they change) —
    /// the pre-tree history's (`e/<epoch>`, each MLS commit's escrowed next secret) as the tree's (`g/`).
    /// `eph`: 32 fresh random bytes, the page's.
    pub fn account_escrow_reseal(old: &[u8], new: &[u8], blob: &[u8], eph: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        let secret = account::escrow_open(old, blob).ok_or_else(|| err("that escrow does not open with the old words".into()))?;
        let enc = account::enc_public_at(new, 0).ok_or_else(|| err("new recovery entropy: 16 or 32 bytes".into()))?;
        Ok(js_sys::Uint8Array::from(&account::escrow_seal(&enc, &secret, b32(eph)?)[..]))
    }
    /// A DEVICE FROM BEFORE THE TREE: the credential its saved MLS state names (`identity::mls_credential` — no MLS
    /// code), carried into the account's devices list. None: not a saved MLS state.
    pub fn mls_state_credential(state: &[u8]) -> Option<js_sys::Uint8Array> {
        craftworks_identity::mls_credential(state).map(|c| js_sys::Uint8Array::from(&c[..]))
    }
    pub fn account_devices_ever(&self, devices_code: &[u8], idlog_code: &[u8], did: &[u8]) -> Result<js_sys::Array, JsValue> {
        let did = b32(did)?;
        let dev = account::devices_put(devices_code, idlog_code, &did, &[]).id_bytes;
        let Some(st) = self.0.got(&dev) else { return Ok(js_sys::Array::new()) };
        let creds = craftworks_devices_contract::decode(st).ok_or_else(|| err("the account's devices do not read".into()))?;
        Ok(account::devices_ever(&did, &creds).iter().map(|n| JsValue::from(hex(n))).collect())
    }

    /// WHO WROTE A SPACE's ROWS — the one map (`craftworks_account::writers`, the node's too): `members` JSON
    /// `[[did, [node hex…]]…]` (each member's current devices), `departed` JSON `[[node hex, row value]…]` (the
    /// space's `departed` table, each with who wrote it: a third, node hex or null). `ever` JSON as `members`: every
    /// device an account has had, where its devices contract was read. → JSON `[{ node, did, caps }]` (`caps`: table →
    /// seq, a departed writer's; null).
    pub fn space_writers(members: &str, departed: &str, ever: &str) -> Result<String, JsValue> {
        let sets = |j: &str, what: &str| -> Result<Vec<(String, Vec<[u8; 32]>)>, JsValue> {
            let v: Vec<(String, Vec<String>)> = serde_json::from_str(j).map_err(|e| err(format!("{what}: {e}")))?;
            Ok(v.into_iter().map(|(did, ns)| (did, ns.iter().filter_map(|h| craftworks_identity::unhex32(h)).collect())).collect())
        };
        let d: Vec<(String, String, Option<String>)> = serde_json::from_str(departed).map_err(|e| err(format!("departed: {e}")))?;
        let d: Vec<account::Departed> = d.into_iter().map(|(node, value, by)| account::Departed { node, value, by: by.and_then(|h| craftworks_identity::unhex32(&h)) }).collect();
        let out: Vec<serde_json::Value> = account::writers(&sets(members, "members")?, &d, &sets(ever, "ever")?).into_iter().map(|w| serde_json::json!({ "node": hex(&w.node), "did": w.did, "caps": w.caps })).collect();
        Ok(serde_json::Value::Array(out).to_string())
    }

    /// WHOSE DEVICES a space's tables are read from (`craftworks_account::reading_dids`, the node's too): `group`
    /// JSON `[did…]`, the space's owner. → JSON `[did…]`.
    pub fn reading_dids(group: &str, owner: Option<String>) -> Result<String, JsValue> {
        let g: Vec<String> = serde_json::from_str(group).map_err(|e| err(format!("group: {e}")))?;
        Ok(serde_json::to_string(&account::reading_dids(&g, owner.as_deref())).expect("a list encodes"))
    }
    /// THE WRITERS A TABLE IS READ FROM (`craftworks_account::table_writers`, the node's too): hex JSON lists of the
    /// members' devices, the writers bag's listed, the open list's writers for this table; `public`; `me`.
    pub fn table_writers(devices: &str, listed: &str, named: &str, public: bool, me: &str) -> Result<String, JsValue> {
        let hexes = |j: &str, what: &str| -> Result<Vec<[u8; 32]>, JsValue> { Ok(serde_json::from_str::<Vec<String>>(j).map_err(|e| err(format!("{what}: {e}")))?.iter().filter_map(|h| craftworks_identity::unhex32(h)).collect()) };
        let listed: std::collections::BTreeSet<[u8; 32]> = hexes(listed, "listed")?.into_iter().collect();
        let me = craftworks_identity::unhex32(me).unwrap_or([0; 32]);
        let out = account::table_writers(&hexes(devices, "devices")?, &listed, &hexes(named, "named")?, public, &me);
        Ok(serde_json::to_string(&out.iter().map(|n| hex(n)).collect::<Vec<_>>()).expect("a list encodes"))
    }

    /// The account's data key seed from the words' entropy (handed once to the identity delegate, never kept).
    pub fn data_seed(entropy: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        account::data_seed(entropy)
            .map(|d| js_sys::Uint8Array::from(&d[..]))
            .ok_or_else(|| err("recovery entropy: 16 or 32 bytes".into()))
    }

    /// The BIP39 words of 16 or 32 bytes of entropy.
    pub fn words_of(entropy: &[u8]) -> Result<String, JsValue> {
        account::words(entropy).ok_or_else(|| err("recovery entropy: 16 or 32 bytes".into()))
    }
}
