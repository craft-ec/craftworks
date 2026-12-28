//! PUBLISHING: an app's own PUTs, a site, and a whole app (its pieces first, then its site).

use super::*;

impl PageIo {
    /// PUT a contract the APP names (builder#104: a web container). Framed
    /// here, on this page's stream counter, because this is the only path to
    /// the node (main's condition 3) and two chunked requests on one stream id
    /// would be reassembled into each other. The answer comes back through
    /// [`PageIo::take_others`], named by the contract's key.
    pub fn put_contract(&mut self, contract: ContractContainer, state: WrappedState, now: Ms) -> Result<(), String> {
        if self.read_only() {
            return Err("read-only: a reader PUTs nothing".into());
        }
        let key = contract.key().to_string();
        self.app_contracts.insert(key.clone(), (contract, state));
        // THE PAGE SENDS IT (its deadline, re-send and end), like every op.
        self.server.page.put_app(key, now);
        self.pump();
        Ok(())
    }

    /// PUBLISH `web` as `app`'s site (builder#117): the page reads the site, signs the next version through the
    /// ONE head path, PUTs the record framed around `web`, and reads it back ([`PageIo::publication`]). A reader,
    /// a bad app id or a Register that is not this person's own key publishes nothing, by name.
    pub fn publish_site(&mut self, app: &str, site_code: &[u8], web: Vec<u8>, now: Ms) -> Result<(), String> {
        // THE DIRECT DOOR (Codex on #527, B): while an app publish of `app` is in flight its site is the machine's; a
        // publish here would replace the publication it waits on. The machine sends its own through `send_site`.
        if self.publishes.get(app).is_some_and(|p| p.get().in_flight()) {
            return Err(format!("{app} is being published (its pieces and site): its site is that publish's"));
        }
        self.send_site(app, site_code, web, now)
    }

    /// The site's publication itself: the direct door's, and an app publish's SendSite (P1 holds before it).
    pub(crate) fn send_site(&mut self, app: &str, site_code: &[u8], web: Vec<u8>, now: Ms) -> Result<(), String> {
        if self.read_only() {
            return Err("read-only: a reader publishes nothing".into());
        }
        site_fits(app, &web)?;
        if self.art.register_params.is_empty() {
            return Err(NO_REGISTER_YET.into());
        }
        let Some(contract) = site_contract(site_code, &self.art.register_params, app) else {
            return Err(format!("no site for {app:?}: not an app id, or this head has no single key to sign it"));
        };
        let mut id = [0u8; 32];
        id.copy_from_slice(&contract.key().id().as_bytes()[..32]);
        let key = contract.key().to_string();
        let value = *blake3::hash(&web).as_bytes();
        self.sites.insert(app.to_string(), Site { id, role: SiteRole::Publishing { contract, key, web } });
        self.server.page.publish_site(app, value, now);
        self.pump();
        Ok(())
    }

