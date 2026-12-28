//! WHAT THE NODE SAID: a frame decoded, and handed to whoever waits on it.

use super::*;

impl PageIo {
    /// Node answers this page did not own (see `others`), oldest first.
    pub fn take_others(&mut self) -> Vec<Incoming> {
        std::mem::take(&mut self.others)
    }

    /// A frame from the node.
    ///
    /// Returns whether the frame was THIS page's — what it asked for, by
    /// contract id or key. One socket can carry several pages (a person's own
    /// tree and the trees they read, sdk#239): each is offered every frame and
    /// takes only its own, and a frame nobody takes is counted once, by the
    /// caller. So a frame that is not this page's is left alone here, not
    /// counted as unusable.
    pub fn inbound(&mut self, bytes: &[u8], now: Ms) -> bool {
        let incoming = wire::unframe(&mut self.frames, bytes);
        if !self.owns(&incoming) {
            return false;
        }
        match incoming {
            Incoming::Got { id, state } | Incoming::GotWhole { id, state, .. } => {
                if id == self.register_id {
                    self.head(HeadEvent::Got, now);
                    // The GET that carried `subscribe` was answered: the node
                    // holds this page's subscription to the head (sdk#259).
                    self.sub(SubEvent::Got);
                    // The head WHOLE (root ‖ ledger), tolerantly: the root is
                    // the value's first 32 bytes whatever ledger follows.
                    self.server.node(Answer::Head { label: Label::Head, read: page::HeadRead::from_record(&state) }, now);
                } else if let Some(app) = self.site_by_id(&id) {
                    // A site's record is its framing's META. A state that does not frame is no answer (the site
                    // contract admits none): named, and the read stays silent, re-asked on the RTO.
                    match contract_keys::site::framing(&state) {
                        Some((meta, _)) => {
                            let read = page::HeadRead::from_record(meta);
                            self.server.node(Answer::Head { label: Label::Site(app), read }, now)
                        }
                        None => self.say(page::unusable::Site::of("page-io::said::site-not-web"), format!("a site state for {app} that is not a web framing")),
                    }
                } else if let Some(cid) = self.by_contract.get(&id).copied() {
                    let body = wire::block::block_of_state(&state).map(|(_, b)| b.to_vec()).unwrap_or_default();
                    self.server.node(Answer::Got { id: cid, bytes: body }, now);
                } else {
                    self.say(page::unusable::Site::of("page-io::said::get-unasked"), "a GET answer for a contract this page never asked".into());
                }
            }
            // A REFUSAL is not an answer about the contract: only the node's
            // NotFound says it is absent (#332 ruling). A refused GET stays
            // unanswered and the page's sender re-asks it on the RTO (rule 7);
            // read as absent, a head refusal on a signer with no record would
            // open an empty tree over an app that exists, and a block
            // refusal would end a read the next ask could serve.
            Incoming::GetFailed { id, why: wire::GetFail::Refused(_) } => {
                if id == self.register_id {
                    self.head_failed += 1;
                    self.sub(SubEvent::Refused);
                }
            }
            // TOO LARGE TO READ IS AN ANSWER (rule 8; the builder's site re-asked for ever): a site's read-back ENDS its
            // publication, named; any other GET is named (a head or a block is never near the bound).
            Incoming::GetFailed { id, why: wire::GetFail::TooLarge { bytes } } => {
                let said = |what: &str| format!("the node answered {what} with {bytes} bytes, over the {} this page reads (wire::MAX_REASSEMBLED)", wire::MAX_REASSEMBLED);
                if let Some(app) = self.site_by_id(&id) {
                    let said = said(&format!("{app}'s site read"));
                    self.say(page::unusable::Site::of("page-io::said::site-too-large"), said.clone());
                    self.server.node(Answer::SiteUnreadable { app, said }, now);
                } else if id == self.register_id {
                    self.say(page::unusable::Site::of("page-io::said::head-too-large"), said("the head's read"));
                } else if self.by_contract.contains_key(&id) {
                    self.say(page::unusable::Site::of("page-io::said::block-too-large"), said("a block's read"));
                } else {
                    self.say(page::unusable::Site::of("page-io::said::get-unasked"), "a GET answer for a contract this page never asked".into());
                }
            }
            // (An EMPTY answer — the contract held with no state — is the same fact: nothing written there.)
            Incoming::GetFailed { id, why: wire::GetFail::NotFound | wire::GetFail::Empty } => {
                if let Some(app) = self.site_by_id(&id) {
                    // No site at this address: the genesis (only a NotFound says so).
                    self.server.node(Answer::Head { label: Label::Site(app), read: None }, now);
                } else if id == self.register_id {
                    self.head_failed += 1;
                    self.sub(SubEvent::NotFound);
                    // The node's explicit NotFound for the head — which a
                    // PEERED node can answer falsely (F55) — is "no head" ONLY if the signer holds no
                    // record for this register. Otherwise the head exists and
                    // this is SILENCE: re-asked on the RTO with no end (rule 8),
                    // shown as "not answering for N s". Opening an empty tree over an existing app
                    // would have its first commit PUT a second register that
                    // F56 then merges against the real one (sdk#175). Machine 2 decides which.
                    self.head(HeadEvent::NotFound, now);
                } else if let Some(cid) = self.by_contract.get(&id).copied() {
                    self.server.node(Answer::GetMissed(cid), now);
                }
            }
            Incoming::Ack(wire::AckKind::Put(key)) | Incoming::Ack(wire::AckKind::Updated(key, _))
                if key == self.register_key || self.by_key.contains_key(&key) =>
            {
                if key == self.register_key {
                    self.head(HeadEvent::PutAcked, now);
                    self.server.node(Answer::Updated { label: Label::Head }, now);
                } else if let Some(cid) = self.by_key.get(&key).copied() {
                    self.server.node(Answer::PutOk(cid), now);
                }
            }
            // THE SIGNER'S REGISTRATION ANSWERED — or, once it has been, an
            // EMPTY response to its outstanding first request. `wire::unframe`
            // maps ANY empty DelegateResponse to `Ack(Registered)`, so the two
            // look alike: the first is the registration, and any after it,
            // while the first request is out, is "no answer" — re-sent by the
            // page's sender on its RTO — never a second registration.
            //
            // Except when this page only ASKS: then it registered nothing, and
            // (measured on 0.2.136) a node WITHOUT the signer delegate answers
            // a request to it EMPTY — the node's own answer, "no such signer
            // here" (another user's node). A page that registered the signer itself
            // reads an EMPTY as a request that arrived before the registration
            // took (#260) — NOT an answer — and leaves it to the RTO.
            Incoming::Ack(wire::AckKind::Registered(key)) if key == self.art.signer.to_string() => {
                self.open(OpenEvent::EmptyAck("no signer on this node: it answered EMPTY".into()));
            }
            // "NO SUCH DELEGATE HERE", naming it: what 0.2.137+ answers where 0.2.136 answered EMPTY (#5729, sdk#439).
            // The same two readings as the EMPTY above: to a page only ASKING, the answer; to a page that registered
            // the signer itself, a request that arrived before the registration took -- not an answer, re-sent on
            // the RTO.
            Incoming::DelegateMissing { key } if key == self.art.signer.to_string() => {
                self.open(OpenEvent::DelegateMissing("no signer on this node: it answered Missing".into()));
            }
            Incoming::DelegateMissing { key } => self.say(page::unusable::Site::of("page-io::said::delegate-missing"), format!("the node has no delegate {key}")),
            // The node's delegate BACKOFF after a failure: not an answer to anything; the request it throttled is
            // re-sent on the page's clock. Never a refusal (sdk#439).
            Incoming::DelegateThrottled { .. } => {}
            // The node about itself and its peers: asked by another reader on the socket (storage proofs), never here.
            Incoming::NodeSelf { .. } | Incoming::Peers(_) => {}
            // A site's PUT was answered: the page reads it back (it says nothing about which record was kept).
            Incoming::Ack(wire::AckKind::Put(key)) | Incoming::Ack(wire::AckKind::Updated(key, _)) if self.site_by_key(&key).is_some() => {
                let app = self.site_by_key(&key).expect("matched");
                self.server.node(Answer::Updated { label: Label::Site(app) }, now)
            }
            Incoming::PutFailed { key, said } if self.site_by_key(&key).is_some() => {
                let app = self.site_by_key(&key).expect("matched");
                self.put_refused(Refused::Site(app), said, now)
            }
            // The app's PUT: the page ends its deadline.
            Incoming::Ack(wire::AckKind::Put(key)) if self.app_contracts.contains_key(&key) => {
                self.server.node(Answer::AppPutOk(key.clone()), now);
                self.piece_answered(&key, true);
            }
            // A PUT answer nobody here sent: handed back unread.
            answer @ Incoming::Ack(wire::AckKind::Put(_)) => self.others.push(answer),
            // A REFUSAL OF A PUT OF OURS, keyed or by the node's text (the keyless form 0.2.136/0.2.138 use, sdk#433),
            // a block's or an app contract's (a piece, sdk#516): ONE finality rule, `put_refused`.
            Incoming::PutFailed { key, said } if self.by_key.contains_key(&key) => {
                let cid = self.by_key[&key];
                self.put_refused(Refused::Block(cid), said, now)
            }
            Incoming::PutFailed { key, said } if self.app_contracts.contains_key(&key) => self.put_refused(Refused::App(key), said, now),
            // A string from the node is attributed ONLY to a PUT of ours still on the wire.
            Incoming::PutFailedByText { key, said } => match self.refused_by_text(&key) {
                Some(whose) => self.put_refused(whose, said, now),
                // It never names an op this page does not have: counted, ends nothing.
                None => *self.node_errors.entry("put_error_unattributed").or_insert(0) += 1,
            },
            // OUR OWN REGISTER never takes the finality rule: a head update's fate is decided by its READ-BACK (sdk#225:
            // the page reads the register and adopts only what it shows -- Published, or Lost to a writer that won),
            // never by the PUT's answer. A refusal, validation words included (a stale seq another writer beat), is
            // reported, and the op stays waiting -- re-sent on its RTO (sdk#431's pin) -- until the read-back decides.
            Incoming::PutFailed { key, said } if key == self.register_key => self.say(page::unusable::Site::of("page-io::said::register-put-refused"), format!("the node refused: {said}")),
            answer @ Incoming::PutFailed { .. } => self.others.push(answer),
            Incoming::EngineBytes { msgs, .. } => {
                for m in msgs {
                    let answer = wire::signer::read_answer(&m);
                    // A READER (with a HeldSigner) takes only the Held answers it asked for; the rest is another page's.
                    if self.read_only() && !matches!(answer, Some((id, signer_proto::Answer::Held { .. })) if self.held.contains_key(&id)) {
                        continue;
                    }
                    // A REAL answer to the signer's first request ends it: no
                    // more re-sends, and a later empty response is nobody's.
                    if matches!(answer, Some((REGISTER_QUERY_ID | PROVISION_ID, _))) {
                        self.server.page.ext_answered(Ext::SignerFirst, now);
                    }
                    if matches!(answer, Some((RECORD_QUERY_ID, _))) {
                        self.server.page.ext_answered(Ext::AskRecord, now);
                    }
                    match answer {
                        // The first exchange's answers: Machine 1 decides what each means in the page's state.
                        Some((REGISTER_QUERY_ID, signer_proto::Answer::Register { params })) => {
                            let named = params.map(|p| {
                                let id = self.register_id_of(&p);
                                (p, id)
                            });
                            self.open(OpenEvent::Register(named));
                        }
                        Some((_, signer_proto::Answer::Provisioned)) => {
                            self.open(OpenEvent::Provisioned);
                        }
                        Some((PROVISION_ID, signer_proto::Answer::Refused(signer_proto::Why::KeyAlreadyProvisioned))) => {
                            self.open(OpenEvent::KeyAlreadyHere);
                        }
                        Some((PROVISION_ID, signer_proto::Answer::Refused(why))) => {
                            self.open(OpenEvent::ProvisionRefused(format!("{why:?}")));
                        }
                        Some((REGISTER_QUERY_ID, signer_proto::Answer::Refused(why))) => {
                            self.open(OpenEvent::QueryRefused(format!("{why:?}")));
                        }
                        // The record query's answer (`ask_record`).
                        Some((RECORD_QUERY_ID, answer)) => {
                            use signer_proto::{Answer as A, Why};
                            let has = match answer {
                                // No record, no head it can read: only genesis
                                // would be signable, and the unheld root stops it.
                                A::Refused(Why::RootNotHeld) => Some(false),
                                // A record from genesis, or a later truth.
                                A::AlreadySigned(_) | A::NotNext { .. } | A::Refused(Why::Forked { .. }) => Some(true),
                                _ => None,
                            };
                            self.head(HeadEvent::Record(has), now);
                        }
                        Some((id, signer_proto::Answer::Held { present })) => {
                            // As the signer said it: `present[i]` answers the op's `ids[i]`; a short one is the page's
                            // to see (sdk#455). An answer to no batch of ours is not ours.
                            if let Some(batch) = self.held.remove(&id) {
                                self.server.node(Answer::Held { batch, present }, now);
                            }
                        }
                        Some((id, answer)) => self.server.node(Answer::Signer { id, answer }, now),
                        None => self.say(page::unusable::Site::of("page-io::said::delegate-not-signer"), "a delegate message that is not the signer's".into()),
                    }
                }
            }
            // The head moved on the node (the subscription the head read
            // took): the RELOAD TRIGGER. A hint only — the page READS the
            // register and adopts only what that read shows (sdk#225). A FULL
            // state may confirm this page's OWN owed head (sdk#378 P3); the
            // page decides, through its one read-back rule.
            Incoming::HeadChanged { key, state } if key == self.register_key => {
                // What the subscription DELIVERED: counted, so "subscribed"
                // can be told from "subscribed and being told" (sdk#259).
                self.head_changes += 1;
                // S2: a move delivered on this connection proves the subscription (sdk#490).
                self.sub(SubEvent::HeadChanged);
                match state.as_deref().and_then(page::HeadRead::from_record) {
                    Some(read) => self.server.head_pushed(read),
                    None => self.server.head_hint(),
                }
            }
            Incoming::Refused(r) => {
                // A node error naming NO op (sdk#433): COUNTED by its reason code, and it ends nothing and re-arms
                // nothing -- the RTO stays the one clock for every op on the wire.
                *self.node_errors.entry(r.code).or_insert(0) += 1;
                // While the first exchange is unanswered, a refusal that names
                // nothing is the node refusing IT: opening ends, by name (Machine 1's NodeRefused column).
                self.open(OpenEvent::NodeRefused(r.said.clone()));
                self.say(page::unusable::Site::of("page-io::said::node-refused-reply"), format!("the node refused: {}", r.said))
            }
            Incoming::Unusable(u) => self.say(page::unusable::Site::of("page-io::said::incoming-unusable"), format!("{u:?}")),
            // EVERY KIND owns() claims is DECIDED here, with no catch-all (sdk#483, "Structure before code"): a new
            // wire answer fails to compile until it is handled, never falls into `_` and vanishes.
            // A registration of a delegate that is not this page's signer: this page registered no other, so it is
            // named, and it answers nothing here.
            Incoming::Ack(wire::AckKind::Registered(key)) => self.say(page::unusable::Site::of("page-io::said::foreign-registered"), format!("the node registered a delegate this page did not register: {key}")),
            // An UPDATE answer for a contract this page did not update (owns() claims only its own keys, so this is a
            // key of its own it has no update out for): named.
            Incoming::Ack(wire::AckKind::Updated(key, _)) => self.say(page::unusable::Site::of("page-io::said::update-unasked"), format!("an UPDATE answer this page has no update out for: {key}")),
            // The node confirms the HEAD subscription (the GET-with-subscribe's own answer already says so): the same
            // fact, recorded where `head_subscription()` reads it (sdk#259).
            Incoming::Ack(wire::AckKind::Subscribed(key)) if key == self.register_key => self.sub(SubEvent::SubscribedAck),
            // A SITE's subscription answer: the page does not follow a site (owns() takes it; read by nobody).
            Incoming::Ack(wire::AckKind::Subscribed(_)) => {}
            // `Ok` names nothing and answers nothing (wire: "a step must not rely on this one"); every op this page
            // sent ends by its own named answer or is re-sent on the RTO.
            Incoming::Ack(wire::AckKind::Ok) => {}
            // A SITE's change (owns() takes it): the page does not follow a site.
            Incoming::HeadChanged { .. } => {}
            // A chunk of a larger message: the reassembler holds it; nothing to hand on yet.
            Incoming::Partial => {}
        }
        self.pump();
        true
    }

