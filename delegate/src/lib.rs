//! THE IDENTITY DELEGATE the node runs: the identity's rules (`craftworks_identity::serve_bytes`) over the real delegate
//! context, and UPKEEP when the node wakes it. The entry is behind `freenet-main-delegate` (OFF natively).

pub mod file_io;
pub mod recode;
pub mod rekey;
pub mod rekey_round;
pub mod table;
pub mod write;
pub mod upkeep;
pub mod reads;
pub mod witness_round;
pub mod witness_statement;
pub mod keeper_round;
pub mod account_round;
pub mod codes;
pub mod door;
pub mod history_round;
#[cfg(feature = "spend")]
pub mod spend;
#[cfg(test)]
mod table_tests;
#[cfg(test)]
mod follow_tests;
#[cfg(test)]
mod testhost;
#[cfg(test)]
mod witness_tests;
#[cfg(test)]
mod statement_tests;
#[cfg(test)]
mod keeper_tests;
#[cfg(test)]
mod account_tests;

// A delegate has no randomness of its own: upkeep's pool (stirred by the page, ratcheted per draw: `identity::
// upkeep_random`) ARMS a stream here before MLS draws; nothing is drawn unarmed.
static mut DRAW: Option<[u8; 32]> = None;
pub fn arm_random(seed: [u8; 32]) {
    unsafe { DRAW = Some(seed) };
}
#[cfg(all(target_arch = "wasm32", feature = "freenet-main-delegate"))]
fn upkeep_getrandom(buf: &mut [u8]) -> Result<(), getrandom::Error> {
    let Some(seed) = (unsafe { DRAW }) else { return Err(getrandom::Error::UNSUPPORTED) };
    let mut out = blake3::Hasher::new_derive_key("craftworks identity upkeep stream");
    out.update(&seed);
    out.finalize_xof().fill(buf);
    unsafe { DRAW = Some(blake3::derive_key("craftworks identity upkeep stream next", &seed)) };
    Ok(())
}
#[cfg(all(target_arch = "wasm32", feature = "freenet-main-delegate"))]
getrandom::register_custom_getrandom!(upkeep_getrandom);

#[cfg(feature = "freenet-main-delegate")]
mod entry {
    use craftworks_identity as identity;
    use freenet_stdlib::prelude::*;