    /// CREATE (OR UPGRADE) AN APP'S SITE -- the ONE thing a site is written for (ARCHITECTURE §19, the bootstrap;
    /// app-as-data P4): freenet serves a page only from a web container, so the site holds a fixed STARTER (the build's
    /// loader, decoder and starter modules, naming its ONE piece set) plus the POINTER (`wire::webapp::site_pointer`,
    /// composed HERE from this session's register params and `app`: it names whose tree the app is in). The app
    /// itself is data in that tree (its definition doors), never in a site; so a site is written at the app's first
    /// Publish and on a platform upgrade (the builder's decision), never per app version.
    ///
    /// The build's piece `set` is PUT (its containers in the set's order), and the site sent only once the set has
    /// `k` pieces acked (P1). PUBLISHED is the site read back; BACKED_UP every piece acked; a set that cannot reach
    /// `k` ends it REFUSED before any site. [`PageIo::app_publish_status`] says where it stands. Refused by name: a
    /// reader, a bad set, a piece not at the address its set names, a starter carrying its own pointer or an
    /// `app.json` (the app is in the tree), or a publish of `app` already in flight.
    pub fn publish_app(&mut self, app: &str, set: (pieces::PieceSet, Vec<(ContractContainer, WrappedState)>), starter: &[(String, Vec<u8>)], site_code: &[u8], now: Ms) -> Result<(), String> {
        if self.read_only() {
            return Err("read-only: a reader publishes nothing".into());
        }
        if site_contract(site_code, &self.art.register_params, app).is_none() {
            return Err(if self.art.register_params.is_empty() { NO_REGISTER_YET.into() } else { format!("no site for {app:?}: not an app id, or this head has no single key to sign it") });
        }
        if self.publishes.get(app).is_some_and(|p| p.get().in_flight()) {
            return Err(format!("{app} is being published already"));
        }
        // Nothing to PUT means no ack could ever send the site (Codex on #527, A): refused, never a publish stuck at
        // `pieces` that blocks every later one.
        if set.0.pieces.is_empty() {
            return Err(format!("{app}'s publish names no piece: nothing could ever send its site"));
        }
        // THE SITE: the starter and the pointer, and nothing per version.
        if let Some((path, _)) = starter.iter().find(|(p, _)| p == wire::webapp::POINTER_PATH || p == wire::webapp::LEGACY_APP_JSON) {
            return Err(format!("the starter carries its own `{path}`: a site holds the starter and the pointer page-io composes, and the app is in the tree"));
        }
        let pointer = wire::webapp::site_pointer(&self.art.register_params, app).ok_or_else(|| format!("no pointer for {app:?}: not an app id, or no register yet"))?;
        let mut files: Vec<(&str, &[u8])> = starter.iter().map(|(p, b)| (p.as_str(), b.as_slice())).collect();
        files.push((wire::webapp::POINTER_PATH, &pointer));
        let web = wire::webapp::app_web(&files)?;
        // The site AS COMPOSED (starter + pointer) must be one this page can read back: refused BEFORE any piece is PUT.
        site_fits(app, &web)?;
        let sets = vec![set];
        let mut progress = Vec::new();
        let mut puts = Vec::new();
        let mut seen = std::collections::BTreeSet::new();
        for (set, containers) in sets {
            set.check()?;
            if containers.len() != set.pieces.len() {
                return Err(format!("piece set {}: {} containers for {} pieces", set.name, containers.len(), set.pieces.len()));
            }
            let mut keys = Vec::new();
            for (i, ((c, st), named)) in containers.into_iter().zip(&set.pieces).enumerate() {
                let at = c.key().id().encode();
                if at != named.address {
                    return Err(format!("piece {i} of {} is at {at}, not the {} its set names", set.name, named.address));
                }
                // ONE place per address in a publish: an answer is marked in one set, so a second would never be.
                if !seen.insert(at.clone()) {
                    return Err(format!("piece {i} of {} is at {at}, which another piece of this publish names too", set.name));
                }
                keys.push(c.key().to_string());
                puts.push((c, st));
            }
            progress.push(SetProgress::new(set, keys));
        }
        // A publish of `app` that ended, or is PUBLISHED and still owed pieces, is REPLACED (Codex on #527, C): its owed
        // pieces that neither this publish nor any other owes are withdrawn (R1's one rule), then its routing goes.
        let new_keys: std::collections::BTreeSet<String> = progress.iter().flat_map(|p| p.keys.iter().cloned()).collect();
        let left: Vec<String> = self.publishes.get(app).map(|p| p.get().owed_keys()).unwrap_or_default();
        for k in left {
            if !new_keys.contains(&k) && !self.owed_elsewhere(&k, app) {
                self.server.page.cancel_app_put(&k);
            }
        }
        self.unroute(app);
        for (c, st) in puts {
            let key = c.key().to_string();
            self.publish_of_key.entry(key).or_default().insert(app.to_string());
            self.put_contract(c, st, now)?;
        }
        self.publish_sites.insert(app.to_string(), (site_code.to_vec(), web));
        self.publishes.insert(app.to_string(), AppPublishState::start(progress));
        self.pump();
        Ok(())
    }