    /// Which PUT of ours ON THE WIRE the node's keyless refusal text names: a block still waiting, or an app contract
    /// (a piece) still pending. `None`: not ours, or already answered.
    pub(crate) fn refused_by_text(&self, key: &str) -> Option<Refused> {
        if let Some(cid) = self.by_key.get(key).copied().filter(|cid| self.server.page.put_waiting(cid)) {
            return Some(Refused::Block(cid));
        }
        if self.app_contracts.contains_key(key) && matches!(self.server.page.app_put(key), Some(page::AppPut::Pending)) {
            return Some(Refused::App(key.to_string()));
        }
        // A site whose publication is still in flight (its PUT is the page's `Update` of that site).
        self.site_by_key(key).filter(|app| matches!(self.server.page.publication(app), Some(Publication::Publishing { .. }))).map(Refused::Site)
    }

    /// THE ONE FINALITY RULE for a refusal of a PUT of ours (sdk#516; #433 for blocks): FINAL only in a contract's
    /// own VALIDATION words (`wire::is_validation_refusal`), for a block, an app contract (a piece) and a site alike,
    /// keyed or keyless (the register's head update is decided by its read-back instead; see its arm). A final one ends the PUT (a block: `PutRefused`, never put again; an app contract: `AppPutRefused`).
    /// Any other words are TRANSIENT: reported, and the op stays waiting, re-sent on its RTO (rule 7).
    pub(crate) fn put_refused(&mut self, whose: Refused, said: String, now: Ms) {
        let fin = wire::is_validation_refusal(&said);
        match (whose, fin) {
            (Refused::Block(cid), true) => {
                self.say(page::unusable::Site::of("page-io::said::block-invalid"), format!(
                    "the node's Block contract refused block {} as invalid (\"{said}\"): an encoding defect, or a node on another contract epoch",
                    engine::short_id(&cid)
                ));
                self.server.node(Answer::PutRefused { id: cid, transient: false }, now)
            }
            (Refused::Block(cid), false) => self.say(page::unusable::Site::of("page-io::said::block-refused"), format!("the node refused block {}: {said}", engine::short_id(&cid))),
            (Refused::App(key), true) => {
                self.server.node(Answer::AppPutRefused { key: key.clone(), said }, now);
                self.piece_answered(&key, false);
            }
            (Refused::App(key), false) => self.say(page::unusable::Site::of("page-io::said::app-put-refused"), format!("the node refused app contract {key} (not final; re-sent): {said}")),
            // A site's FINAL refusal ends its publication (the page's consequence, `Publication::Refused`); a transient
            // one is reported, and the site's PUT is re-sent on its RTO.
            (Refused::Site(app), true) => self.server.node(Answer::SiteRefused { app, said }, now),
            (Refused::Site(app), false) => self.say(page::unusable::Site::of("page-io::said::site-put-refused"), format!("the node refused site {app}'s PUT (not final; re-sent): {said}")),
        }
    }