    struct Ctx<'a>(&'a mut DelegateCtx);

    // THE SECRET STORE's OWN ANSWER (10-28, fx/fy: "instance mem space not recorded" — the node lost this instance's
    // memory, and every secret call failed ~20 000 times a second): `DelegateCtx` turns ANY failure into "absent", so a
    // run read nothing, wrote nothing, and went on as if nothing were held. Only NOT FOUND is absent here; any other
    // failure stops the call (a trap: the node answers it with an error, the next call runs afresh) — nothing is
    // decided, scanned or written from a store that did not answer.
    #[cfg(target_family = "wasm")]
    #[link(wasm_import_module = "freenet_delegate_secrets")]
    extern "C" {
        fn __frnt__delegate__get_secret_len(key_ptr: i64, key_len: i32) -> i32;
        fn __frnt__delegate__get_secret(key_ptr: i64, key_len: i32, out_ptr: i64, out_len: i32) -> i32;
    }

    // THE SECRET STORE's SHARE of a run (`spend`, a build for measuring only): its reads and writes, the µs in them.
    #[cfg(feature = "spend")]
    pub(crate) static mut STORE: crate::spend::Store = crate::spend::Store { gets: 0, sets: 0, same: 0, get_us: 0, set_us: 0, bytes: 0 };
    #[cfg(feature = "spend")]
    fn clock_us() -> i64 {
        freenet_stdlib::time::now().timestamp_micros()
    }

    // A RUN's WRITES, held until it ends (FOUNDATION §3 R7, the duty budget: a write costs the node 6–12 ms — the secret
    // store's own persistence, measured 11-03 — a read ~0.02 ms): every write of the run lands here, every read sees
    // it, and at the run's end (`flush`) each key is written ONCE — and not at all if the store holds those bytes
    // already. A round stepped again and again in one run (its answers taken from the door's copies, `pump`) writes its
    // state once, not once a step. (A run that traps writes nothing: nothing half-kept.)
    static mut PENDING: Option<std::collections::BTreeMap<Vec<u8>, Vec<u8>>> = None;
    /// The runs this instance of the module served (the trace says it: an instance kept across a park's answers shows
    /// more than one — what a write held over those answers would rest on).
    static mut RUNS: u64 = 0;
    #[allow(static_mut_refs)]
    fn pending() -> &'static mut std::collections::BTreeMap<Vec<u8>, Vec<u8>> {
        unsafe { PENDING.get_or_insert_with(std::collections::BTreeMap::new) }
    }

    /// The store's own answer for `key` (what is KEPT, not what this run holds back).
    #[cfg(target_family = "wasm")]
    fn stored(_ctx: &DelegateCtx, key: &[u8]) -> Option<Vec<u8>> {
        use freenet_stdlib::delegate_host::error_codes::ERR_SECRET_NOT_FOUND;
        #[cfg(feature = "spend")]
        let t0 = clock_us();
        let len = unsafe { __frnt__delegate__get_secret_len(key.as_ptr() as i64, key.len() as i32) };
        let out = if len == ERR_SECRET_NOT_FOUND {
            None
        } else {
            assert!(len >= 0, "the secret store did not answer (code {len})");
            let mut out = vec![0u8; len as usize];
            if len > 0 {
                let n = unsafe { __frnt__delegate__get_secret(key.as_ptr() as i64, key.len() as i32, out.as_mut_ptr() as i64, out.len() as i32) };
                assert!(n >= 0, "the secret store did not answer (code {n})");
                out.truncate(n as usize);
            }
            Some(out)
        };
        #[cfg(feature = "spend")]
        unsafe {
            STORE.gets += 1;
            STORE.bytes += out.as_ref().map_or(0, |o| o.len()) as u64;
            STORE.get_us += clock_us().saturating_sub(t0).max(0) as u64;
        }
        out
    }
    #[cfg(not(target_family = "wasm"))]
    fn stored(ctx: &DelegateCtx, key: &[u8]) -> Option<Vec<u8>> {
        ctx.get_secret(key)
    }

    /// The run's writes kept (at its end): each key once, none the store already holds.
    fn flush(ctx: &mut DelegateCtx) {
        let writes = std::mem::take(pending());
        for (key, value) in writes {
            if stored(ctx, &key).as_deref() == Some(value.as_slice()) {
                #[cfg(feature = "spend")]
                unsafe {
                    STORE.same += 1
                };
                continue;
            }
            #[cfg(feature = "spend")]
            let t0 = clock_us();
            assert!(ctx.set_secret(&key, &value), "the secret store did not keep a secret");
            #[cfg(feature = "spend")]
            {
                crate::spend::wrote(&key);
                unsafe {
                    STORE.sets += 1;
                    STORE.bytes += value.len() as u64;
                    STORE.set_us += clock_us().saturating_sub(t0).max(0) as u64;
                }
            }
        }
    }

    impl identity::Host for Ctx<'_> {
        fn get_secret(&self, key: &[u8]) -> Option<Vec<u8>> {
            if let Some(v) = pending().get(key) {
                return Some(v.clone());
            }
            stored(self.0, key)
        }
        fn set_secret(&mut self, key: &[u8], value: &[u8]) -> bool {
            pending().insert(key.to_vec(), value.to_vec());
            true
        }
    }

    /// Upkeep's clock, in ms.
    fn clock_now(c: &Ctx) -> u64 {
        let s = identity::upkeep_now(c).unwrap_or(0);
        s.saturating_mul(1000)
    }

    /// Upkeep's asks, as the node's messages.
    fn send(c: &Ctx, io: Vec<crate::upkeep::Io>) -> Vec<OutboundDelegateMsg> {
        use crate::upkeep::{Code, Io};
        let mut out = Vec::new();
        for x in io {
            match x {
                Io::Get { id, subscribe } => {
                    let id = ContractInstanceId::new(id);
                    if subscribe {
                        out.push(OutboundDelegateMsg::SubscribeContractRequest(SubscribeContractRequest::new(id)));
                    }
                    out.push(OutboundDelegateMsg::GetContractRequest(GetContractRequest::new(id)));
                }
                Io::Put { code, params, state } => {
                    let key = match code {
                        Code::Bag => identity::UPKEEP_BAG,
                        Code::Tail => identity::UPKEEP_TAIL,
                        Code::Sealed => identity::UPKEEP_SEALED,
                        Code::Piece => identity::UPKEEP_PIECE,
                    };
                    let Some(code) = crate::codes::get(c, key) else { continue };
                    let contract = ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(
                        std::sync::Arc::new(ContractCode::from(code)),
                        Parameters::from(params),
                    )));
                    out.push(OutboundDelegateMsg::PutContractRequest(PutContractRequest::new(contract, WrappedState::new(state), RelatedContracts::default())));
                }
                Io::Update { id, delta } => out.push(OutboundDelegateMsg::UpdateContractRequest(UpdateContractRequest::new(
                    ContractInstanceId::new(id),
                    UpdateData::Delta(StateDelta::from(delta)),
                ))),
            }
        }
        out
    }

    /// THE NODE's DEBUG TRACE at the one door: what came in, and every request this call sends out (`identity::upkeep_trace`).
    fn traced(c: &mut Ctx, inbound: String, io: &[crate::upkeep::Io]) {
        use crate::upkeep::Io;
        // (Only a run that drives says its lines — `door::loud`, FOUNDATION §3 R7: a trace line is a store write.)
        if !crate::door::is_loud() {
            return;
        }
        let h8 = |b: &[u8; 32]| b[..4].iter().map(|x| format!("{x:02x}")).collect::<String>();
        let mut lines = vec![format!("in {inbound} (run {} of this instance)", unsafe { RUNS })];
        lines.extend(io.iter().map(|x| match x {
            // (What a round ASKED — the door answers some from its copies: what went OUT is the `door:` line after.)
            Io::Get { id, subscribe } => format!("ask GET {}{}", h8(id), if *subscribe { " +sub" } else { "" }),
            Io::Put { code, params, state } => format!("out PUT {code:?} params {}B state {}B", params.len(), state.len()),
            Io::Update { id, delta } => format!("out UPDATE {} {}B", h8(id), delta.len()),
        }));
        identity::upkeep_trace(c, &lines);
    }

    // A GET's ANSWER to every round (each takes only its own — R2), from the network or from the door's copy.
    fn answered(c: &mut Ctx, id: [u8; 32], state: Option<Vec<u8>>) -> Vec<crate::upkeep::Io> {
        // THE ACCOUNT's INBOX: its length kept; a HISTORY ASK in it kept pending, its space's keys round begun (the node
        // answers it with every page closed — FOUNDATION "Members and keys" (f), `history_round`).
        let mut asked = Vec::new();
        // (Opened only when it — or the keys it opens with — CHANGED since it was last opened here: `history_round::inbox`.
        // R7, an idle account costs nothing.)
        if identity::upkeep_inbox(c) == Some(id) {
            let len = state.as_ref().map(|s| s.len() as u64).unwrap_or(0);
            if identity::Host::get_secret(c, identity::UPKEEP_INBOX_LEN) != Some(len.to_le_bytes().to_vec()) {
                identity::upkeep_read(c, len);
            }
            match (crate::rekey_round::Held::of(c), state.as_ref()) {
                (Some(held), Some(st)) => asked = crate::history_round::inbox(c, &held.bag, &id, st),
                (held, st) => identity::upkeep_trace(c, &[format!("inbox not opened: {}", if held.is_none() { "no contract codes held here" } else if st.is_none() { "not there" } else { "?" })]),
            }
        }
        let now = clock_now(c);
        let reply = crate::upkeep::Reply::Got { id, state };
        // (A new history ask: ITS space's round next pass — it reads the list the answer is judged against — never the
        // node's every space, R7.)
        crate::upkeep::mark(c, asked);
        let mut io = Vec::new();
        io.extend(crate::witness_round::replied(c, &reply));
        io.extend(crate::keeper_round::replied(c, &reply));
        io.extend(crate::account_round::replied(c, &reply));
        io.extend(crate::upkeep::replied(c, reply, now));
        io.extend(crate::rekey_round::run_now(c));
        io
    }
    // THROUGH THE DOOR (`door::pump`, FOUNDATION §3 R7): what the rounds ask goes out within the budget; what the door
    // holds is answered here and the rounds driven on — nothing a round asks dropped (past the cap: sent, or carried).
    fn pump(c: &mut Ctx, io: Vec<crate::upkeep::Io>) -> Vec<OutboundDelegateMsg> {
        let net = crate::door::pump(c, io, &mut |c, id, state| answered(c, id, state));
        send(c, net)
    }

    fn reply(answer: Vec<u8>) -> OutboundDelegateMsg {
        OutboundDelegateMsg::ApplicationMessage(ApplicationMessage::new(answer).processed(true))
    }

    pub struct Identity;

    // THE MANIFEST: woken every minute (node ≥ 0.2.139, once the person grants this app Background) for UPKEEP with no
    // page open; a node that predates wake-ups ignores `wakeups` and runs it as before.
    #[delegate(manifest(lifecycle = [NodeStarted], capabilities = [Background], wakeups = [upkeep = 60]))]
    impl DelegateInterface for Identity {
        fn process(
            ctx: &mut DelegateCtx,
            _params: Parameters<'static>,
            origin: Option<MessageOrigin>,
            inbound: InboundDelegateMsg,
        ) -> Result<Vec<OutboundDelegateMsg>, DelegateError> {
            // THE DUTY BUDGET (FOUNDATION §3 R7: freenet 0.2.146 charges a run's wall time to the delegate, 10 ms/s, and
            // skips a wake-up while it is spent — nearly all of it the secret store's writes): the run's writes held
            // back and kept ONCE at its end (`flush`). A measuring build (`spend`) times each run with the node's own
            // clock and says it at the next wake-up.
            pending().clear();
            // (The runs that DRIVE say their lines; an answer's, a push's, a subscription's own run does not.)
            crate::door::loud(matches!(
                inbound,
                InboundDelegateMsg::WakeupFired { .. } | InboundDelegateMsg::ApplicationMessage(_) | InboundDelegateMsg::UserResponse(_) | InboundDelegateMsg::PutContractResponse(_) | InboundDelegateMsg::UpdateContractResponse(_)
            ));
            unsafe { RUNS += 1 };
            #[cfg(feature = "spend")]
            let (kind, t0) = {
                unsafe { STORE = crate::spend::Store::default() };
                (crate::spend::kind(&inbound), clock_us())
            };
            let out = run(ctx, origin, inbound);
            flush(ctx);
            #[cfg(feature = "spend")]
            {
                let us = clock_us().saturating_sub(t0).max(0) as u64;
                let store = unsafe { STORE };
                crate::spend::add(&mut Ctx(ctx), kind, us, store);
                flush(ctx);
            }
            out
        }
    }

    fn run(ctx: &mut DelegateCtx, origin: Option<MessageOrigin>, inbound: InboundDelegateMsg) -> Result<Vec<OutboundDelegateMsg>, DelegateError> {
        {
            match inbound {
                InboundDelegateMsg::ApplicationMessage(m) => {
                    // THE GATE: only a web app the node names is served; `None` (the node cannot say who asks) and
                    // another delegate are refused before any request is read.
                    let app = match origin {
                        Some(MessageOrigin::WebApp(id)) => Some(*id),
                        _ => None,
                    };
                    let mut c = Ctx(ctx);
                    match identity::serve_bytes(&mut c, &m.payload, app) {
                        identity::Out::Answer(answer) => {
                            let mut out = vec![reply(answer)];
                            // THE FOLLOWER NOW (a page asked): its round begun at once, when none is running.
                            if let Some(member) = identity::upkeep_take_now(&mut c) {
                                let now = clock_now(&c);
                                let io = crate::upkeep::now(&mut c, member, now);
                                traced(&mut c, "a page asked: the round now".into(), &io);
                                out.extend(pump(&mut c, io));
                            }
                            Ok(out)
                        }
                        // A question only the person can answer: the NODE shows it (naming the asking app itself), and
                        // re-enters here with their choice.
                        identity::Out::Ask(p) => Ok(vec![OutboundDelegateMsg::RequestUserInput(UserInputRequest {
                            request_id: p.id,
                            message: NotificationMessage::try_from(&serde_json::Value::String(p.message))
                                .map_err(|_| DelegateError::Other("prompt".into()))?,
                            responses: p.choices.into_iter().map(|c| ClientResponse::new(c.into_bytes())).collect(),
                        })]),
                    }
                }
                InboundDelegateMsg::UserResponse(r) => Ok(identity::serve_answer(&mut Ctx(ctx), r.request_id, &r.response)
                    .map(reply)
                    .into_iter()
                    .collect()),
                // A WAKE-UP: counted; the account's inbox read (and watched, so the node keeps it current); an
                // upkeep round started (admitting askers) when no page runs.
                InboundDelegateMsg::WakeupFired { .. } => {
                    let mut c = Ctx(ctx);
                    // (What every kind of run spent since the last wake-up: the duty budget's account, `spend`.)
                    #[cfg(feature = "spend")]
                    crate::spend::report(&mut c);
                    // (The inbox through the door too: got and followed once, its copy read after.)
                    let mut all: Vec<crate::upkeep::Io> = identity::upkeep_woke(&mut c).map(|id| crate::upkeep::Io::Get { id, subscribe: true }).into_iter().collect();
                    // (The answers kept since the last taking — an ask still out never holds them past a wake-up.)
                    for r in crate::door::take_answered(&mut c) {
                        if let crate::upkeep::Reply::Got { id, state } = r {
                            all.extend(answered(&mut c, id, state));
                        }
                    }
                    // (The door's new budget: what waited for it asked; a block not there whose backoff is due — the
                    // rounds that wanted it begin again, R7.)
                    let door = crate::door::woke(&mut c);
                    all.extend(door.io);
                    for id in &door.due {
                        all.extend(crate::account_round::notified(&mut c, id));
                    }
                    // (…and a listed table not there yet, due: the spaces whose rounds read it, which ask it again.)
                    for id in &door.due {
                        all.extend(crate::upkeep::notified_by(&mut c, id));
                    }
                    let now = clock_now(&c);
                    #[cfg(feature = "spend")]
                    let mut steps: Vec<String> = vec![format!("taken+door {}", all.len())];
                    #[cfg(feature = "spend")]
                    let mut n0 = all.len();
                    #[allow(unused_macros)]
                    macro_rules! step {
                        ($name:expr) => {
                            #[cfg(feature = "spend")]
                            {
                                steps.push(format!("{} {}", $name, all.len() - n0));
                                n0 = all.len();
                            }
                        };
                    }
                    all.extend(crate::upkeep::woke(&mut c, now));
                    step!("follow");
                    // RE-KEYS (a space's files after a removal), side by side with admissions.
                    all.extend(crate::rekey_round::woke(&mut c));
                    step!("rekey");
                    // HISTORY ASKS answered — their own step, whatever the keys round does (FOUNDATION (f)).
                    all.extend(crate::history_round::woke(&mut c, now));
                    step!("history");
                    // WITNESSING (TOKEN §7a), by the member's mandate, with no page open.
                    all.extend(crate::witness_round::woke(&mut c));
                    step!("witness");
                    // KEEPING (TOKEN §7a): the beacon's challenges answered, by the member's mandate, with no page open.
                    all.extend(crate::keeper_round::woke(&mut c));
                    step!("keeper");
                    // THE ACCOUNT's TREE (K8.5): a device added or taken out, with no page of the account open.
                    all.extend(crate::account_round::woke(&mut c));
                    step!("account");
                    #[cfg(feature = "spend")]
                    identity::upkeep_trace(&mut c, &[format!("wake-up steps (requests each): {}", steps.join(", "))]);
                    traced(&mut c, "wake-up".into(), &all);
                    Ok(pump(&mut c, all))
                }
                // The inbox as the node holds it; anything else, an answer upkeep waits for.
                InboundDelegateMsg::GetContractResponse(r) => {
                    let mut c = Ctx(ctx);
                    let id: [u8; 32] = *r.contract_id;
                    let state = r.state.map(|s| s.as_ref().to_vec());
                    let got = state.as_ref().map_or("NOT FOUND".to_string(), |st| format!("{}B", st.len()));
                    // THE DOOR's ASK ANSWERED: kept (its copy, its entry — FOUNDATION §3 R7: an answer's run writes only
                    // itself); the rounds driven once no ask is out — every answer taken together, from the door's copies.
                    if crate::door::got(&mut c, &id, state.as_deref()) {
                        if crate::door::outstanding(&c) {
                            return Ok(Vec::new());
                        }
                        crate::door::loud(true);
                        let taken = crate::door::take_answered(&mut c);
                        let n = taken.len();
                        let mut io = Vec::new();
                        for r in taken {
                            if let crate::upkeep::Reply::Got { id, state } = r {
                                io.extend(answered(&mut c, id, state));
                            }
                        }
                        traced(&mut c, format!("GOT {} {got} — the last out: {n} answer(s) taken", id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>()), &io);
                        return Ok(pump(&mut c, io));
                    }
                    let io = answered(&mut c, id, state);
                    traced(&mut c, format!("GOT {} {got}", id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>()), &io);
                    Ok(pump(&mut c, io))
                }
                InboundDelegateMsg::PutContractResponse(r) => {
                    let mut c = Ctx(ctx);
                    let now = clock_now(&c);
                    let (id, ok): ([u8; 32], bool) = (*r.contract_id, r.result.is_ok());
                    crate::door::written(&mut c, &id);
                    let mut io = crate::upkeep::replied(&mut c, crate::upkeep::Reply::Put { id, ok }, now);
                    io.extend(crate::rekey_round::run_now(&mut c));
                    traced(&mut c, format!("PUT {} {}", id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>(), if ok { "ok" } else { "REFUSED" }), &io);
                    Ok(pump(&mut c, io))
                }
                InboundDelegateMsg::UpdateContractResponse(r) => {
                    let mut c = Ctx(ctx);
                    let now = clock_now(&c);
                    let (id, ok): ([u8; 32], bool) = (*r.contract_id, r.result.is_ok());
                    let mut io = crate::upkeep::replied(&mut c, crate::upkeep::Reply::Updated { id, ok }, now);
                    io.extend(crate::rekey_round::run_now(&mut c));
                    traced(&mut c, format!("UPDATED {} {}", id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>(), if ok { "ok" } else { "REFUSED" }), &io);
                    Ok(pump(&mut c, io))
                }
                // A SUBSCRIPTION's answer (the door's copy current once taken) and a SUBSCRIBED contract's change (the
                // door's copy replaced; the rounds that read it begun) — FOUNDATION §3 R7.
                InboundDelegateMsg::SubscribeContractResponse(r) => {
                    let mut c = Ctx(ctx);
                    let id: [u8; 32] = *r.contract_id;
                    crate::door::subscribed(&mut c, &id, r.result.is_ok());
                    traced(&mut c, format!("SUBSCRIBED {} {}", id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>(), match &r.result { Ok(()) => "ok".to_string(), Err(e) => format!("REFUSED {e}") }), &[]);
                    Ok(Vec::new())
                }
                InboundDelegateMsg::ContractNotification(n) => {
                    let mut c = Ctx(ctx);
                    let id: [u8; 32] = *n.contract_id;
                    crate::door::notified(&mut c, &id, n.new_state.as_ref());
                    // (A change: the spaces whose rounds read it marked, the follower's and the files round's — R7.)
                    crate::rekey_round::notified_by(&mut c, &id);
                    let mut io = crate::upkeep::notified_by(&mut c, &id);
                    // (…and the account rounds that read it.)
                    io.extend(crate::account_round::notified(&mut c, &id));
                    traced(&mut c, format!("NOTIFIED {} {}B", id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>(), n.new_state.as_ref().len()), &io);
                    Ok(pump(&mut c, io))
                }
                InboundDelegateMsg::Lifecycle(_) => Ok(Vec::new()),
                _ => Ok(Vec::new()),
            }
        }
    }
}
