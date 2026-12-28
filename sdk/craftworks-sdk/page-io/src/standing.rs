//! THIS PAGE'S STANDING with its node's signer, and what it knows of its head: asking, claiming, provisioning (OPENING.md).

use super::*;

impl PageIo {
    /// The next `Held` request id, in THIS page's own space: `2^31 | range << 23 | counter`. The pages on one socket
    /// (the person's own, range 0, and each reader's range) never share an id, so an answer reaches only the page that
    /// asked (sdk#493: a reader with a HeldSigner asks the same node's signer as the person's own page).
    pub(crate) fn take_held_id(&mut self) -> u32 {
        let base = (1u32 << 31) | (self.stream_base >> 1);
        let hid = self.next_held_id;
        self.next_held_id = base | (hid.wrapping_add(1) & 0x007F_FFFF);
        hid
    }

    /// WHOSE NODE IS THIS? Ask the node's EXISTING signer which Register it
    /// signs for — the same query [`PageIo::begin`] sends, on the same first-
    /// request clock — WITHOUT registering it first. On the node that holds
    /// a person's key the answer names their Register; anywhere else the node
    /// has no such delegate (refused), or it holds no key: either way nothing
    /// is installed, minted or provisioned, and a reader leaves no trace.
    /// The answer: [`PageIo::asked`].
    pub fn ask(&mut self) {
        self.open(OpenEvent::Ask);
    }

    /// [`PageIo::ask`]'s answer, once there is one -- and after a claim, still the answer it was.
    pub fn asked(&self) -> Option<&Asked> {
        match self.opening.get() {
            Opening::Asking { answer } => answer.as_ref(),
            Opening::New | Opening::Reader => None,
            owner @ (Opening::Registering { .. } | Opening::Querying { .. } | Opening::NeedsKey { .. } | Opening::Provisioning { .. } | Opening::Open { .. } | Opening::Refused { .. }) => {
                match owner.via() {
                    Some(Via::Claimed(a)) => Some(a),
                    Some(Via::Begun) | None => None,
                }
            }
        }
    }

    /// MAY THIS PAGE WRITE `head` (`None`: its OWN tree, a `mine`
    /// component's)? Derived each time from what this page holds -- the
    /// signer's answer, the opening -- and kept nowhere else: ONE match over
    /// [`Opening`], with no reading order.
    ///
    /// A display gate, not the enforcement: the signer refuses to sign for
    /// anyone else whatever this says, so a wrong answer can only show or hide
    /// inputs. "Yes" means THIS NODE'S SIGNER SIGNS FOR that head; a keyset
    /// (a device key among an identity's keys) is Phase 6.
    pub fn may_write(&self, head: Option<[u8; 32]>) -> MayWrite {
        let other = |r: &[u8; 32]| MayWrite::No(format!("this node signs for another head ({})", hex(r)));
        match self.opening.get() {
            Opening::Reader => MayWrite::No(READ_ONLY.into()),
            Opening::Asking { answer } => match (answer, head) {
                (None, _) => MayWrite::Undecided("asking this node's signer whose node it is".into()),
                (Some(Asked::Register(_)), None) => MayWrite::Yes,
                (Some(Asked::Register(r)), Some(h)) if h == *r => MayWrite::Yes,
                (Some(Asked::Register(r)), Some(_)) => other(r),
                // Nothing of this person's here yet: their own tree is made on
                // first use (a key minted, the head created by the first
                // write); anyone else's head is not theirs to write.
                (Some(Asked::NoKey | Asked::NoSigner(_)), None) => MayWrite::Yes,
                (Some(Asked::NoKey | Asked::NoSigner(_)), Some(_)) => MayWrite::No("this node holds no key for that head".into()),
                (Some(Asked::Refused(w)), None) => MayWrite::Unknown(w.clone()),
                (Some(Asked::Refused(w)), Some(_)) => MayWrite::No(w.clone()),
            },
            Opening::Refused { why, .. } => {
                if head.is_none() {
                    MayWrite::Unknown(why.clone())
                } else {
                    MayWrite::No(why.clone())
                }
            }
            Opening::Open { .. } => match head {
                None => MayWrite::Yes,
                Some(h) if h == self.register_id => MayWrite::Yes,
                Some(_) => other(&self.register_id),
            },
            // Still opening its own tree: a write waits in the engine for the
            // head, as it always has; another head is not known to be ours yet.
            Opening::New | Opening::Registering { .. } | Opening::Querying { .. } | Opening::NeedsKey { .. } | Opening::Provisioning { .. } => match head {
                None => MayWrite::Yes,
                Some(_) => MayWrite::Undecided("opening: this node's signer has not said whose node it is yet".into()),
            },
        }
    }