    /// Is this frame one this page asked for? A READER owns only its head and
    /// its blocks; a writer also owns its signer's answers, answers that name
    /// nothing, and PUT answers for the app's own contracts (handed back).
    pub(crate) fn owns(&self, incoming: &Incoming) -> bool {
        let mine = |id: &[u8; 32]| *id == self.register_id || self.by_contract.contains_key(id) || self.sites.values().any(|s| s.id == *id);
        let my_key = |k: &String| *k == self.register_key || self.by_key.contains_key(k) || self.sites.values().any(|s| s.published_key() == Some(k.as_str()));
        match incoming {
            Incoming::Got { id, .. } | Incoming::GotWhole { id, .. } | Incoming::GetFailed { id, .. } => mine(id),
            Incoming::Ack(wire::AckKind::Put(k)) | Incoming::PutFailed { key: k, .. } => my_key(k) || !self.read_only(),
            Incoming::PutFailedByText { key, .. } => my_key(key) || !self.read_only(),
            Incoming::Ack(wire::AckKind::Updated(k, _)) | Incoming::Ack(wire::AckKind::Subscribed(k)) => my_key(k),
            // A site's change is its own (taken, and read by nobody: the page does not follow a site).
            Incoming::HeadChanged { key, .. } => *key == self.register_key || self.sites.values().any(|s| s.published_key() == Some(key.as_str())),
            Incoming::Partial => true,
            // The node about itself and its peers: another reader's question (storage proofs), never page-io's.
            Incoming::NodeSelf { .. } | Incoming::Peers(_) => false,
            Incoming::DelegateMissing { key } => *key == self.art.signer.to_string() || !self.read_only(),
            // A reader takes a signer message only if it answers a `Held` it asked (its HeldSigner, sdk#493): the
            // person's own page on the same socket asks the same signer, and its answers are its own.
            Incoming::EngineBytes { msgs, .. } if self.read_only() => {
                self.held_signer.is_some() && msgs.iter().any(|m| matches!(wire::signer::read_answer(m), Some((id, signer_proto::Answer::Held { .. })) if self.held.contains_key(&id)))
            }
            Incoming::EngineBytes { .. } | Incoming::Ack(_) | Incoming::DelegateThrottled { .. } | Incoming::Refused(_) | Incoming::Unusable(_) => {
                !self.read_only()
            }
        }
    }
}