    /// Where `app`'s publish stands: the machine's state, to READ (the Session maps it to its status word, its
    /// version, each set's line and its words). `None`: never published here.
    pub fn app_publish(&self, app: &str) -> Option<&AppPublish> {
        self.publishes.get(app).map(AppPublishState::get)
    }

    /// Does a publish OTHER than `app`'s still owe the piece `key`? (R1: a shared piece is withdrawn only when none does.)
    pub(crate) fn owed_elsewhere(&self, key: &str, app: &str) -> bool {
        self.publish_of_key.get(key).is_some_and(|apps| apps.iter().any(|a| a != app && self.publishes.get(a).is_some_and(|p| p.get().owes(key))))
    }

    /// `app`'s piece routing and site bytes go (an end that owes nothing, or a publish replaced).
    pub(crate) fn unroute(&mut self, app: &str) {
        self.publish_of_key.retain(|_, apps| {
            apps.remove(app);
            !apps.is_empty()
        });
        self.publish_sites.remove(app);
    }

    /// A PERSON cancels `app`'s publish: before PUBLISHED it ends `cancelled` (the site and the pieces withdrawn);
    /// after, the site stays live and the backup is abandoned.
    pub fn cancel_app_publish(&mut self, app: &str) {
        self.publish_step(app, PublishEvent::Cancel);
        self.pump();
    }

    /// A piece's PUT was answered (acked, or FINALLY refused): every publish whose sets name it takes the event.
    pub(crate) fn piece_answered(&mut self, key: &str, acked: bool) {
        let apps: Vec<String> = self.publish_of_key.get(key).map(|a| a.iter().cloned().collect()).unwrap_or_default();
        for app in apps {
            self.publish_step(&app, if acked { PublishEvent::PieceAcked(key.to_string()) } else { PublishEvent::PieceRefused(key.to_string()) });
        }
    }

    /// The site's answers, for a publish whose site is in flight: the page's `Publication` says how it ended.
    pub(crate) fn observe_publishes(&mut self) {
        let siting: Vec<String> = self.publishes.iter().filter(|(_, p)| p.get().siting()).map(|(a, _)| a.clone()).collect();
        for app in siting {
            let ev = match self.server.page.publication(&app) {
                Some(Publication::Published { version }) => Some(PublishEvent::SitePublished(version)),
                Some(Publication::Superseded { version }) => Some(PublishEvent::SiteSuperseded(version)),
                Some(Publication::Refused(w)) => Some(PublishEvent::SiteRefused(w.clone())),
                // A cancel of the SITE (the Session's cancel_site) ends the publish too (the architect's R2): the
                // table's own Siting x Cancel cell, never a Siting left waiting for an answer that cannot come.
                Some(Publication::Cancelled) => Some(PublishEvent::Cancel),
                Some(Publication::Publishing { .. }) | None => None,
            };
            if let Some(ev) = ev {
                self.publish_step(&app, ev);
            }
        }
    }

    /// An app publish's step, applied: the table's (by type, `AppPublishState::step`), then its effects.
    pub(crate) fn publish_step(&mut self, app: &str, ev: PublishEvent) {
        let now = self.server.page.now();
        let Some(p) = self.publishes.get_mut(app) else { return };
        let (effects, cell) = p.step(&ev);
        if cell == app_publish::Cell::Impossible {
            self.impossible_cells += 1;
        }
        for effect in effects {
            match effect {
                PublishEffect::SendSite => {
                    let Some((code, web)) = self.publish_sites.get(app).cloned() else { continue };
                    if let Err(w) = self.send_site(app, &code, web, now) {
                        self.publish_step(app, PublishEvent::SiteRefused(w));
                    }
                }
                // A SHARED piece (every app of one build carries the same sets) is withdrawn only when NO other
                // publish still owes it (the architect's R1): derived from the routing and each publish's own state.
                PublishEffect::WithdrawPieces(keys) => {
                    for k in keys {
                        if !self.owed_elsewhere(&k, app) {
                            self.server.page.cancel_app_put(&k);
                        }
                    }
                }
                PublishEffect::CancelSite => self.server.page.cancel_site(app),
            }
        }
        if self.publishes.get(app).is_some_and(|p| p.get().ended()) {
            self.unroute(app);
        }
    }

