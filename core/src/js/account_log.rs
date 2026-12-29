//! The account: its recovery words, its key log and who is in it.
use super::*;

#[wasm_bindgen]
impl CraftworksCore {
    /// The account of these recovery words (their entropy), with `member` admitted to it: `{ did, didBytes,
    /// members: { id, frames } }`. The DID is the owner's public key, so the same words always name the same
    /// account; the member PUT merges into the account's Set. So this is both "register" and "log in with words".
    /// `{ id, frames }` of a PUT, for the page.
    pub(crate) fn put_obj(&mut self, p: &account::Put) -> Result<JsValue, JsValue> {
        let o = js_sys::Object::new();
        js_sys::Reflect::set(&o, &"id".into(), &p.id.clone().into())?;
        js_sys::Reflect::set(
            &o,
            &"idBytes".into(),
            &js_sys::Uint8Array::from(&p.id_bytes[..]).into(),
        )?;
        js_sys::Reflect::set(
            &o,
            &"frames".into(),
            &frames(self.0.frames_put(p).map_err(err)?).into(),
        )?;
        // (Its STATE and PARAMS too: a set's write puts its versioned copies from them — `node.setCopies`.)
        js_sys::Reflect::set(&o, &"state".into(), &js_sys::Uint8Array::from(p.state.as_ref()).into())?;
        js_sys::Reflect::set(&o, &"params".into(), &js_sys::Uint8Array::from(p.contract.params().as_ref()).into())?;
        Ok(o.into())
    }

    /// What words W may hold, before anything is read: their `whoami` Register (to GET: it names the DID if W
    /// were rotated in) and the DID of their own inception (if they are an account's original words).
    pub fn words_plan(
        &mut self,
        register_code: &[u8],
        entropy: &[u8],
    ) -> Result<js_sys::Object, JsValue> {
        let bad = || err("recovery entropy: 16 or 32 bytes".into());
        let who = account::whoami_address(register_code, entropy).ok_or_else(bad)?;
        let e = account::inception(entropy).ok_or_else(bad)?;
        let o = js_sys::Object::new();
        js_sys::Reflect::set(
            &o,
            &"whoamiId".into(),
            &js_sys::Uint8Array::from(&who.id_bytes[..]).into(),
        )?;
        js_sys::Reflect::set(
            &o,
            &"inceptionDid".into(),
            &js_sys::Uint8Array::from(&e.id()[..]).into(),
        )?;
        Ok(o)
    }

    /// The DID the got `whoami` Register of W names, or null.
    pub fn whoami_did(&self, register_code: &[u8], entropy: &[u8]) -> Result<JsValue, JsValue> {
        let id = account::whoami_address(register_code, entropy)
            .ok_or_else(|| err("recovery entropy: 16 or 32 bytes".into()))?
            .id_bytes;
        Ok(
            match self
                .0
                .got(&id)
                .and_then(|st| account::whoami_did(entropy, st))
            {
                Some(d) => js_sys::Uint8Array::from(&d[..]).into(),
                None => JsValue::NULL,
            },
        )
    }

    /// The key event log's contract id (32 bytes) for a DID.
    pub fn idlog_id(idlog_code: &[u8], did: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        Ok(js_sys::Uint8Array::from(
            &account::idlog_put(idlog_code, &b32(did)?, None).id_bytes[..],
        ))
    }

    /// The got log of `did`, verified; or, for W's own DID with nothing on the network, W's inception (to PUT).
    pub(crate) fn log_of(
        &self,
        idlog_code: &[u8],
        did: &[u8; 32],
        entropy: &[u8],
    ) -> Result<craftworks_idlog_contract::Log, JsValue> {
        let id = account::idlog_put(idlog_code, did, None).id_bytes;
        if let Some(st) = self.0.got(&id) {
            return craftworks_idlog_contract::read(did, st)
                .ok_or_else(|| err("the account's key log does not verify".into()));
        }
        match account::inception(entropy) {
            Some(e) if e.id() == *did => Ok(craftworks_idlog_contract::Log { events: vec![e] }),
            _ => Err(err("the account's key log is not on the network".into())),
        }
    }

