//! The identity delegate asked about keys: epochs, the device's membership, tables, its groups' state.
use super::*;

#[wasm_bindgen]
impl CraftworksCore {
    /// Keep an earlier epoch's secret of a space's group (recovered from escrow, or walked).
    /// The secrets of a space's epochs below `below` this member holds (for a member let in later).
    pub fn frames_epoch_secrets(&mut self, space: &[u8], below: f64) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::EpochSecrets { space: b32(space)?, below: below as u64 })
    }
    /// The ACCOUNT's pre-tree (MLS) epochs kept, below `below` (`AccountEpochSecrets`): the `m/` copies' keys.
    pub fn frames_account_epoch_secrets(&mut self, below: f64) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::AccountEpochSecrets { below: below as u64 })
    }
    pub fn frames_epoch_keep(
        &mut self,
        epoch: f64,
        secret: &[u8],
        space: &[u8],
    ) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::EpochKeep {
            space: space_of(space)?,
            epoch: epoch as u64,
            secret: b32(secret)?,
        })
    }
    /// A generation KEPT FOR READING (`EpochHold`: the writing mark untouched).
    /// THE NODE DECIDES, IN THIS REQUEST (`Decide`, G2c — FOUNDATION "ONE PICTURE, ONE DECIDER"): the round of
    /// `space` (empty: the account's tree) run at once; `why`: "write" — this device is about to write
    /// (`DECIDE_WRITE`), "rotate" — a key change of this device's own leaf in the account's tree (`DECIDE_ROTATE`,
    /// G2c 3d), "salt" — an upload into a space whose files hold no salt: its node writes the first (`DECIDE_SALT`, G2c
    /// 4a), else a look. `stir`: 32 bytes of the page's randomness. (The page never sets the writing mark nor
    /// holds a generation: `EpochWrite`, `EpochHold` are refused — the node's.)
    pub fn frames_decide(&mut self, space: &[u8], stir: &[u8], why: &str) -> Result<js_sys::Array, JsValue> {
        let why = match why {
            "write" => craftworks_identity::DECIDE_WRITE,
            "rotate" => craftworks_identity::DECIDE_ROTATE,
            "salt" => craftworks_identity::DECIDE_SALT,
            _ => craftworks_identity::DECIDE_LOOK,
        };
        self.ask(Request::Decide { space: space_of(space)?, stir: b32(stir)?, why })
    }
    /// A WORDS LOGIN's ESCROWS (G2c 3d): `escrows` — `[[n, hex]…]` as JSON, the channel's `g/<n>` rows — opened and
    /// held by the identity with the words' encryption seed `enc` (`account_words_enc`).
    pub fn frames_account_escrows_open(&mut self, enc: &[u8], escrows: &str) -> Result<js_sys::Array, JsValue> {
        let list: Vec<(u64, String)> = serde_json::from_str(escrows).map_err(|e| err(format!("escrows: {e}")))?;
        let escrows = list.into_iter().filter_map(|(n, h)| craftworks_identity::unhex(&h).map(|b| (n, b))).collect();
        self.ask(Request::AccountEscrowsOpen { enc: b32(enc)?, escrows })
    }
    pub fn frames_inbox_key(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::InboxKey)
    }
    /// The DID's member for spaces (the home site only): its MLS seed, keys and credential.
    pub fn frames_device_member(&mut self, fresh: &[u8]) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::DeviceMember { fresh: b32(fresh)? })
    }
    /// The data seeds an earlier build kept as replaced, kept here (`DataOldKeep`, K8.7).
    pub fn frames_data_old_keep(&mut self, old: js_sys::Array) -> Result<js_sys::Array, JsValue> {
        let old: Vec<[u8; 32]> = old.iter().filter_map(|v| v.as_string()).filter_map(|s| craftworks_identity::unhex32(&s)).collect();
        self.ask(Request::DataOldKeep { old })
    }
    /// A ROTATION BEGUN here (`DataPending`, K8.7): kept before the key log is put.
    pub fn frames_data_pending(&mut self, data: &[u8], seq: u32) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::DataPending { data: b32(data)?, seq })
    }
    /// The rotation begun here and not finished (`DataPendingRead`).
    pub fn frames_data_pending_read(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::DataPendingRead)
    }
    /// THIS DEVICE's MEMBER SEED carried from an earlier build (`DeviceSeedKeep`).
    pub fn frames_device_seed_keep(&mut self, seed: &[u8]) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::DeviceSeedKeep { seed: b32(seed)? })
    }
    /// THIS DEVICE's OWN CREDENTIAL kept by its identity (`DeviceCredKeep`), and read back (`DeviceCred`).
    pub fn frames_device_cred_keep(&mut self, cred: &[u8]) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::DeviceCredKeep { cred: cred.to_vec() })
    }
    pub fn frames_device_cred(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::DeviceCred)
    }
    /// WHAT THIS PAGE GOT FOR ITS DELEGATE (FOUNDATION §2 "THE PAGE ASKS THE NETWORK"; JSON `[[id hex, there]]`): each
    /// THERE, on its node now (no byte handed), or NOT THERE. Answered with the ids still waited for (`firstReads`).
    pub fn frames_first_reads(&mut self, said: &str) -> Result<js_sys::Array, JsValue> {
        let v: Vec<(String, bool)> = serde_json::from_str(said).map_err(|e| err(e.to_string()))?;
        let said = v.iter().filter_map(|(s, there)| Some((unhex(s)?.try_into().ok()?, there.then(Vec::new)))).collect();
        self.ask(Request::FirstReads { said })
    }
    /// THE NODE's WRITES THIS PAGE CARRIED (interim — `Request::Carried`): `done` (JSON `[id hex]`) the ones its node
    /// acknowledged; answered with what it still asks carried (`carry`).
    pub fn frames_carried(&mut self, done: &str) -> Result<js_sys::Array, JsValue> {
        let v: Vec<String> = serde_json::from_str(done).map_err(|e| err(e.to_string()))?;
        let done = v.iter().filter_map(|s| unhex(s)?.try_into().ok()).collect();
        self.ask(Request::Carried { done })
    }
    /// WHAT THIS NODE KEEPS BY READING IT (`Request::Keep`): `name`'s list whole, `ids` the contracts (32 bytes each,
    /// joined; none: kept no longer). Answered `{ kept, all, most }`.
    pub fn frames_keep(&mut self, name: &str, ids: &[u8]) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::Keep { name: name.to_string(), ids: ids.chunks_exact(32).map(|b| b.try_into().expect("32")).collect() })
    }
    /// One carried write (`frames_carry`): `[id, frames]`. `params`, `state`: hex, as the answer said them.
    pub fn frames_carry(&mut self, kind: u8, params: &str, state: &str) -> Result<js_sys::Array, JsValue> {
        let (p, st) = (unhex(params).ok_or_else(|| err("params hex".into()))?, unhex(state).ok_or_else(|| err("state hex".into()))?);
        let (id, f) = self.0.frames_carry(kind, &p, &st).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    /// `[id, frames]` of a DeviceMember asked of an EARLIER build (its session opened there by the PIN first): the
    /// member seed it keeps for this device (`fresh`: kept there only if it had none — a build from before K8.6).
    pub fn frames_device_member_from(&mut self, prior: &str, fresh: &[u8]) -> Result<js_sys::Array, JsValue> {
        let (id, f) = self.0.frames_prior(prior, &Request::DeviceMember { fresh: b32(fresh)? }).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    pub fn frames_space_member(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::SpaceMember)
    }
    /// UPKEEP with no page open: the account's inbox contract (its instance id), for the delegate to watch and read
    /// at each wake-up (the home site only); and what upkeep has done.
    /// The inbox to watch, with the page's randomness and time (the delegate has neither).
    pub fn frames_upkeep_watch(
        &mut self,
        inbox: &[u8],
        seed: &[u8],
        now: f64,
    ) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::UpkeepWatch {
            inbox: b32(inbox)?,
            seed: b32(seed)?,
            now: (now / 1000.0) as u64,
        })
    }
    pub fn frames_upkeep_status(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::UpkeepStatus)
    }
    /// The node's debug trace (`identity::upkeep_trace`).
    pub fn frames_upkeep_trace(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::UpkeepTrace)
    }
    /// The contracts upkeep writes (bag, tail: their code) and reads (the key log: its code's hash).
    pub fn frames_upkeep_codes(
        &mut self,
        bag: &[u8],
        tail: &[u8],
        idlog: &[u8],
        sealed: &[u8],
        piece: &[u8],
        block: &[u8],
        devices: &[u8],
    ) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::UpkeepCodes {
            bag: bag.to_vec(),
            tail: tail.to_vec(),
            idlog: *blake3::hash(idlog).as_bytes(),
            sealed: sealed.to_vec(),
            piece: piece.to_vec(),
            block: *blake3::hash(block).as_bytes(),
            devices: *blake3::hash(devices).as_bytes(),
        })
    }
    /// The codes' hash upkeep would hold for these (to hand them over only when they changed).
    pub fn upkeep_codes_hash(bag: &[u8], tail: &[u8], idlog: &[u8], sealed: &[u8], piece: &[u8], block: &[u8], devices: &[u8]) -> String {
        hex(&craftworks_identity::upkeep_codes_hash(
            bag,
            tail,
            blake3::hash(idlog).as_bytes(),
            sealed,
            piece,
            blake3::hash(block).as_bytes(),
            blake3::hash(devices).as_bytes(),
        ))
    }
    /// The MANDATE: `me` (the account's DID) and, per space, JSON `{ space, name, kind, owner, nonce, channel,
    /// epoch, state, group }` (ids and the state in hex; `group`: the space's group key, a circle's `circle:<which>`).
    pub fn frames_upkeep_mandate(&mut self, me: &str, spaces: &str) -> Result<js_sys::Array, JsValue> {
        let v: Vec<serde_json::Value> =
            serde_json::from_str(spaces).map_err(|e| err(e.to_string()))?;
        let spaces = v
            .iter()
            .map(|m| -> Option<craftworks_identity::Mandate> {
                let s = |k: &str| m.get(k).and_then(|x| x.as_str()).map(str::to_string);
                Some(craftworks_identity::Mandate {
                    space: unhex(&s("space")?)?.try_into().ok()?,
                    name: s("name").unwrap_or_default(),
                    kind: s("kind")?,
                    owner: s("owner")?,
                    nonce: s("nonce"),
                    channel: s("channel")?,
                    epoch: m.get("epoch")?.as_f64()? as u64,
                    state: unhex(&s("state")?)?,
                    group: s("group"),
                })
            })
            .collect::<Option<Vec<_>>>()
            .ok_or_else(|| err("a space of the mandate does not read".into()))?;
        self.ask(Request::UpkeepMandate { me: me.to_string(), spaces, spent: Vec::new() })
    }
    /// THE FOLLOWER NOW (FOUNDATION "Members and keys"): the node runs its round at once (someone the list put out,
    /// its turn come) — the one place the unlisted are taken out; a page never does it itself.
    pub fn frames_follow_now(&mut self, now_ms: f64) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::FollowNow { now: (now_ms / 1000.0) as u64 })
    }
    /// The groups the page loaded (JSON `[space hex]`): no longer reported as moved.
    pub fn frames_upkeep_ack(&mut self, groups: &str) -> Result<js_sys::Array, JsValue> {
        let v: Vec<String> = serde_json::from_str(groups).map_err(|e| err(e.to_string()))?;
        self.ask(Request::UpkeepAck { groups: v.iter().filter_map(|s| unhex(s)?.try_into().ok()).collect() })
    }
    /// Open items sealed to the account's inbox key (the home site only).
    pub fn frames_inbox_open(
        &mut self,
        items: js_sys::Array,
    ) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::InboxOpen {
            items: items
                .iter()
                .map(|i| js_sys::Uint8Array::new(&i).to_vec())
                .collect(),
        })
    }
    pub fn frames_mls_load(&mut self, space: &[u8]) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::MlsLoad {
            space: space_of(space)?,
        })
    }
    /// A table's key in an MLS epoch (`epoch` < 0: the newest held) of a space's group.
    pub fn frames_table_key_at(
        &mut self,
        table: String,
        epoch: f64,
        space: &[u8],
    ) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::TableKeyAt {
            table,
            epoch: (epoch >= 0.0).then_some(epoch as u64),
            space: space_of(space)?,
        })
    }
    /// The key that seals table `table` (generation `gen`): given to a granted site only.
    pub fn frames_table_key(
        &mut self,
        table: String,
        gen: u8,
    ) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::TableKey { table, gen })
    }
    pub fn frames_grants(&mut self) -> Result<js_sys::Array, JsValue> {
        self.ask(Request::Grants)
    }
    /// Withdraw a grant: `app` is the site's id in its text form.
    pub fn frames_revoke(
        &mut self,
        app: &str,
        table: String,
    ) -> Result<js_sys::Array, JsValue> {
        let app = freenet_stdlib::prelude::ContractInstanceId::from_base58(app)
            .map_err(|e| err(format!("not a site id: {e}")))?;
        self.ask(Request::Revoke { app: *app, table })
    }
}