    /// Was this page only asked (`ask`), and not (yet) claimed?
    pub fn asking(&self) -> bool {
        matches!(self.opening.get(), Opening::Asking { .. })
    }

    /// THE USER HAS NO TREE HERE YET (DATA-SOURCE `mine`: made on the first
    /// WRITE): an asked page whose node's signer holds no key, or has no
    /// signer, and which has not been provisioned -- asked still, or claimed
    /// and not yet open. Its tree reads as EMPTY -- its head read is answered
    /// "missing" here, and nothing goes to the node -- until a first write
    /// provisions it ([`PageIo::claim`], then the existing provision path).
    pub fn no_tree_yet(&self) -> bool {
        let none_here = |a: &Asked| matches!(a, Asked::NoKey | Asked::NoSigner(_));
        match self.opening.get() {
            Opening::Asking { answer } => answer.as_ref().is_some_and(none_here),
            Opening::Open { .. } | Opening::Reader | Opening::New => false,
            Opening::Registering { via, .. } | Opening::Querying { via } | Opening::NeedsKey { via } | Opening::Provisioning { via, .. } | Opening::Refused { via, .. } => {
                matches!(via, Via::Claimed(a) if none_here(a))
            }
        }
    }

    /// OPEN THE PERSON'S OWN TREE ON AN ASKED PAGE (DATA-SOURCE `mine`):
    /// the same opening as [`PageIo::begin`], from where the answer left it.
    /// - It signs for a Register: that is this person's tree on this node,
    ///   opened as it is. Nothing is registered or minted.
    /// - It holds no key: [`PageIo::needs_key`], and the caller mints one
    ///   (`provision_with`), as `begin`'s.
    /// - There is no signer here: it is registered and asked, as `begin`'s.
    ///
    /// Refused, or not answered yet: nothing is claimed, and
    /// `false` says so. The head itself is created on the first write, by
    /// the first commit's PUT (as `begin`'s). A page claimed already answers `true`.
    pub fn claim(&mut self, signer: DelegateContainer) -> bool {
        self.open(OpenEvent::Claim(signer))
    }

    /// OPEN THE PERSON'S OWN TREE (a switch-over blocker): register the signer
    /// and ASK it which Register it signs for, before anything is minted. A
    /// page that minted a key on every load would be a new identity after
    /// every reload and in every second tab. The answer either names the
    /// Register — this page opens it, and nothing is provisioned — or says the
    /// signer holds no key: [`PageIo::needs_key`], and the caller mints one
    /// and calls [`PageIo::provision_with`]. The key never leaves the signer.
    pub fn begin(&mut self, signer: DelegateContainer) {
        self.open(OpenEvent::Begin(signer));
    }

    /// The signer holds no key (`begin`'s answer): mint one and `provision_with` it.
    pub fn needs_key(&self) -> bool {
        matches!(self.opening.get(), Opening::NeedsKey { .. })
    }

    /// Provision a signer that holds no key, for the Register `register_params`
    /// names (the minted key's). Only after `begin` said it needs one.
    pub fn provision_with(&mut self, signing_key: Vec<u8>, register_params: Vec<u8>) {
        self.open(OpenEvent::ProvisionWith(signing_key, register_params));
    }

    /// THE ONE WRITER OF [`Opening`] (a source test holds it): the table's step, applied -- the state set, then its
    /// effects carried out in order. Returns `claim`'s answer.
    pub(crate) fn open(&mut self, ev: OpenEvent) -> bool {
        let now = self.server.page.now();
        let step = self.opening.step(ev);
        if step.cell == Cell::Impossible {
            self.impossible_cells += 1;
        }
        for effect in step.effects {
            match effect {
                OpenEffect::Register(c) => {
                    self.signer_container = Some(c);
                    self.server.page.send_ext(Ext::RegisterSigner, now);
                }
                OpenEffect::RegistrationAnswered => {
                    self.server.page.ext_answered(Ext::RegisterSigner, now);
                    self.server.page.send_ext(Ext::SignerFirst, now);
                }
                OpenEffect::SendFirst => self.server.page.send_ext(Ext::SignerFirst, now),
                OpenEffect::FirstAnswered => self.server.page.ext_answered(Ext::SignerFirst, now),
                OpenEffect::SetRegister(params) => self.set_register(params),
                OpenEffect::SignerProvisioned => self.signer_provisioned(),
                OpenEffect::StepCanSign => self.step_can_sign(),
                OpenEffect::Unusable(why) => self.say(page::unusable::Site::of("page-io::said::opening"), why),
            }
        }
        self.pump();
        step.claimed
    }

