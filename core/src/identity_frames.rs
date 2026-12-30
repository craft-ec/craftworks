//! Questions to the identity delegate, framed: this release's build, and earlier ones by name.
use super::*;
use freenet_stdlib::prelude::{DelegateKey, InboundDelegateMsg, Parameters};

impl Core {
    /// REGISTER this release's build, on a node that lacks it, from its code (`identity-wasm`).
    pub fn frames_register_identity(&mut self, code: &[u8]) -> Result<Vec<Vec<u8>>, String> {
        let this = build_name(&self.identity_named);
        self.frames_register_prior(&this, code)
    }

    /// Ask the identity delegate. Returns the id its answer will carry, and the frames.
    pub fn frames_identity(&mut self, req: &Request) -> Result<(u32, Vec<Vec<u8>>), String> {
        let key = self.identity_named.clone();
        self.frames_identity_at(key, req)
    }

    /// Ask an EARLIER build of the identity delegate, named `<key>:<code hash>` (base58, as the manifest's
    /// `identity_prior` lists them): only to move a member to this build — `Handover`, then `HandoverKeys`.
    pub fn frames_prior(
        &mut self,
        prior: &str,
        req: &Request,
    ) -> Result<(u32, Vec<Vec<u8>>), String> {
        // Handing a member over, or RETIRING its upkeep there (its PIN, then an empty mandate: a build the member
        // left still wakes every minute, and would act on the mandate it last held).
        if !matches!(
            req,
            Request::ForAccount { .. }
                // A PIN SET ANEW with the account's words: its member there, given the new PIN there too (12-24).
                | Request::MemberByWords { .. }
                | Request::Provision { .. }
                | Request::Handover { .. }
                | Request::HandoverKeys { .. }
                | Request::HandoverSpaces { .. }
                | Request::Unlock { .. }
                // A space's EPOCH SECRETS (read only; answered to the session the PIN opened there): what a handover
                // from that build left behind (10-18, v401 → v403: its handover walked only the numbers just below
                // the latest — the MLS epochs stayed there).
                | Request::EpochSecrets { .. }
                // THIS DEVICE's MEMBER SEED there (read: the one it keeps; K8.6 — carried to this build).
                | Request::DeviceMember { .. }
                // The account's NAMES seed there (K8.7: a build that kept two after a rotation).
                | Request::HandoverNames { .. }
                // THE ACCOUNTS it holds (no PIN): which build a chosen account's PIN goes to (10-30) — and those it kept
                // for the builds IT unregistered (12-24: only the build that kept them knows them).
                | Request::Accounts
                | Request::ParkedAccounts
                // The session this page opened there CLOSED (12-24: a node gone back to that build was still logged in).
                | Request::Lock
        ) && !matches!(req, Request::UpkeepMandate { spaces, .. } if spaces.is_empty())
        {
            return Err("an earlier build is asked only to hand a member over, to give a space's earlier keys, or to retire its upkeep".into());
        }
        self.frames_identity_at(build_named(prior)?, req)
    }

    /// UNREGISTER an earlier build from the node (its key and code hash, as `frames_prior` names one): a build every
    /// account on the node has left still wakes every minute, and every build's wake-ups share ONE node-wide budget
    /// (freenet: 100 ms a second, 30 s burst) — measured 10-30 on fz, 41 builds at a mean 670 ms a wake-up starved
    /// every build, the current one woken 2 times in 10 minutes. Sent from the page (the app's own connection), so
    /// the node also drops the build's background record (64 per app). Its secrets stay on the node's disk.
    pub fn frames_unregister_prior(&mut self, prior: &str) -> Result<Vec<Vec<u8>>, String> {
        let key = build_named(prior)?;
        if key == self.identity_named {
            return Err("this build is never unregistered by itself".into());
        }
        let s = self.stream();
        wire::frame_unregister_delegate(key, s)
    }

    /// REGISTER an earlier build again from its archived code (`identity-wasm@<code hash>`): an account it holds is
    /// logging in. Refused unless the code IS that build (its `<key>:<code hash>` recomputed from the bytes).
    pub fn frames_register_prior(&mut self, prior: &str, code: &[u8]) -> Result<Vec<Vec<u8>>, String> {
        let (d, key) = wire::delegate_from_code(code);
        if build_name(&key) != prior {
            return Err(format!("the code is not the build {prior}"));
        }
        let s = self.stream();
        wire::frame_register_delegate(d, s)
    }

    /// SEVERAL QUESTIONS IN ONE MESSAGE: each as it was framed for the same build (`frames_identity`), its id kept. The
    /// node hands them to the build one after another and answers them all together. (The node keeps few messages for a
    /// build that is busy and refuses the rest, so a page never sends many: 80 tables' keys, four messages at a time and
    /// one key in each, were 20 round trips.)
    pub fn frames_together(&self, asks: &[Vec<u8>]) -> Result<Vec<u8>, String> {
        use freenet_stdlib::client_api::{ClientRequest, DelegateRequest};
        let mut all: Option<(DelegateKey, Parameters<'static>, Vec<InboundDelegateMsg<'static>>)> = None;
        for f in asks {
            let Ok(ClientRequest::DelegateOp(DelegateRequest::ApplicationMessages { key, params, inbound })) = bincode::deserialize::<ClientRequest>(f) else {
                return Err("not one whole question to a delegate".into());
            };
            match &mut all {
                None => all = Some((key, params.into_owned(), inbound.into_iter().map(|m| m.into_owned()).collect())),
                Some((k, _, msgs)) if *k == key => msgs.extend(inbound.into_iter().map(|m| m.into_owned())),
                Some(_) => return Err("questions to two builds".into()),
            }
        }
        let (key, params, inbound) = all.ok_or("no question")?;
        bincode::serialize(&ClientRequest::DelegateOp(DelegateRequest::ApplicationMessages { key, params, inbound })).map_err(|e| e.to_string())
    }

    pub(crate) fn frames_identity_at(
        &mut self,
        key: freenet_stdlib::prelude::DelegateKey,
        req: &Request,
    ) -> Result<(u32, Vec<Vec<u8>>), String> {
        let id = self.next_id;
        self.next_id += 1;
        let s = self.stream();
        let params = freenet_stdlib::prelude::Parameters::from(Vec::new());
        Ok((
            id,
            wire::frame_delegate_op(&key, &params, encode_request(id, req), s)?,
        ))
    }
}