    /// WHO BELONGS to the account (`account::members`): the node keys (hex) that the gathered credentials (bytes) make
    /// members, less the removals that count (`[[by, node, epoch]]`, each found in its remover's own feed), checked
    /// against the account's (got) key log.
    pub fn account_members(
        &self,
        idlog_code: &[u8],
        did: &[u8],
        creds: js_sys::Array,
        removals: js_sys::Array,
    ) -> Result<js_sys::Array, JsValue> {
        let did = b32(did)?;
        let id = account::idlog_put(idlog_code, &did, None).id_bytes;
        let st = self
            .0
            .got(&id)
            .ok_or_else(|| err("the account's key log has not been read".into()))?;
        let log = craftworks_idlog_contract::read(&did, st)
            .ok_or_else(|| err("the account's key log does not verify".into()))?;
        let creds = bytes_list(&creds);
        let mut rs = Vec::new();
        for r in removals.iter() {
            let r = js_sys::Array::from(&r);
            rs.push((
                b32(&js_sys::Uint8Array::new(&r.get(0)).to_vec())?,
                b32(&js_sys::Uint8Array::new(&r.get(1)).to_vec())?,
                r.get(2).as_f64().unwrap_or(0.0) as u64,
            ));
        }
        Ok(account::members(&did, &log, &creds, &rs)
            .iter()
            .map(|n| JsValue::from(hex(n)))
            .collect())
    }

    /// An account's current PUBLIC keys from its (got) key log's head: `{ data, enc }` (hex) — its data key (its
    /// tables and card are addressed by it) and its encryption key (what is sealed to the account).
    pub fn idlog_keys(&self, idlog_code: &[u8], did: &[u8]) -> Result<js_sys::Object, JsValue> {
        let did = b32(did)?;
        let id = account::idlog_put(idlog_code, &did, None).id_bytes;
        let st = self
            .0
            .got(&id)
            .ok_or_else(|| err("the account's key log has not been read".into()))?;
        let log = craftworks_idlog_contract::read(&did, st)
            .ok_or_else(|| err("the account's key log does not verify".into()))?;
        let o = js_sys::Object::new();
        js_sys::Reflect::set(&o, &"data".into(), &JsValue::from(hex(&log.head().data)))?;
        js_sys::Reflect::set(&o, &"enc".into(), &JsValue::from(hex(&log.head().enc)))?;
        Ok(o)
    }

    /// `{ events, changes }` of the account's (got) key log: its events, and how many times its keys changed (each
    /// change of the words is two events).
    pub fn idlog_info(&self, idlog_code: &[u8], did: &[u8]) -> Result<js_sys::Object, JsValue> {
        let did = b32(did)?;
        let id = account::idlog_put(idlog_code, &did, None).id_bytes;
        let st = self
            .0
            .got(&id)
            .ok_or_else(|| err("the account's key log has not been read".into()))?;
        let log = craftworks_idlog_contract::read(&did, st)
            .ok_or_else(|| err("the account's key log does not verify".into()))?;
        let o = js_sys::Object::new();
        js_sys::Reflect::set(
            &o,
            &"events".into(),
            &JsValue::from(log.events.len() as u32),
        )?;
        js_sys::Reflect::set(
            &o,
            &"changes".into(),
            &JsValue::from(((log.events.len() - 1) / 2) as u32),
        )?;
        Ok(o)
    }

    /// The account's key log as the network holds it (read first): for the `mls` package, which verifies it again.
    pub fn idlog_state(
        &self,
        idlog_code: &[u8],
        did: &[u8],
    ) -> Result<js_sys::Uint8Array, JsValue> {
        let id = account::idlog_put(idlog_code, &b32(did)?, None).id_bytes;
        let st = self
            .0
            .got(&id)
            .ok_or_else(|| err("the account's key log has not been read".into()))?;
        Ok(js_sys::Uint8Array::from(st))
    }

