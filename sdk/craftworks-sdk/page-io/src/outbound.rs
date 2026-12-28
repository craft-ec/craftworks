//! WHAT GOES OUT: each op the page asks for, framed for the node.

use super::*;

impl PageIo {
    /// Frames for the node, in order.
    pub fn take_frames(&mut self) -> Vec<Vec<u8>> {
        std::mem::take(&mut self.out)
    }

    pub(crate) fn next_stream(&mut self) -> u32 {
        if self.stream_base == 0 {
            self.stream = self.stream.wrapping_add(1).max(1);
            return self.stream;
        }
        // A READER's ids stay in its own range: `base` in the top byte, a
        // counter below it, so no two pages on one socket share a stream id.
        self.stream = (self.stream.wrapping_add(1) & STREAM_COUNTER).max(1);
        self.stream_base | self.stream
    }

    /// Every op the server emitted becomes a frame; every reply it made is
    /// queued for the client.
    pub(crate) fn pump(&mut self) {
        self.replies.extend(self.server.take_replies());
        let mut not_held = Vec::new();
        let mut not_sent = Vec::new();
        let mut no_head = false;
        for op in self.server.take_ops() {
            // No tree yet: there is no head to read, and asking the node for
            // one would name a Register nobody has made. Answered here.
            if matches!(op, Op::ReadHead { label: Label::Head }) && self.no_tree_yet() {
                no_head = true;
                continue;
            }
            if self.read_only() {
                match op {
                    // A plain reader has no signer to ask: its blocks are "not held" here, and fetched. A reader with its own
                    // node's HeldSigner (a keeper's audit, sdk#493) asks it, through the one framing below.
                    Op::AskHeld { batch, ids } if self.held_signer.is_none() => {
                        not_held.push((batch, ids.len()));
                        continue;
                    }
                    Op::AskHeld { .. } => {}
                    // A view's page makes no commit op; one that arrives is
                    // REFUSED BY NAME and handed back as the op's answer --
                    // loud, and ended: nothing waits on a frame never sent.
                    Op::Update { .. } | Op::Sign { .. } | Op::PutApp { .. } | Op::Ext(_) => {
                        let why = format!("read-only: a {} is never sent from a view", op_name(&op));
                        self.say(page::unusable::Site::of("page-io::said::read-only-op"), why.clone());
                        not_sent.push((op, why));
                        continue;
                    }
                    // A repair PUT (the only PUT a view's page makes), reads.
                    Op::Put { .. } | Op::Get { .. } | Op::ReadHead { .. } => {}
                }
            }
            let stream = self.next_stream();
            let framed = match op {
                Op::Put { id, bytes } => match wire::block::block_state(&id, &bytes) {
                    Some(state) => {
                        let c = wire::block::block_contract(&self.art.block_code, &id);
                        self.by_key.insert(c.key().to_string(), id);
                        self.by_contract.insert(wire::block::contract_for(&self.art.block_code, &id), id);
                        wire::frame_put(c, WrappedState::new(state), stream)
                    }
                    None => Err("a block whose bytes hash under no kind".into()),
                },
                Op::Get { id } => {
                    let contract = wire::block::contract_for(&self.art.block_code, &id);
                    self.by_contract.insert(contract, id);
                    wire::frame_get(wire::contract_id(contract), false, stream)
                }
                Op::ReadHead { label: Label::Head } => {
                    self.sub(SubEvent::ReadSent);
                    wire::frame_get(wire::contract_id(self.register_id), true, stream)
                }
                // ONE read of a site, published or audited (rule 4); only a publisher follows it (subscribe).
                Op::ReadHead { label: Label::Site(app) } => self.site_read(&app).and_then(|(id, follow)| wire::frame_get(wire::contract_id(id), follow, stream)),
                // A site's write is a PUT of its framing around exactly the signer's record (invariant 2).
                Op::Update { label: Label::Site(app), state } => self.site_put(&app).and_then(|(contract, web)| wire::frame_put(contract, WrappedState::new(contract_keys::site::frame(&state, &web)), stream)),
                Op::Update { label: Label::Head, state } => {
                    if self.head_known.get().seen() {
                        wire::frame_update(self.register.key(), state, stream)
                    } else {
                        // The first head: the Register does not exist yet, and
                        // a PUT is what creates it (no delegate Install on this
                        // path). An existing one merges a PUT like an UPDATE.
                        wire::frame_put(self.register.clone(), WrappedState::new(state), stream)
                    }
                }
                Op::Sign { id, prev_seq, prev_root, seq, root, ledger, label } => {
                    let label = match label {
                        Label::Head => Ok(signer_proto::Label::Head),
                        Label::Site(app) => match self.sites.get(&app) {
                            Some(Site { id, role: SiteRole::Publishing { .. } }) => Ok(signer_proto::Label::Site { contract: *id, app }),
                            Some(Site { role: SiteRole::Auditing, .. }) => Err(format!("a sign for {app}'s site, which is only being audited")),
                            None => Err(format!("a sign for {app}'s site, which is not being published")),
                        },
                    };
                    label.and_then(|label| {
                        wire::signer::frame_sign(
                            &self.art.signer,
                            id,
                            signer_proto::Head { seq: prev_seq, root: prev_root },
                            signer_proto::Next { seq, root, ledger },
                            label,
                            stream,
                        )
                    })
                }
                // Page-io's own requests, sent and re-sent by the page's
                // sender (rule 5): framed HERE and nowhere else.
                Op::Ext(Ext::RegisterSigner) => match self.signer_container.clone() {
                    Some(c) => wire::frame_register_delegate(c, stream),
                    None => Err("the signer's registration, with no signer to register".into()),
                },
                Op::Ext(Ext::SignerFirst) => match self.opening.get().first() {
                    Some(First::Query) => wire::signer::frame_register_query(&self.art.signer, REGISTER_QUERY_ID, stream),
                    Some(First::Provision(key)) => wire::signer::frame_provision(
                        &self.art.signer,
                        PROVISION_ID,
                        key,
                        self.art.register_code.clone(),
                        self.art.register_params.clone(),
                        self.art.block_code.clone(),
                        stream,
                    ),
                    None => Ok(Vec::new()),
                },
                Op::Ext(Ext::AskRecord) => wire::signer::frame_sign(
                    &self.art.signer,
                    RECORD_QUERY_ID,
                    signer_proto::Head { seq: 0, root: self.server.page.published().1 },
                    signer_proto::Next { seq: 1, root: UNHELD_ROOT, ledger: Vec::new() },
                    signer_proto::Label::Head,
                    stream,
                ),
                Op::PutApp { key } => match self.app_contracts.get(&key) {
                    Some((c, st)) => wire::frame_put(c.clone(), st.clone(), stream),
                    None => Err(format!("an app PUT of {key}, whose contract this page does not hold")),
                },
                // ONE `Held` request of every id's contract, in the op's order (sdk#455).
                Op::AskHeld { batch, ids } => {
                    let hid = self.take_held_id();
                    self.held.insert(hid, batch);
                    let contracts = ids.iter().map(|id| wire::block::contract_for(&self.art.block_code, id)).collect();
                    // A reader's is its HeldSigner (Held only, by type); the person's own page asks its signer.
                    match self.held_signer.as_ref() {
                        Some(held) => held.frame_held(hid, contracts, stream),
                        None => wire::signer::frame_held(&self.art.signer, hid, contracts, stream),
                    }
                }
            };
            match framed {
                Ok(f) => self.out.extend(f),
                Err(e) => self.say(page::unusable::Site::of("page-io::said::frame-failed"), format!("could not frame an op: {e}")),
            }
        }
        if !not_held.is_empty() || !not_sent.is_empty() || no_head {
            // THE PAGE'S clock: page-io keeps no copy of it (one owner; a copy with another origin was sdk#397).
            let now = self.server.page.now();
            for (batch, n) in not_held {
                self.server.node(Answer::Held { batch, present: vec![false; n] }, now);
            }
            for (op, why) in not_sent {
                // An app's PUT has its refusal already (`AppPutRefused`); the
                // commit ops a view never makes have none, so `NotSent`.
                let answer = match op {
                    Op::PutApp { key } => Answer::AppPutRefused { key, said: why },
                    op => Answer::NotSent { op, why },
                };
                self.server.node(answer, now);
            }
            if no_head {
                self.server.node(Answer::Head { label: Label::Head, read: None }, now);
            }
            self.pump();
        }
        // An app publish whose site is in flight learns how the site ended (sdk#516).
        self.observe_publishes();
        // A site's bytes are page-io's only while its publication is in flight.
        let page = &self.server.page;
        self.sites.retain(|app, site| match site.role {
            SiteRole::Publishing { .. } => matches!(page.publication(app), Some(Publication::Publishing { .. })),
            // An audit ends by `end_site_audit`, not by a publication.
            SiteRole::Auditing => true,
        });
    }
}

fn op_name(op: &Op) -> &'static str {
    match op {
        Op::Put { .. } => "block PUT",
        Op::Update { .. } => "head update",
        Op::Sign { .. } => "sign request",
        Op::Get { .. } => "block GET",
        Op::ReadHead { .. } => "head read",
        Op::AskHeld { .. } => "held query",
        Op::PutApp { .. } => "app PUT",
        Op::Ext(_) => "signer request",
    }
}
