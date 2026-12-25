//! THE TOOLS' NETWORK VIEW OF THE TOKEN (TOKEN §7a): everything a WITNESS (or a wallet checking acceptance) reads, from
//! a node, through node-io's one door — and [`Reader::witness`], one queued entry witnessed by a holder of the clock's
//! votes. What is decided is the rules' (`craftworks_rules`: the page's and the delegate's own), never this tool's. Reads
//! block (a runtime of the reader's own): use it off the async runtime (`spawn_blocking`).

pub mod clock;

use craftworks_bag_contract as bag;
use craftworks_clock_contract as C;
use craftworks_rules::tokens::{Ctx, Got, Step};
use craftworks_rules::witness::Verdict;
use craftworks_token_contract as T;
use craftworks_wallet::queue::Queued;
use ed25519_dalek::{Signer, SigningKey};
use std::cell::RefCell;
use std::collections::HashMap;
use T::{wallet, witness, Definition, State, Tok};

/// Where and what: the node, the token's code, the key log's and bag's codes, the clock.
pub struct Net {
    pub ws: String,
    pub code_hash: [u8; 32],
    /// The token's code (a witness PUTs its signature into its place's container: `witness::Params`).
    pub code: Vec<u8>,
    pub idlog_hash: [u8; 32],
    pub bag_code: Vec<u8>,
    /// The clock's code hash (its OUTPUTS LOG contracts are that code's: heights its state no longer keeps).
    pub clock_hash: [u8; 32],
    pub clock: [u8; 32],
    /// The standing contract's code hash (keepers' records: the statement's `kept`).
    pub standing_hash: [u8; 32],
    /// The Block contract's code (a statement's tree: the previous statement's lines).
    pub block_code: Vec<u8>,
}

pub struct Reader<'a> {
    net: &'a Net,
    rt: tokio::runtime::Runtime,
    defs: RefCell<HashMap<[u8; 32], Definition>>,
}