    /// JOIN the account words W hold: the log (PUT again: re-publishing a signed log is always safe, and keeps it
    /// on the network) and the data key's seed out of the vault. Refused if W are not the account's current words.
    /// (Which NODES are the account's is its MLS group's roster: the `keys` capability.)
    pub fn join_account(
        &mut self,
        idlog_code: &[u8],
        entropy: &[u8],
        did: &[u8],
    ) -> Result<js_sys::Object, JsValue> {
        let did = b32(did)?;
        let log = self.log_of(idlog_code, &did, entropy)?;
        let (_, _, seeds) = account::open_log(entropy, &log).ok_or_else(|| {
            err("these recovery words were replaced by newer ones: use the newest words".into())
        })?;
        // (The account's seeds as the identity takes them: `names ‖ data` after a rotation, the one seed before — K8.7.)
        let data = seeds.bytes();
        let o = js_sys::Object::new();
        let set = |k: &str, v: JsValue| js_sys::Reflect::set(&o, &k.into(), &v).map(|_| ());
        set("did", account::did(&did).into())?;
        set("didBytes", js_sys::Uint8Array::from(&did[..]).into())?;
        set("data", js_sys::Uint8Array::from(&data[..]).into())?;
        set("first", js_sys::Uint8Array::from(&account::first_event(&log)[..]).into())?;
        let lp = account::idlog_put(idlog_code, &did, Some(&log));
        set("log", self.put_obj(&lp)?)?;
        Ok(o)
    }
    /// The first event of the account's key log, read before (`account::first_event`) — empty: not read here.
    pub fn first_event(&self, idlog_code: &[u8], did: &[u8]) -> Result<Vec<u8>, JsValue> {
        let did = b32(did)?;
        let id = account::idlog_put(idlog_code, &did, None).id_bytes;
        Ok(self.0.got(&id).and_then(|st| craftworks_idlog_contract::read(&did, st)).map(|l| account::first_event(&l)).unwrap_or_default())
    }

    /// Whether `entropy` is the account `did`'s CURRENT words (its key log read first): what a change of words checks
    /// before it goes on.
    pub fn words_open(&mut self, idlog_code: &[u8], did: &[u8], entropy: &[u8]) -> Result<bool, JsValue> {
        let did = b32(did)?;
        let log = self.log_of(idlog_code, &did, entropy)?;
        Ok(account::open_log(entropy, &log).is_some())
    }

    /// CHANGE THE RECOVERY WORDS from `old` to `new` (both entered on this page): the log with its two rotations and
    /// the new words' `whoami`, to PUT. (The account's nodes stay its MLS group's members: every owner key the log
    /// ever had signs for them.)
    /// CHANGE THE WORDS: the key log's two rotations, the new words' whoami — and the account's devices (`creds`: the
    /// credentials of the devices it has now) credentialed AGAIN under the new words, into its devices contract: on
    /// the new key they alone count (owner 10-09).
    pub fn change_words(
        &mut self,
        idlog_code: &[u8],
        register_code: &[u8],
        devices_code: &[u8],
        did: &[u8],
        old: &[u8],
        new: &[u8],
        creds: js_sys::Array,
    ) -> Result<js_sys::Object, JsValue> {
        let did = b32(did)?;
        let log = self.log_of(idlog_code, &did, old)?;
        let next = account::change_words(&log, old, new).ok_or_else(|| {
            err("the current recovery words are needed to change them (these are not)".into())
        })?;
        let o = js_sys::Object::new();
        let set = |k: &str, v: JsValue| js_sys::Reflect::set(&o, &k.into(), &v).map(|_| ());
        let lp = account::idlog_put(idlog_code, &did, Some(&next));
        set("log", self.put_obj(&lp)?)?;
        let who = account::whoami_put(register_code, new, &did)
            .ok_or_else(|| err("whoami".into()))?;
        set("whoami", self.put_obj(&who)?)?;
        let creds = bytes_list(&creds);
        let again = account::reissue(&did, &next, new, &creds).ok_or_else(|| err("a device's credential is not this account's".into()))?;
        set("devices", self.put_obj(&account::devices_put(devices_code, idlog_code, &did, &again))?)?;
        Ok(o)
    }

