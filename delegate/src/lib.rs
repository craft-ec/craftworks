//! THE IDENTITY DELEGATE the node runs: the identity's rules (`craftworks_identity::serve_bytes`) over the real delegate
//! context, and UPKEEP when the node wakes it. The entry is behind `freenet-main-delegate` (OFF natively).

/// A SECTION OF A RUN TIMED (`spend` builds only: the per-run profile, 12-23) — elsewhere just the expression.
macro_rules! sec {
    ($n:expr, $e:expr) => {{
        #[cfg(feature = "spend")]
        let __t = crate::spend::now_us();
        let __r = $e;
        #[cfg(feature = "spend")]
        crate::spend::sec($n, __t);
        __r
    }};
}

pub mod bytes;
pub mod commit;
pub mod live;
pub mod kept;
pub mod first;
pub mod file_io;
pub mod recode;
pub mod rekey;
pub mod rekey_round;
pub mod table;
pub mod write;
pub mod upkeep;
// G2c: THE PICTURE (the one builder and judge of a group's key inputs) and THE DECISIONS (each taking its proof).
pub mod picture;
pub mod acts;
pub mod circles;
pub mod decide;
pub mod held_up;
pub mod reads;
pub mod account_round;
pub mod codes;
pub mod door;
pub mod duty;
pub mod versioned;
pub mod history_round;
pub mod node;
pub mod work;
#[cfg(feature = "spend")]
pub mod spend;
#[cfg(test)]
mod testnet;
#[cfg(test)]
mod sim_tests;
#[cfg(test)]
mod table_tests;
#[cfg(test)]
mod follow_tests;
#[cfg(test)]
mod testhost;
#[cfg(test)]
mod account_tests;
#[cfg(test)]
mod commit_tests;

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
    pub(crate) static mut STORE: crate::spend::Store = crate::spend::Store { gets: 0, sets: 0, same: 0, get_us: 0, set_us: 0, bytes: 0, load_us: 0, load_kb: 0, segs: 0, flush_us: 0, whole_us: 0, flush_kb: 0, decide_us: 0 };
    #[cfg(feature = "spend")]
    fn clock_us() -> i64 {
        freenet_stdlib::time::now().timestamp_micros()
    }

    // A RUN's WRITES, held until it ends (FOUNDATION §3 R7, the duty budget: a write costs the node 6–12 ms — the secret
    // store's own persistence, measured 11-03 — a read ~0.02 ms): every write of the run lands here, every read sees
    // it, and at the run's end (`flush`) each key is written ONCE — and not at all if the store holds those bytes
    // already. A round stepped again and again in one run (its answers taken from the door's copies, `pump`) writes its
    // state once, not once a step. A RUN COMMITS IN ONE WRITE (`commit`): its changes go into the JOURNAL — one secret,
    // read over the store — so a run freenet KILLS during its flush (its 5 s backstop) leaves every key old or every key
    // new, never a prefix (live k90 on 09084ec, 12-10: a door entry kept without the list naming it).
    static mut PENDING: Option<std::collections::BTreeMap<Vec<u8>, Vec<u8>>> = None;
    /// THE JOURNAL as this run read it (`commit::load`, at its start).
    static mut JOURNAL: Option<crate::commit::Journal> = None;
    #[allow(static_mut_refs)]
    fn journal() -> &'static mut crate::commit::Journal {
        unsafe { JOURNAL.get_or_insert_with(Default::default) }
    }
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

    /// THE STORE AS KEPT (`commit`): its reads the store's own; each write one host call (timed in a `spend` build).
    struct Raw<'a>(&'a mut DelegateCtx);
    impl crate::commit::Store for Raw<'_> {
        fn stored(&self, key: &[u8]) -> Option<Vec<u8>> {
            stored(self.0, key)
        }
        fn keep(&mut self, key: &[u8], value: &[u8]) {
            #[cfg(feature = "spend")]
            let t0 = clock_us();
            if value.is_empty() && crate::commit::bulk(key) {
                self.0.remove_secret(key);
            } else {
                assert!(self.0.set_secret(key, value), "the secret store did not keep a secret");
            }
            #[cfg(feature = "spend")]
            {
                crate::spend::wrote(key);
                crate::spend::wrote_sized(value.len(), clock_us().saturating_sub(t0).max(0) as u64);
                unsafe {
                    STORE.sets += 1;
                    STORE.flush_kb += value.len() as u64;
                    STORE.bytes += value.len() as u64;
                    STORE.set_us += clock_us().saturating_sub(t0).max(0) as u64;
                }
            }
        }
    }

    /// Whether this run changed any key (a write of what is there changes nothing).
    fn moved(c: &Ctx) -> bool {
        pending().iter().any(|(k, v)| journal().get(k).cloned().or_else(|| stored(c.0, k)).as_deref() != Some(v.as_slice()))
    }

    /// The run's writes kept (at its end): its changes committed in ONE write — a segment of the journal, or its
    /// compaction and the journal written out where the run may spend: a FREE run (`duty::free`: a page's request or a
    /// leg of one — freenet never charges it); an unprompted run only past the journal's hard bound (`commit::flush`).
    fn flush(ctx: &mut DelegateCtx) {
        let spare = crate::duty::free();
        let writes = std::mem::take(pending());
        #[cfg(feature = "spend")]
        let n = writes.len() as u64;
        let _made = crate::commit::flush(&mut Raw(ctx), journal(), writes, spare, spare);
        #[cfg(feature = "spend")]
        unsafe {
            STORE.same += n.saturating_sub(_made as u64)
        };
    }

    /// ONE KEY KEPT AT ONCE, past the run's journal: there should freenet kill the run (`node::overdue_wakeup`). Never a
    /// key a run also writes through its journal, which is read first.
    fn keep_now(c: &mut Ctx, key: &[u8], value: &[u8]) {
        assert!(c.0.set_secret(key, value), "the secret store did not keep a secret");
    }

    impl identity::Host for Ctx<'_> {
        fn get_secret(&self, key: &[u8]) -> Option<Vec<u8>> {
            if let Some(v) = pending().get(key) {
                return Some(v.clone());
            }
            if let Some(v) = journal().get(key) {
                return Some(v.clone());
            }
            stored(self.0, key)
        }
        fn set_secret(&mut self, key: &[u8], value: &[u8]) -> bool {
            pending().insert(key.to_vec(), value.to_vec());
            true
        }
        fn run_writes(&self) -> usize {
            pending().len()
        }
        fn node_holds(&self, id: &[u8; 32]) -> Option<Option<Vec<u8>>> {
            Some(self.0.get_contract_state(id))
        }
    }


    fn get(id: [u8; 32]) -> OutboundDelegateMsg {
        OutboundDelegateMsg::GetContractRequest(GetContractRequest::new(ContractInstanceId::new(id)))
    }
    fn subscribe(id: [u8; 32]) -> OutboundDelegateMsg {
        OutboundDelegateMsg::SubscribeContractRequest(SubscribeContractRequest::new(ContractInstanceId::new(id)))
    }

    /// Whether this node holds a contract: a read of one it lacks waits on the network.
    fn holds(c: &Ctx, id: &[u8; 32]) -> bool {
        identity::Host::node_holds(c, id).flatten().is_some()
    }

    /// A read of a contract the node holds, followed (`follow`) from before its answer: no change falls between the two.
    fn read(id: [u8; 32], follow: bool) -> Vec<OutboundDelegateMsg> {
        follow.then(|| subscribe(id)).into_iter().chain([get(id)]).collect()
    }

    /// A WAKE-UP's STEP after the node's start: what is followed asked for again (`door::refollow`).
    fn refollow(c: &mut Ctx) -> Vec<OutboundDelegateMsg> {
        let r = crate::door::refollow(c);
        let mut out: Vec<_> = r.ask.into_iter().map(subscribe).collect();
        for (id, state) in r.changed {
            let (io, sent) = crate::node::notified(c, id, &state);
            traced(c, format!("CHANGED while not told {} {}B", id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>(), state.len()), &io);
            out.extend(send(c, sent));
        }
        out
    }

    /// Upkeep's asks, as the node's messages: what the node lacks is asked of the network by the page while one is open,
    /// and followed only while it is here (`first`).
    fn send(c: &mut Ctx, io: Vec<crate::upkeep::Io>) -> Vec<OutboundDelegateMsg> {
        use crate::upkeep::{Code, Io};
        let io = crate::first::sends(c, io, holds);
        let mut out = Vec::new();
        for x in io {
            match x {
                Io::Get { id, subscribe } => out.extend(read(id, subscribe)),
                Io::Put { code, params, state } => {
                    let key = match code {
                        Code::Bag => identity::UPKEEP_BAG,
                        Code::Tail => identity::UPKEEP_TAIL,
                        Code::Sealed => identity::UPKEEP_SEALED,
                        Code::Piece => identity::UPKEEP_PIECE,
                        Code::Block => crate::codes::BLOCK_CODE,
                    };
                    let Some(code) = sec!("codes::get", crate::codes::get(c, key)) else { continue };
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
        // (WHAT THIS NODE MADE, IT FOLLOWS: a node serves others what it uses — `door::to_follow`.)
        // (One it wrote and no longer holds: its subscription would wait on the network, and an open page behind it — taken
        // as refused, its place given back. No page: said, and asked.)
        for id in crate::door::to_follow(c) {
            let held = holds(c, &id);
            if !held {
                let page = crate::first::here(c);
                identity::upkeep_trace(c, &[format!("door: {} made here is not on this node: {}", identity::hex(&id[..4]), if page { "not followed, a page is open" } else { "followed over the network" })]);
                if page {
                    let io = crate::node::subscribed(c, id, false);
                    out.extend(send(c, io));
                    continue;
                }
            }
            out.push(subscribe(id));
        }
        out
    }

    /// A GET ANSWERED — by the node, or NOT THERE by the page that asked the network (`first`).
    fn got(c: &mut Ctx, id: [u8; 32], state: Option<Vec<u8>>) -> Vec<OutboundDelegateMsg> {
        use crate::first::Next;
        // (What this node keeps, read: no round's — after the node's start, the next of it.)
        if crate::kept::mine(c, &id) {
            let io = crate::kept::next(c, &id);
            return if io.is_empty() { Vec::new() } else { send(c, io) };
        }
        let h = id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>();
        let mut msgs = Vec::new();
        match crate::first::got(c, &id, state.as_deref()) {
            Next::Nothing | Next::Again { moved: false } => {}
            Next::Follow if holds(c, &id) || !crate::first::here(c) => msgs.extend(read(id, true)),
            // (Not there, or got and not kept by this node: its subscription would wait on the network with a page open.)
            Next::Follow | Next::Unfollow => {
                let out = crate::node::subscribed(c, id, false);
                msgs.extend(send(c, out));
            }
            Next::Again { moved: true } => {
                let state = state.unwrap_or_default();
                let (io, out) = crate::node::notified(c, id, &state);
                traced(c, format!("MOVED {h} {}B (before it was followed)", state.len()), &io);
                return send(c, out);
            }
        }
        let got = state.as_ref().map_or("NOT FOUND".to_string(), |st| format!("{}B", st.len()));
        let Some((n, io, out)) = crate::node::got(c, id, state) else { return msgs };
        traced(c, if n > 0 { format!("GOT {h} {got} — the last out: {n} answer(s) taken") } else { format!("GOT {h} {got}") }, &io);
        msgs.extend(send(c, out));
        msgs
    }

    /// THE NODE's DEBUG TRACE at the one door: what came in, and every request this call sends out (`identity::upkeep_trace`).
    fn traced(c: &mut Ctx, inbound: String, io: &[crate::upkeep::Io]) {
        sec!("traced", traced_(c, inbound, io))
    }
    fn traced_(c: &mut Ctx, inbound: String, io: &[crate::upkeep::Io]) {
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

    // THROUGH THE DOOR (`node::pump` — the cost gate drives the same): what goes out, as the node's messages.
    fn pump(c: &mut Ctx, io: Vec<crate::upkeep::Io>) -> Vec<OutboundDelegateMsg> {
        let net = crate::node::pump(c, io);
        let net = crate::door::metered(c, net);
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
            // (freenet 0.2.146 charges an unprompted run's wall time to the delegate, 10 ms/s, and skips a wake-up while it
            // is spent — nearly all of it the secret store's writes: the run's writes held back and kept ONCE at its end,
            // `flush`. A measuring build (`spend`) times each run with the node's own clock and says it at the next wake-up.)
            #[cfg(feature = "spend")]
            let entry_us = clock_us();
            pending().clear();
            // (The journal read first: the newest value of the keys runs changed lately — `commit`.)
            #[cfg(feature = "spend")]
            let l0 = clock_us();
            *journal() = crate::commit::load(&Raw(ctx));
            crate::upkeep::live_drop();
            crate::rekey_round::live_drop();
            #[cfg(feature = "spend")]
            let (load_us, load_kb, segs) = ((clock_us() - l0).max(0) as u64, (journal().bytes() / 1024) as u64, journal().segments());
            // (A PAGE's REQUEST is free — and an answer to what a free run sent: `node::got`, `put`, … say so, `duty`.)
            crate::duty::set_free(matches!(inbound, InboundDelegateMsg::ApplicationMessage(_) | InboundDelegateMsg::UserResponse(_)));
            // (The runs that DRIVE say their lines; an answer's, a push's, a subscription's own run does not.)
            crate::door::loud(matches!(
                inbound,
                InboundDelegateMsg::WakeupFired { .. } | InboundDelegateMsg::ApplicationMessage(_) | InboundDelegateMsg::UserResponse(_) | InboundDelegateMsg::PutContractResponse(_) | InboundDelegateMsg::UpdateContractResponse(_)
            ));
            unsafe { RUNS += 1 };
            // (The run's clock, for the write spacing — `door::spaced`, FOUNDATION "A WRITE IS SPACED".)
            crate::door::set_now_ms((freenet_stdlib::time::now().timestamp_micros().max(0) / 1000) as u64);
            // (WHERE IN ITS CHAIN this call is, `door::call_begins`: an instance is one call; an answer's goes on with its
            // chain, anything else begins one. Kept in the context, never the store: it costs a run no write, and a node
            // that loses it begins again at 1.)
            if unsafe { RUNS } == 1 {
                let goes_on = matches!(
                    inbound,
                    InboundDelegateMsg::GetContractResponse(_)
                        | InboundDelegateMsg::PutContractResponse(_)
                        | InboundDelegateMsg::UpdateContractResponse(_)
                        | InboundDelegateMsg::SubscribeContractResponse(_)
                        | InboundDelegateMsg::UserResponse(_)
                );
                let kept = goes_on.then(|| ctx.read());
                let at = crate::door::call_begins(&mut Ctx(ctx), kept, matches!(inbound, InboundDelegateMsg::ApplicationMessage(_)));
                ctx.write(&at);
            }
            #[cfg(feature = "spend")]
            let (kind, t0) = {
                unsafe { STORE = crate::spend::Store { load_us, load_kb, segs, ..Default::default() } };
                (crate::spend::kind(&inbound), clock_us())
            };
            let was = identity::upkeep_first(&Ctx(ctx));
            let mut woke = matches!(inbound, InboundDelegateMsg::WakeupFired { .. });
            // (A TOOL's request, no page's: what it is answered reaches no page, so none is told or asked there — its
            // silence would count from a question it never got.)
            let tool = matches!(inbound, InboundDelegateMsg::ApplicationMessage(_)) && !matches!(origin, Some(MessageOrigin::WebApp(_)));
            let mut out = run(ctx, origin, inbound, &mut woke);
            // (NEW READS FOR THE PAGE, said in the run that wants them: its page has them with the answer, `first`.)
            // (Or the page asked whether it is still there.)
            let told = if tool { None } else { crate::first::tells(&mut Ctx(ctx), &was, woke) };
            if let (Some(wanted), Ok(o)) = (told, &mut out) {
                o.push(reply(identity::encode_answer(identity::FIRST_ID, &identity::Answer::FirstReads { wanted })));
            }
            #[cfg(feature = "spend")]
            let (f0, run_get_us, run_gets) = (clock_us(), unsafe { STORE.get_us }, unsafe { STORE.gets });
            flush(ctx);
            #[cfg(feature = "spend")]
            {
                let exit_us = clock_us();
                let us = exit_us.saturating_sub(t0).max(0) as u64;
                let mut store = unsafe { STORE };
                store.flush_us = (exit_us - f0).max(0) as u64;
                store.whole_us = (exit_us - entry_us).max(0) as u64;
                // (The decision: the run's own time less its store reads — the commit's reads are the commit's.)
                store.decide_us = ((f0 - t0).max(0) as u64).saturating_sub(run_get_us);
                store.get_us = run_get_us;
                store.gets = run_gets;
                let mut sent = crate::spend::Sent::default();
                if let Ok(o) = &out {
                    for m in o {
                        match m {
                            OutboundDelegateMsg::PutContractRequest(p) => {
                                sent.puts += 1;
                                sent.put_kb += (p.state.as_ref().len() / 1024) as u32;
                            }
                            OutboundDelegateMsg::UpdateContractRequest(_) => sent.updates += 1,
                            OutboundDelegateMsg::GetContractRequest(_) => sent.gets += 1,
                            OutboundDelegateMsg::SubscribeContractRequest(_) => sent.subs += 1,
                            _ => {}
                        }
                    }
                }
                crate::spend::add(&mut Ctx(ctx), kind, us, store);
                crate::spend::secs_flush(&mut Ctx(ctx), kind);
                crate::spend::flushed(&mut Ctx(ctx), kind, f0.saturating_sub(t0).max(0) as u64, (exit_us - f0).max(0) as u64);
                // (Its measuring flush, below, is as long as the run's own: taken out of the next gap.)
                crate::spend::whole(&mut Ctx(ctx), kind, entry_us, exit_us, exit_us - f0, sent);
                unsafe { crate::spend::MEASURING = true };
                flush(ctx);
                unsafe { crate::spend::MEASURING = false };
            }
            out
        }
    }

    fn run(ctx: &mut DelegateCtx, origin: Option<MessageOrigin>, inbound: InboundDelegateMsg, woke: &mut bool) -> Result<Vec<OutboundDelegateMsg>, DelegateError> {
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
                        identity::Out::Answer(mut answer) => {
                            // (A tool on the node's own socket — no app origin — is no page: nothing more.)
                            if app.is_none() {
                                return Ok(vec![reply(answer)]);
                            }
                            // A PAGE ASKED (it is open: `door::page_open`); THE FOLLOWER NOW (a page asked): its round
                            // begun at once, when none is running — one entry (`node::page_asked`), the cost gate's;
                            // the node reads for itself (ONE READ PATH).
                            // (One with no session here, its login open, gets nothing for the delegate: `first`.)
                            if !matches!(identity::decode_answer(&answer), Some((_, identity::Answer::Refused(identity::Why::NoSession)))) {
                                crate::first::heard(&mut c);
                            }
                            let (io, decided) = crate::node::page_asked_deciding(&mut c);
                            traced(&mut c, "a page asked".into(), &io);
                            let mut sent = send(&mut c, io);
                            // (WHAT THE PAGE GOT FOR IT, `first`: there — the node's copy read; not there — answered so.)
                            for (id, there) in identity::upkeep_take_first_said(&mut c) {
                                if !there {
                                    sent.extend(got(&mut c, id, None));
                                    continue;
                                }
                                let held = holds(&c, &id);
                                if let Some(crate::upkeep::Io::Get { id, subscribe }) = crate::first::there(&mut c, &id, held) {
                                    sent.extend(read(id, subscribe));
                                }
                            }
                            // (FREENET RUNS NO WAKE-UP: its step here, `node::overdue_wakeup`.)
                            if let Some((io, out)) = crate::node::overdue_wakeup(&mut c, "a page's request", crate::door::ran_ms(), keep_now) {
                                *woke = true;
                                traced(&mut c, "a wake-up's step, a page asked".into(), &io);
                                sent.extend(send(&mut c, out));
                                sent.extend(refollow(&mut c));
                            }
                            // A `Decide` ANSWERED AFTER ITS ROUND (G2c 3b, `node::decided_answer`): what this request
                            // decided, and what it waits for the page to get.
                            if let Some((member, space)) = decided {
                                if let Some((id, identity::Answer::Decided { .. })) = identity::decode_answer(&answer) {
                                    let mut d = crate::node::decided_answer(&c, &member, space);
                                    if let identity::Answer::Decided { wanted, .. } = &mut d {
                                        // (What the node keeps, `kept`, is no round's: a decision never waits on it.)
                                        *wanted = identity::upkeep_first(&c).into_iter().filter(|id| crate::door::waits(&c, id)).collect();
                                    }
                                    answer = identity::encode_answer(id, &d);
                                }
                            }
                            let mut out = vec![reply(answer)];
                            out.extend(sent);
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
                    let (all, out) = crate::node::wakeup(&mut c);
                    traced(&mut c, "wake-up".into(), &all);
                    // (NOTHING ELSE TO SEND, or the node just started: what this node keeps, read — `kept`.)
                    let idle = out.is_empty();
                    let mut out = send(&mut c, out);
                    if idle && out.is_empty() || crate::kept::behind(&c) {
                        let now = crate::door::now_ms();
                        let io = crate::kept::woke(&mut c, now);
                        out.extend(send(&mut c, io));
                    }
                    out.extend(refollow(&mut c));
                    Ok(out)
                }
                // The inbox as the node holds it; anything else, an answer upkeep waits for.
                InboundDelegateMsg::GetContractResponse(r) => {
                    let mut c = Ctx(ctx);
                    let id: [u8; 32] = *r.contract_id;
                    Ok(got(&mut c, id, r.state.map(|s| s.as_ref().to_vec())))
                }
                InboundDelegateMsg::PutContractResponse(r) => {
                    let mut c = Ctx(ctx);
                    let (id, ok): ([u8; 32], bool) = (*r.contract_id, r.result.is_ok());
                    // (STORED HERE, NOT PUBLISHED — freenet's words, `contract.rs` `publish_delegate_put`: put again later.)
                    if r.result.as_ref().is_err_and(|e| e.contains("not published")) {
                        let (_, out) = crate::node::put_unpublished(&mut c, id);
                        return Ok(send(&mut c, out));
                    }
                    let (io, out) = crate::node::put(&mut c, id, ok);
                    // (An answer that moved nothing — a burned piece's, a write nobody waits on: its run writes nothing,
                    // not even its line — the journal's one write would be the trace's alone, FOUNDATION §3 R7.)
                    if !ok || !io.is_empty() || !out.is_empty() || moved(&c) {
                        traced(&mut c, format!("PUT {} {}", id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>(), if ok { "ok" } else { "REFUSED" }), &io);
                    }
                    Ok(send(&mut c, out))
                }
                InboundDelegateMsg::UpdateContractResponse(r) => {
                    let mut c = Ctx(ctx);
                    let (id, ok): ([u8; 32], bool) = (*r.contract_id, r.result.is_ok());
                    let (io, out) = crate::node::updated(&mut c, id, ok);
                    if !ok || !io.is_empty() || !out.is_empty() || moved(&c) {
                        traced(&mut c, format!("UPDATED {} {}", id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>(), if ok { "ok" } else { "REFUSED" }), &io);
                    }
                    Ok(send(&mut c, out))
                }
                // A SUBSCRIPTION's answer (the door's copy current once taken) and a SUBSCRIBED contract's change (the
                // door's copy replaced; the rounds that read it begun) — FOUNDATION §3 R7.
                InboundDelegateMsg::SubscribeContractResponse(r) => {
                    let mut c = Ctx(ctx);
                    let id: [u8; 32] = *r.contract_id;
                    let was = crate::door::followed(&c, &id);
                    let out = crate::node::subscribed(&mut c, id, r.result.is_ok());
                    if !(was && r.result.is_ok() && out.is_empty()) {
                        traced(&mut c, format!("SUBSCRIBED {} {}", id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>(), match &r.result { Ok(()) => "ok".to_string(), Err(e) => format!("REFUSED {e}") }), &[]);
                    }
                    Ok(send(&mut c, out))
                }
                InboundDelegateMsg::ContractNotification(n) => {
                    let mut c = Ctx(ctx);
                    let id: [u8; 32] = *n.contract_id;
                    let (io, out) = crate::node::notified(&mut c, id, n.new_state.as_ref());
                    traced(&mut c, format!("NOTIFIED {} {}B", id[..4].iter().map(|x| format!("{x:02x}")).collect::<String>(), n.new_state.as_ref().len()), &io);
                    let mut sent = send(&mut c, out);
                    // (FREENET RUNS NO WAKE-UP: its step here, `node::overdue_wakeup`.)
                    if let Some((io, out)) = crate::node::overdue_wakeup(&mut c, "a notification", crate::door::ran_ms(), keep_now) {
                        *woke = true;
                        traced(&mut c, "a wake-up's step, a notification".into(), &io);
                        sent.extend(send(&mut c, out));
                        sent.extend(refollow(&mut c));
                    }
                    Ok(sent)
                }
                // THE NODE STARTED: what it keeps is read again from the beginning (`kept`), at the next wake-up, and what it
                // follows asked for again (`door::refollow`).
                InboundDelegateMsg::Lifecycle(_) => {
                    crate::door::started(&mut Ctx(ctx));
                    crate::kept::started(&mut Ctx(ctx));
                    Ok(Vec::new())
                }
                _ => Ok(Vec::new()),
            }
        }
    }
}