impl<'a> Reader<'a> {
    pub fn new(net: &'a Net) -> anyhow::Result<Reader<'a>> {
        Ok(Reader { net, rt: tokio::runtime::Builder::new_current_thread().enable_all().build()?, defs: RefCell::new(HashMap::new()) })
    }
    /// A contract's state (`None`: not there, or not answered).
    pub fn get(&self, id: [u8; 32]) -> Option<Vec<u8>> {
        self.rt.block_on(node_io::get(&self.net.ws, id)).ok().flatten()
    }
    /// A bag's items' PAYLOADS.
    pub fn bag(&self, addr: [u8; 32]) -> Vec<Vec<u8>> {
        let id = T::id(&blake3_hash(&self.net.bag_code), &addr);
        self.get(id).and_then(|s| bag::read(&addr, &s)).map(|items| items.iter().map(|i| bag::payload(i).to_vec()).collect()).unwrap_or_default()
    }
    /// DROP an item into a bag (its work ground here).
    pub fn drop(&self, addr: [u8; 32], payload: &[u8]) -> anyhow::Result<String> {
        let item = bag::grind(&addr, payload);
        Ok(self.rt.block_on(node_io::put(&self.net.ws, node_io::container(&self.net.bag_code, addr.to_vec()), bag::encode(&addr, &[item])))?.0)
    }
    /// Run a RULE over what is read here, each contract once (one not answered is taken as not there: this reader cannot
    /// tell them apart). `Err`: refused, or it never came to an end.
    pub fn run<X>(&self, rule: &dyn Fn(Got) -> Result<Step<X>, String>) -> Result<X, String> {
        let held: RefCell<HashMap<[u8; 32], Vec<u8>>> = Default::default();
        let got = |x: &[u8; 32]| {
            if let Some(b) = held.borrow().get(x) {
                return Some(b.clone());
            }
            let b = self.get(*x).unwrap_or_default();
            held.borrow_mut().insert(*x, b.clone());
            Some(b)
        };
        match rule(&got)? {
            Step::Done(x) => Ok(x),
            Step::Want(_) => Err("a rule asking for what it was given".into()),
            Step::Sign(_) => Err("a rule asking for a signature".into()),
        }
    }
    fn ctx(&self) -> Ctx {
        Ctx { code_hash: self.net.code_hash, beacon: self.net.clock, idlog: self.net.idlog_hash }
    }
    /// The CLOCK as the node holds it now.
    pub fn clock(&self) -> Option<C::State> {
        self.get(self.net.clock).and_then(|b| C::wire::decode(&b))
    }
    /// Its height now.
    pub fn height(&self) -> u64 {
        self.clock().map_or(0, |s| s.height())
    }
    pub fn definition(&self, t: &[u8; 32]) -> Option<Definition> {
        // Only a definition READ is kept (it never changes); one not there yet (a token whose first entry makes it — $CRAFT
        // by its first match) is asked again next time — a kept "not there" refused every entry of it for good.
        if let Some(d) = self.defs.borrow().get(t) {
            return Some(d.clone());
        }
        let d = self.get(*t).and_then(|b| Definition::decode(&b))?;
        self.defs.borrow_mut().insert(*t, d.clone());
        Some(d)
    }
    /// A chain's params (the token's own clock and key log).
    pub fn params(&self, t: &Tok, owner: &[u8; 32]) -> Option<T::ChainParams> {
        let d = self.definition(&t.definition)?;
        Some(T::ChainParams { code_hash: self.net.code_hash, definition: t.definition, owner: *owner, beacon: d.beacon, idlog: d.idlog, item: t.item })
    }
    pub fn chain(&self, t: &Tok, owner: &[u8; 32]) -> Option<State> {
        self.get(self.params(t, owner)?.id()).and_then(|b| State::decode(&b))
    }
    /// An account's KEY LOG (`None`: a set-owned chain's owner has none).
    pub fn keys(&self, did: &[u8; 32]) -> Option<craftworks_idlog_contract::Log> {
        self.get(T::id(&self.net.idlog_hash, did)).and_then(|b| craftworks_idlog_contract::read(did, &b))
    }
    /// A PLACE'S SIGNATURES container (`witness::Params`).
    pub fn place(&self, chain: &[u8; 32], seq: u64) -> witness::Params {
        craftworks_rules::tokens::witness_at(self.net.code_hash, self.net.clock, chain, seq)
    }
    pub fn sigs(&self, chain: &[u8; 32], seq: u64) -> Vec<witness::WitnessSig> {
        craftworks_rules::tokens::witness_sigs(&|id| self.get(id), &self.place(chain, seq))
    }
    /// SIGN what a verdict says with `key`, and PUT it into its place's container (made if not there; else merged).
    fn sign(&self, at: &witness::Params, entry: [u8; 32], now: u64, key: &SigningKey) -> Result<witness::WitnessSig, String> {
        let sig = witness::WitnessSig { chain: at.chain, seq: at.seq, entry, at: now, sig: key.sign(&witness::WitnessSig::message(&at.chain, at.seq, &entry, now)).to_bytes() };
        let me = key.verifying_key().to_bytes();
        let said = self.rt.block_on(node_io::put(&self.net.ws, node_io::container(&self.net.code, at.encode()), at.state(&[(me, sig.clone())]))).map_err(|e| e.to_string())?.0;
        if said == "ACCEPTED" { Ok(sig) } else { Err(said) }
    }
    /// Is entry `seq` of the chain `p` (`s`) accepted: the votes that signed it, or why not.
    pub fn accepted(&self, p: &T::ChainParams, s: &State, seq: u64) -> Result<usize, String> {
        self.run(&|got| craftworks_rules::tokens::accepted(got, p, s, seq))?
    }
    /// Is `root` accepted as standing epoch `epoch`'s statement: the votes that signed it, or why not.
    pub fn statement_accepted(&self, epoch: u64, root: &[u8; 32]) -> Result<usize, String> {
        self.run(&|got| craftworks_rules::tokens::statement_accepted(got, self.net.code_hash, self.net.clock, epoch, root))?
    }
    pub fn freeze(&self, def: &[u8; 32]) -> Option<T::freeze::List> {
        let d = self.definition(def)?;
        let p = T::freeze::Params { code_hash: self.net.code_hash, definition: *def, beacon: d.beacon };
        self.get(p.id()).and_then(|b| T::freeze::List::decode(&b))
    }
    /// Every item of `epoch`'s CHAINED list `address_of` (`craftworks_bag_contract::chained`: k = 0 until one with room).
    pub fn chained(&self, address_of: fn(u64, u32) -> [u8; 32], epoch: u64) -> Vec<Vec<u8>> {
        let mut out = Vec::new();
        for k in 0..64 {
            let items = self.bag(address_of(epoch, k));
            let full = craftworks_bag_contract::chained::full(items.iter().map(Vec::len));
            out.extend(items);
            if !full {
                break;
            }
        }
        out
    }
    /// The WITNESS QUEUE of `epoch`.
    pub fn queue(&self, epoch: u64) -> Vec<Queued> {
        self.chained(craftworks_wallet::queue::address, epoch).iter().filter_map(|p| Queued::decode(p)).collect()
    }
    /// A POSTED root's lines (its blocks read from the network); `None`: a block not there.
    pub fn posted_lines(&self, root: &[u8; 32]) -> Option<std::collections::BTreeMap<[u8; 32], craftworks_reputation::statement::Line>> {
        let block = |c: &[u8; 32]| self.get(contract_keys::block::contract_for(&self.net.block_code, c)).filter(|s| s.len() > 1).map(|s| s[1..].to_vec());
        craftworks_reputation::statement::lines(root, &block).ok()
    }
    /// The roots posted for `epoch`'s statement.
    pub fn posted_roots(&self, epoch: u64) -> Vec<[u8; 32]> {
        use craftworks_reputation::statement::{bag_address, Posted};
        self.bag(bag_address(epoch)).iter().filter_map(|p| Posted::decode(p)).filter(|p| p.epoch == epoch).map(|p| p.root).collect()
    }
    /// Each keeper LISTED in `epoch`'s registry, its record's key, and its record's answered heights per epoch
    /// (`None`: no record on the network) — what its node (page or delegate) has proved.
    pub fn keepers(&self, epoch: u64) -> Vec<([u8; 32], [u8; 32], Option<Vec<(u64, Vec<u64>)>>)> {
        let log_of = |d: &[u8; 32]| self.keys(d);
        let items = self.chained(craftworks_reputation::keepers::address, epoch);
        craftworks_reputation::keepers::listed(&items, &log_of)
            .into_iter()
            .map(|(did, key)| {
                let id = craftworks_standing_contract::Params::keeper(self.net.clock_hash, self.net.clock, &key).id(&self.net.standing_hash);
                let rec = self.get(id).filter(|b| !b.is_empty()).and_then(|b| craftworks_standing::codec::decode(&b));
                (did, key, rec.map(|r| r.epochs.iter().map(|e| (e.epoch, e.answers.iter().filter(|a| a.key == key).map(|a| a.height).collect())).collect()))
            })
            .collect()
    }
    /// The EPOCH STATEMENT of standing epoch `epoch` as this reader computes it (the one build: every vouch registry up
    /// to it, each item verified by its voucher's key log; KEPT audited): its root. `None`: not to be built yet.
    pub fn statement_root(&self, epoch: u64) -> Option<[u8; 32]> {
        self.statement_built(epoch).and_then(|(st, _)| st.tree(&mut std::collections::BTreeMap::new()).map(|(root, _)| root))
    }
    /// The statement this reader BUILDS for `epoch` (and how many keepers it counted kept): what its root is of.
    pub fn statement_built(&self, epoch: u64) -> Option<(craftworks_reputation::statement::Statement, usize)> {
        // THE ONE BUILD (`rules::statement::build`, the page's and the delegate's — 10-11: this tool kept its own and
        // its epoch-20 root differed from the pages'), over what this reader reads: a contract not answered is taken as
        // not there (this reader cannot tell them apart; a page refuses to post then).
        use craftworks_reputation as R;
        use craftworks_reputation::statement::{bag_address, Posted, CARRY_BACK};
        let items: Vec<R::item::Item> = (0..=epoch).flat_map(|e| self.chained(R::item::registry_address, e)).filter_map(|b| R::item::Item::decode(&b)).collect();
        let keepers: Vec<Vec<u8>> = epoch.checked_sub(1).map_or(vec![], |e| self.chained(R::keepers::address, e));
        let misdeeds: Vec<(u64, Vec<u8>)> = (0..epoch).flat_map(|e| self.chained(craftworks_rules::misdeed::registry_address, e).into_iter().map(move |b| (e, b))).collect();
        let roots = |x: u64| self.bag(bag_address(x)).iter().filter_map(|p| Posted::decode(p)).filter(|p| p.epoch == x).map(|p| p.root).collect::<Vec<_>>();
        let posted = epoch.checked_sub(1).map_or(vec![], roots);
        let earlier: Vec<(u64, [u8; 32])> = if epoch >= 2 { (epoch.saturating_sub(CARRY_BACK)..=epoch - 2).rev().flat_map(|x| roots(x).into_iter().map(move |r| (x, r))).collect() } else { vec![] };
        let ctx = self.ctx();
        let keep = craftworks_rules::keeper::Keep { standing: self.net.standing_hash, beacon_code: self.net.clock_hash, beacon: self.net.clock };
        let fresh = |_: &[u8; 32]| true;
        let block = |c: &[u8; 32]| self.get(contract_keys::block::contract_for(&self.net.block_code, c)).filter(|s| s.len() > 1).map(|s| s[1..].to_vec());
        let lines = |root: &[u8; 32]| R::statement::lines(root, &block).map_err(|_| Vec::new());
        let inputs = craftworks_rules::statement::Inputs { epoch, items: &items, misdeeds: &misdeeds, keepers: &keepers, posted: &posted, earlier: &earlier, ctx: &ctx, keep: &keep, fresh: &fresh, lines: &lines, audit: None };
        self.run(&|got| craftworks_rules::statement::build(&inputs, got)).ok()
    }

    /// WITNESS the epoch statement of `epoch` with `key`: `Ok(Some(root))` signed — the root POSTED in its bag that this
    /// reader computes too —, `Ok(None)` this key holds no votes (or none is posted yet), `Err(why)`.
    pub fn witness_statement(&self, epoch: u64, key: &SigningKey) -> Result<Option<[u8; 32]>, String> {
        let (me, now) = (key.verifying_key().to_bytes(), self.height());
        let verdict = |root: &[u8; 32]| self.run(&|got| Ok(craftworks_rules::witness::statement(&self.ctx(), got, epoch, root, &me, now)));
        // (Seated first: only who holds votes builds it.)
        if verdict(&[0; 32])? == Verdict::NotSeated {
            return Ok(None);
        }
        let posted = self.posted_roots(epoch);
        let mine = self.statement_root(epoch).ok_or("the statement does not build yet")?;
        if !posted.contains(&mine) {
            return if posted.is_empty() { Ok(None) } else { Err(format!("posted root(s) {} — not the one computed here ({})", posted.iter().map(|r| hex6(r)).collect::<Vec<_>>().join(", "), hex6(&mine))) };
        }
        match verdict(&mine)? {
            Verdict::Sign { at, entry } => self.sign(&at, entry, now, key).map(|_| Some(mine)),
            Verdict::Refused(why) => Err(why),
            Verdict::NotSeated | Verdict::Later(_) => Ok(None),
        }
    }

    /// THE MISDEED WATCH (TOKEN §7d decision 3): the EQUIVOCATIONS among the witness signatures on standing epoch
    /// `epoch`'s queued entries and on its statement (`wallet::equivocations`, the token's own find), each as a
    /// self-proving registry item (`rules::misdeed::Equivocation`): a holder's account and credential are those its
    /// witness key was listed with as a keeper (that key's own: `keepers::Keeper`), the proof checked against the
    /// account's key log (one that does not hold is left out).
    pub fn misdeeds(&self, epoch: u64) -> Vec<craftworks_rules::misdeed::Equivocation> {
        use craftworks_reputation::keepers::{address, Keeper};
        let Some(clock) = self.clock() else { return vec![] };
        let mut places: Vec<([u8; 32], u64)> = self.queue(epoch).iter().filter_map(|q| Some((self.params(&q.token, &q.owner)?.id(), q.seq))).collect();
        places.push((craftworks_reputation::statement::witness_place(epoch), 0));
        places.sort();
        places.dedup();
        // Every holder of votes there was, by the witness key it was listed with.
        let mut keys: Vec<[u8; 32]> = clock.first.iter().chain(clock.tables.iter().map(|t| &t.table)).flat_map(|t| t.seats.iter().map(|s| s.by)).collect();
        keys.sort();
        keys.dedup();
        let mut holders: Vec<([u8; 32], [u8; 32], Keeper, craftworks_idlog_contract::Log)> = Vec::new();
        for e in epoch.saturating_sub(1)..=epoch + 1 {
            for k in self.chained(address, e).iter().filter_map(|b| Keeper::decode(b)) {
                let Some(log) = self.keys(&k.did) else { continue };
                let Some(key) = k.key(&log).filter(|x| keys.binary_search(x).is_ok()) else { continue };
                if !holders.iter().any(|h| h.1 == key) {
                    holders.push((k.did, key, k, log));
                }
            }
        }
        let who: Vec<([u8; 32], [u8; 32])> = holders.iter().map(|h| (h.0, h.1)).collect();
        let mut out: Vec<craftworks_rules::misdeed::Equivocation> = Vec::new();
        for (chain, seq) in places {
            for (did, body) in wallet::equivocations(&self.sigs(&chain, seq), &who) {
                let T::Body::Slash { key, a, b } = body else { continue };
                let Some((_, _, k, log)) = holders.iter().find(|h| h.1 == key) else { continue };
                let x = craftworks_rules::misdeed::Equivocation { did, cred: k.cred.clone(), key_seq: k.key_seq, key, a, b };
                if x.holds(log) && !out.iter().any(|y| y.did == did) {
                    out.push(x);
                }
            }
        }
        out
    }

    /// POST `payload` into `epoch`'s CHAINED list `address_of` — into the first bag with room — unless it is there
    /// already: `Ok(None)` there already, `Ok(Some(answer))` the node's answer to the put.
    pub fn post_chained(&self, address_of: fn(u64, u32) -> [u8; 32], epoch: u64, payload: &[u8]) -> anyhow::Result<Option<String>> {
        for k in 0..64 {
            let addr = address_of(epoch, k);
            let items = self.bag(addr);
            if items.iter().any(|i| i == payload) {
                return Ok(None);
            }
            // (A bag not FULL takes it — readers go on past a full one only: `chained::full`.)
            if !craftworks_bag_contract::chained::full(items.iter().map(Vec::len)) {
                return self.drop(addr, payload).map(Some);
            }
        }
        anyhow::bail!("every bag of epoch {epoch} is full")
    }

    /// WITNESS the contribution ROUNDS (TOKEN §7h) with `key`: each one's keys once it is ready, then its totals as this reader adds
    /// them up. What was signed (for a log), or why a round was refused.
    pub fn witness_rounds(&self, rounds: &craftworks_rules::rounds::Rounds, key: &SigningKey) -> Vec<Result<String, String>> {
        let (me, now) = (key.verifying_key().to_bytes(), self.height());
        let period = (now / rounds.len as u64) as u32;
        let mut out = Vec::new();
        for back in 0..=(rounds.len + rounds.noted).div_ceil(rounds.len) + 1 {
            let Some(period) = period.checked_sub(back) else { break };
            for (p, _) in self.run(&|got| Ok(rounds.of(&self.ctx(), got, period))).unwrap_or_default() {
                match self.run(&|got| craftworks_rules::rounds::sign(rounds, &self.ctx(), got, &p, &me, now)) {
                    Ok(Verdict::Sign { at, entry }) => out.push(self.sign(&at, entry, now, key).map(|_| format!("round {}/{} (try {}): {}", p.period, p.n, at.seq, hex6(&entry)))),
                    Ok(Verdict::Refused(why)) | Err(why) => out.push(Err(format!("round {}/{}: {why}", p.period, p.n))),
                    Ok(Verdict::NotSeated | Verdict::Later(_)) => {}
                }
            }
        }
        out
    }

    /// WITNESS one queued entry with `key`: `Ok(Some(sig))` signed (and put into its place's container), `Ok(None)` this
    /// key holds no votes, `Err(why)` refused by the rule, or not decidable yet.
    pub fn witness(&self, q: &Queued, key: &SigningKey) -> Result<Option<witness::WitnessSig>, String> {
        let (me, now) = (key.verifying_key().to_bytes(), self.height());
        match self.run(&|got| craftworks_rules::witness::entry(&self.ctx(), got, q, &me, now))? {
            Verdict::Sign { at, entry } => self.sign(&at, entry, now, key).map(Some),
            Verdict::NotSeated => Ok(None),
            Verdict::Later(why) => Err(why.into()),
            Verdict::Refused(why) => Err(why),
        }
    }
}

fn hex6(b: &[u8; 32]) -> String {
    b[..6].iter().map(|x| format!("{x:02x}")).collect()
}

fn blake3_hash(b: &[u8]) -> [u8; 32] {
    *blake3::hash(b).as_bytes()
}