    /// THE ONE WRITER OF [`HeadKnown`] (a source test holds it).
    pub(crate) fn head(&mut self, ev: HeadEvent, now: Ms) {
        let (effects, cell) = self.head_known.step(ev);
        if cell == Cell::Impossible {
            self.impossible_cells += 1;
        }
        for effect in effects {
            match effect {
                HeadEffect::AskRecord => self.ask_record(now),
                HeadEffect::NoHead => self.server.node(Answer::Head { label: Label::Head, read: None }, now),
                HeadEffect::Contradicted => self.no_head_contradicted += 1,
            }
        }
    }

    /// Machine 3's step, applied, its impossible cells counted (sdk#490).
    pub(crate) fn sub(&mut self, ev: SubEvent) {
        if self.head_sub.step(ev) == Cell::Impossible {
            self.impossible_cells += 1;
        }
    }

    /// The instance id of the Register `params` name (under this page's Register code): what an asked page's answer
    /// records, derived by the same construction `set_register` makes.
    pub(crate) fn register_id_of(&self, params: &[u8]) -> [u8; 32] {
        let register = ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(
            std::sync::Arc::new(ContractCode::from(self.art.register_code.clone())),
            Parameters::from(params.to_vec()),
        )));
        let mut id = [0u8; 32];
        id.copy_from_slice(&register.key().id().as_bytes()[..32]);
        id
    }

    /// Name the Register this page's head lives in.
    pub(crate) fn set_register(&mut self, params: Vec<u8>) {
        let register = ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(
            std::sync::Arc::new(ContractCode::from(self.art.register_code.clone())),
            Parameters::from(params.clone()),
        )));
        self.register_id.copy_from_slice(&register.key().id().as_bytes()[..32]);
        self.register_key = register.key().to_string();
        self.register = register;
        self.art.register_params = params;
    }

    /// PROVISION the signer: register its delegate (from its wasm) and hand it
    /// the head's key, the Register it signs for and the Block code. The key
    /// is the page's TEST key, minted by the caller and forgotten after this
    /// (real device keys are sdk#14). `provisioned()` turns true when the
    /// signer answers `Provisioned`.
    pub fn provision(&mut self, signer: DelegateContainer, signing_key: Vec<u8>) {
        // A READER installs nothing on the node it reads from (sdk#239): the table's refused call, named.
        self.open(OpenEvent::Provide(signer, signing_key));
    }

    /// The signer said it holds the key and the naming (or this is a reader: nothing of its own to open).
    pub fn provisioned(&self) -> bool {
        matches!(self.opening.get(), Opening::Open { .. } | Opening::Reader)
    }

    /// Tell the server what the signer holds, once it is provisioned.
    pub fn signer_provisioned(&mut self) {
        if self.read_only() {
            return;
        }
        self.server.set_facts(SignerFacts { head_writable: true, head_id: self.register_id });
        // The user's own tree was NOT yet theirs to sign (`no_tree_yet`)
        // and now is: the queue held while it could not sign is cut, as ONE
        // commit.
        if matches!(self.asked(), Some(Asked::NoKey | Asked::NoSigner(_))) {
            self.step_can_sign();
        }
    }

    /// Tell the engine whether this page can SIGN its head now
    /// (`engine::Event::CanSign`): derived from the ONE signer decision at
    /// each of its changes -- the answer "no key here" / "no signer here"
    /// (it cannot), and that tree's provisioning (it can). Kept nowhere else.
    pub(crate) fn step_can_sign(&mut self) {
        let can = !self.no_tree_yet();
        self.server.page.event(engine::Event::CanSign(can));
    }

    /// Ask the signer whether it holds a record for this register, WITHOUT
    /// being able to sign anything: a sign request from the genesis naming a
    /// root no node holds. `signer::decide` answers it in this order —
    /// `AlreadySigned` if its record's prev is the genesis, `NotNext` if its
    /// record or a head it can read is the truth, and only then, with neither,
    /// `Refused(RootNotHeld)` because the root is not held. Nothing is ever
    /// signed: the root check comes before any signature. ASSUMPTION (a verb
    /// of its own would be clearer; the signer's owner may add one): the
    /// order of `decide` stays as it is, which signer/tests pin.
    pub(crate) fn ask_record(&mut self, now: Ms) {
        self.server.page.send_ext(Ext::AskRecord, now);
    }
}