    /// `app`'s site LINK: its contract's instance id, as the node serves it (`/v1/contract/web/<link>/`). The same
    /// for every publish (builder#117). `None`: not an app id, or this head has no single key.
    pub fn site_link(&self, site_code: &[u8], app: &str) -> Option<String> {
        site_contract(site_code, &self.art.register_params, app).map(|c| {
            let mut id = [0u8; 32];
            id.copy_from_slice(&c.key().id().as_bytes()[..32]);
            site_text(&id)
        })
    }

    /// Has the node's signer named the Register this page signs under (so a site has an authority)?
    pub fn register_params_known(&self) -> bool {
        !self.art.register_params.is_empty()
    }

    /// How `app`'s site publication stands: the page's, the one owner. `None`: never published here.
    pub fn publication(&self, app: &str) -> Option<Publication> {
        self.server.page.publication(app)
    }

    /// The person cancels `app`'s publication: it ends `Cancelled` and its bytes go.
    pub fn cancel_site(&mut self, app: &str) {
        self.server.page.cancel_site(app);
        self.pump();
    }

    /// The site in flight whose contract id is `id`, by app.
    pub(crate) fn site_by_id(&self, id: &[u8; 32]) -> Option<String> {
        self.sites.iter().find(|(_, s)| s.id == *id).map(|(a, _)| a.clone())
    }

    /// The site in flight whose contract key is `key`, by app.
    pub(crate) fn site_by_key(&self, key: &str) -> Option<String> {
        self.sites.iter().find(|(_, s)| s.published_key() == Some(key)).map(|(a, _)| a.clone())
    }

    /// A site's READ (rule 4: one read, published or audited): its id, and whether to FOLLOW it (subscribe; only a
    /// publisher does). Refused, by name, for a site this page neither publishes nor audits. `pump` frames it.
    pub(crate) fn site_read(&self, app: &str) -> Result<([u8; 32], bool), String> {
        match self.sites.get(app) {
            Some(site) => Ok((site.id, site.published_key().is_some())),
            None => Err(format!("a read of {app}'s site, which is not being published or audited")),
        }
    }

    /// A site's PUT: its contract and web part, only while this page PUBLISHES it. `pump` frames it.
    pub(crate) fn site_put(&self, app: &str) -> Result<(ContractContainer, Vec<u8>), String> {
        match self.sites.get(app).map(|s| &s.role) {
            Some(SiteRole::Publishing { contract, web, .. }) => Ok((contract.clone(), web.clone())),
            Some(SiteRole::Auditing) => Err(format!("a PUT of {app}'s site, which is only being audited")),
            None => Err(format!("a PUT of {app}'s site, which is not being published")),
        }
    }

    /// READ `id`'s SITE FOR AN AUDIT, under `label` (sdk#493): the site's `ReadHead` is then framed, by the same GET a
    /// publisher's is (never subscribed, never PUT or signed), and its answer comes back as that label's `Head`. A
    /// site this page PUBLISHES is read already. Ended by [`PageIo::end_site_audit`].
    pub fn audit_site(&mut self, label: &str, id: [u8; 32]) {
        self.sites.entry(label.to_string()).or_insert(Site { id, role: SiteRole::Auditing });
    }

    /// The audit of `label`'s site is over: it is no longer read (a site being published stays).
    pub fn end_site_audit(&mut self, label: &str) {
        if self.sites.get(label).is_some_and(|s| matches!(s.role, SiteRole::Auditing)) {
            self.sites.remove(label);
        }
    }

    /// A person cancels the pending PUT of `key` (the page's, named).
    pub fn cancel_app_put(&mut self, key: &str) {
        self.server.page.cancel_app_put(key);
    }

    /// Where the app's PUT of `key` stands (the page's [`page::AppPut`]).
    pub fn app_put(&self, key: &str) -> Option<&page::AppPut> {
        self.server.page.app_put(key)
    }
}