    /// REMOVE A DEVICE (owner 10-09: with the words): the key ROTATES (the same words' next key) and the devices that
    /// STAY (`keep`: their credentials) are credentialed again — the removed one, on the old key, stops counting
    /// everywhere, and cannot be credentialed again without the words.
    pub fn remove_device(
        &mut self,
        idlog_code: &[u8],
        devices_code: &[u8],
        did: &[u8],
        words: &[u8],
        keep: js_sys::Array,
        new_data: &[u8],
    ) -> Result<js_sys::Object, JsValue> {
        let did = b32(did)?;
        let log = self.log_of(idlog_code, &did, words)?;
        // (K8.7: the DATA key rotates with it — `new_data`, the page's fresh seed.)
        let next = account::rotate_data(&log, words, &b32(new_data)?).ok_or_else(|| err("these are not this account's current recovery words".into()))?;
        let again = account::reissue(&did, &next, words, &bytes_list(&keep)).ok_or_else(|| err("a device's credential is not this account's".into()))?;
        let o = js_sys::Object::new();
        let set = |k: &str, v: JsValue| js_sys::Reflect::set(&o, &k.into(), &v).map(|_| ());
        set("log", self.put_obj(&account::idlog_put(idlog_code, &did, Some(&next)))?)?;
        set("devices", self.put_obj(&account::devices_put(devices_code, idlog_code, &did, &again))?)?;
        // (The new event's seq: what names the new data seed sealed for the devices that stay — K8.7.)
        set("seq", JsValue::from(next.head().seq))?;
        Ok(o)
    }

    /// RECOVERY: the words' entropy sealed under a passphrase for the account `did` (salt 16 and nonce 24 bytes of
    /// fresh randomness from the page) — `account::passphrase_seal`.
    pub fn recovery_seal(
        passphrase: &str,
        did: &[u8],
        entropy: &[u8],
        salt: &[u8],
        nonce: &[u8],
    ) -> Result<js_sys::Uint8Array, JsValue> {
        let salt: [u8; 16] = salt
            .try_into()
            .map_err(|_| err("a salt is 16 bytes".into()))?;
        let nonce: [u8; 24] = nonce
            .try_into()
            .map_err(|_| err("a nonce is 24 bytes".into()))?;
        let sealed = account::passphrase_seal(passphrase, &b32(did)?, entropy, salt, nonce)
            .ok_or_else(|| err("could not seal the words".into()))?;
        Ok(js_sys::Uint8Array::from(&sealed[..]))
    }
    /// The words' entropy out of a recovery copy, with its passphrase; an error if it does not open.
    pub fn recovery_open(
        passphrase: &str,
        did: &[u8],
        sealed: &[u8],
    ) -> Result<js_sys::Uint8Array, JsValue> {
        let e = account::passphrase_open(passphrase, &b32(did)?, sealed).ok_or_else(|| {
            err("that passphrase does not open this account's recovery".into())
        })?;
        Ok(js_sys::Uint8Array::from(&e[..]))
    }

    /// The entropy of 12 or 24 BIP39 words; an error names why not.
    pub fn entropy_of(words: &str) -> Result<js_sys::Uint8Array, JsValue> {
        account::entropy(words)
            .map(|e| js_sys::Uint8Array::from(&e[..]))
            .ok_or_else(|| err("these are not 12 or 24 recovery words (a word is misspelled, or one is missing)".into()))
    }
}
