//! The identity delegate asked: accounts on this node, PIN and lock, signing, grants, upkeep.
use super::*;

#[wasm_bindgen]
impl CraftworksCore {
    pub(crate) fn ask(&mut self, r: Request) -> Result<js_sys::Array, JsValue> {
        let (id, f) = self.0.frames_identity(&r).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))]
            .into_iter()
            .collect())
    }
    /// Several identity requests, each framed already (one frame each), as ONE message: its frames.
    pub fn frames_together(&mut self, asks: js_sys::Array) -> Result<js_sys::Array, JsValue> {
        let asks: Vec<Vec<u8>> = asks.iter().map(|f| js_sys::Uint8Array::new(&f).to_vec()).collect();
        Ok(frames(vec![self.0.frames_together(&asks).map_err(err)?]))
    }
    /// `[id, frames]` for each identity request.
    /// `data`: the account's seeds (`Seeds::bytes`), or empty; `first`: its key log's first event (`first_event`), or
    /// empty — given, it proves the seeds are the account's.
    pub fn frames_provision(
        &mut self,
        seed: &[u8],
        did: &[u8],
        pin: String,
        data: &[u8],
        first: &[u8],
    ) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::Provision {
            seed: b32(seed)?,
            did: b32(did)?,
            pin,
            data: account::provided(data, first),
        })
    }
    /// `Provision` of an EARLIER build's own member (`seed`): its PIN there replaced by `pin`.
    pub fn frames_provision_from(&mut self, prior: &str, seed: &[u8], did: &[u8], pin: String, data: &[u8]) -> Result<js_sys::Array, JsValue> {
        let (id, f) = self.0.frames_prior(prior, &Request::Provision { seed: b32(seed)?, did: b32(did)?, pin, data: data.to_vec() }).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    /// The account's member on its words (`MemberByWords`; `data`: its seeds): here, or in an earlier build (`prior`).
    pub fn frames_member_by_words(&mut self, prior: Option<String>, did: &[u8], data: &[u8]) -> Result<js_sys::Array, JsValue> {
        let req = Request::MemberByWords { did: b32(did)?, data: data.to_vec() };
        let Some(prior) = prior else { return self.ask(req) };
        let (id, f) = self.0.frames_prior(&prior, &req).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    /// `[id, frames]` of a PIN ASK of an earlier build (`<key>:<code hash>`): `ask`, the request's name (`unlock`,
    /// `handover`, `keys`, `spaces`, `names`), for the account `did` (`ForAccount`) — or, `did` none,
    /// naming no account: the form a build from before it reads.
    pub fn frames_pin_from(&mut self, prior: &str, ask: &str, pin: String, did: Option<Vec<u8>>) -> Result<js_sys::Array, JsValue> {
        use craftworks_identity::PinAsk::*;
        let ask = match ask {
            "unlock" => Unlock,
            "handover" => Handover,
            "keys" => HandoverKeys,
            "spaces" => HandoverSpaces,
            "names" => HandoverNames,
            x => return Err(err(format!("not a PIN ask: {x}"))),
        };
        let req = match did {
            Some(did) => Request::ForAccount { did: b32(&did)?, ask, pin },
            None => ask.unnamed(pin),
        };
        let (id, f) = self.0.frames_prior(prior, &req).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    /// `[id, frames]` asking an EARLIER build (unlocked there) for a space's epoch secrets below `below`
    /// (`EpochSecrets`): what a handover from it did not carry (10-18: its handover walked the numbers just below
    /// the latest — once epochs were BeeKEM generations, the MLS ones were left behind).
    pub fn frames_epoch_secrets_from(&mut self, prior: &str, space: &[u8], below: f64) -> Result<js_sys::Array, JsValue> {
        let (id, f) = self.0.frames_prior(prior, &Request::EpochSecrets { space: b32(space)?, below: below as u64 }).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    /// `[id, frames]` of an EMPTY mandate handed to an earlier build (its session's member): its upkeep does nothing
    /// more for them.
    /// The accounts this build holds (`Accounts`), and an earlier build's (`<key>:<code hash>`).
    pub fn frames_accounts(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::Accounts)
    }
    /// An earlier build's accounts kept here before it is unregistered (`dids`: as `accounts` lists them).
    /// (`dids` None: the build cannot say whom it holds — kept as such, FOUNDATION B1.)
    pub fn frames_park(&mut self, prior: String, dids: Option<Vec<String>>) -> Result<js_sys::Array, JsValue> {
        let dids = dids.map(|ds| ds.iter().map(|d| account::did_bytes(d).ok_or_else(|| JsValue::from_str(&format!("not a DID: {d}")))).collect::<Result<Vec<_>, _>>()).transpose()?;
        self.ask(Request::Park { prior, dids })
    }
    /// An earlier build a login on this node is using now (FOUNDATION B3).
    pub fn frames_using(&mut self, prior: String) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::Using { prior })
    }
    pub fn frames_in_use(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::InUseBuilds)
    }
    pub fn frames_parked_accounts(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::ParkedAccounts)
    }
    pub fn frames_register_prior(&mut self, prior: &str, code: &[u8]) -> Result<js_sys::Array, JsValue> {
        self.0.frames_register_prior(prior, code).map(frames).map_err(err)
    }
    pub fn frames_unregister_prior(&mut self, prior: &str) -> Result<js_sys::Array, JsValue> {
        self.0.frames_unregister_prior(prior).map(frames).map_err(err)
    }
    pub fn frames_accounts_from(&mut self, prior: &str) -> Result<js_sys::Array, JsValue> {
        let (id, f) = self.0.frames_prior(prior, &Request::Accounts).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    /// An earlier build's session for this site closed (`Lock`).
    pub fn frames_lock_from(&mut self, prior: &str) -> Result<js_sys::Array, JsValue> {
        let (id, f) = self.0.frames_prior(prior, &Request::Lock).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    /// The accounts an earlier build kept for the builds it unregistered (`ParkedAccounts`).
    pub fn frames_parked_accounts_from(&mut self, prior: &str) -> Result<js_sys::Array, JsValue> {
        let (id, f) = self.0.frames_prior(prior, &Request::ParkedAccounts).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    pub fn frames_retire_upkeep_from(&mut self, prior: &str) -> Result<js_sys::Array, JsValue> {
        let (id, f) = self
            .0
            .frames_prior(prior, &Request::UpkeepMandate { me: String::new(), spaces: Vec::new(), spent: Vec::new() })
            .map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))]
            .into_iter()
            .collect())
    }
    /// `did`: the account picked (its 32 bytes) — the PIN is that account's, or a wrong one.
    pub fn frames_unlock(&mut self, pin: String, did: &[u8]) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::ForAccount { did: b32(did)?, ask: craftworks_identity::PinAsk::Unlock, pin })
    }
    pub fn frames_lock(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::Lock)
    }
    /// Forget the session's member (a node removed from its account): home site only.
    pub fn frames_forget(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::Forget)
    }
    pub fn frames_who(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::Who)
    }
    /// Sign a record: `space` (32 bytes, or empty: the account) names whose epoch logs may be meant.
    /// `table`: the table's name when its label is blinded (empty: the label is the name).
    pub fn frames_sign(
        &mut self,
        params: &[u8],
        seq: u64,
        value_hash: &[u8],
        space: &[u8],
        table: &str,
    ) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::Sign {
            params: params.to_vec(),
            seq,
            value_hash: b32(value_hash)?,
            space: space_of(space)?,
            table: (!table.is_empty()).then(|| table.to_string()),
        })
    }
    /// Sign a VOUCH's message (`VouchSign`: the home site only, a message under the vouch domain).
    pub fn frames_vouch_sign(&mut self, message: &[u8]) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::VouchSign { message: message.to_vec() })
    }
    /// Leave to write these tables, asked in one prompt (the node may prompt the person; the answer can take a
    /// minute).
    pub fn frames_grant(&mut self, tables: Vec<String>) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::Grant { tables })
    }
    /// Keep this member's MLS state of a space's group (`space` 32 bytes, or empty: the account) and its epoch's
    /// secret (the home site only).
    pub fn frames_mls_save(
        &mut self,
        state: &[u8],
        epoch: f64,
        secret: &[u8],
        space: &[u8],
    ) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::MlsSave {
            space: space_of(space)?,
            state: state.to_vec(),
            epoch: epoch as u64,
            secret: b32(secret)?,
        })
    }
}
