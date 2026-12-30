//! ALL A READ WILL NEED, ASKED FOR AT ONCE.
//!
//! A row longer than `MAX_INLINE` (1 KiB) lives in a block of its own. A read named the first one missing and stopped, so
//! each was a question of its own, asked after the answer to the one before: a list with 100 such rows cost 100 round
//! trips (30 Dec: Drive's list opened after 27 s over a line of 238 ms, one block at a time). What a read stops at is
//! completed here with every other block it can already see it will need: the missing rows of the leaves held, and the
//! next leaves.
//!
//! The page's only (`--features history`): the identity delegate's build never names it, its bytes stay as they are.

use super::*;

/// How many pages of 4,096 rows are looked at past the first block missing.
const PAGES: usize = 16;

/// The part of a table a page covers, as `Open::page` is asked for it.
#[derive(Clone, Debug, Default)]
pub struct Span {
    pub lo: Option<Vec<u8>>,
    pub hi: Option<Vec<u8>>,
    pub reverse: bool,
    pub after: Option<Vec<u8>>,
    pub limit: usize,
}

impl Open {
    /// [`Open::rows`], naming all it needs.
    pub fn rows_ahead(&mut self) -> Result<Step<Value>, String> {
        let step = self.rows()?;
        Ok(self.completed(step, Range { max_entries: 4096, max_bytes: 4 << 20, ..Range::default() }, PAGES))
    }

    /// [`Open::page`], naming all it needs.
    pub fn page_ahead(&mut self, s: &Span) -> Result<Step<Page>, String> {
        use std::ops::Bound;
        let step = self.page(s.lo.clone(), s.hi.clone(), s.reverse, s.after.clone(), s.limit)?;
        let r = Range {
            lo: s.lo.clone().map_or(Bound::Unbounded, Bound::Included),
            hi: s.hi.clone().map_or(Bound::Unbounded, Bound::Excluded),
            reverse: s.reverse,
            after: s.after.clone(),
            max_entries: s.limit.max(1),
            max_bytes: 4 << 20,
        };
        Ok(self.completed(step, r, 1))
    }

    /// `step`, its missing blocks followed by the others the same read will ask for. (What the read itself named stays
    /// first; one held but locked is not missing: the read asks for its key when it comes to it.)
    fn completed<T>(&self, step: Step<T>, mut r: Range, pages: usize) -> Step<T> {
        let mut ids = match step {
            Step::Need(ids) => ids,
            other => return other,
        };
        let Some(root) = self.writer.body().root else { return Step::Need(ids) };
        let mut named: BTreeSet<Cid> = ids.iter().copied().collect();
        for _ in 0..pages {
            let Ok(page) = range(&self.blocks, &root, &r) else { break };
            let missing = page.entries.iter().filter_map(|(_, v)| match read_value(&self.blocks, *v) {
                Err(ReadError::Need(ids)) => Some(ids),
                _ => None,
            });
            for id in missing.flatten().chain(page.need.iter().copied()) {
                if !self.locked.contains_key(&id) && named.insert(id) {
                    ids.push(id);
                }
            }
            match (page.end, page.next) {
                (PageEnd::Limit, Some(n)) => r.after = Some(n),
                _ => break,
            }
        }
        Step::Need(ids)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use craftec_register_contract::wire::Params;
    use ed25519_dalek::{Signer, SigningKey};

    const ROWS: usize = 120;

    /// A table of `ROWS` rows of 2 KB in its tree, and a reader who has its state alone.
    fn written() -> (Open, Open) {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let open = || {
            let mut o = Open::new(b"code", &member, "notes");
            o.public = true;
            o
        };
        let mut o = open();
        let sign = |o: &Open, seq: u64, h: [u8; 32]| key.sign(&Params::parse(&o.params).unwrap().signed_message(false, seq, &h)).to_bytes();
        for at in 0..ROWS {
            let (seq, h) = o.prepare_row(format!("t{at:04}").as_bytes(), format!("{at} ").repeat(700).as_bytes()).unwrap();
            o.commit(sign(&o, seq, h)).unwrap();
            if at % 20 == 19 {
                let Ok(Step::Ready(f)) = o.flush() else { panic!("a flush of held rows is ready") };
                o.commit(sign(&o, f.seq, f.hash)).unwrap();
            }
        }
        let mut r = open();
        assert!(r.absorb(&o.writer.state()));
        (o, r)
    }

    /// The read walked to its end: what it gave, and how many times it had to ask.
    fn walked<T>(o: &Open, r: &mut Open, mut read: impl FnMut(&mut Open) -> Result<Step<T>, String>) -> (T, usize) {
        for rounds in 0..1000 {
            match read(r).unwrap() {
                Step::Ready(v) => return (v, rounds),
                Step::Keys(k) => panic!("no epochs here: {k:?}"),
                Step::Need(ids) => {
                    assert_eq!(ids.iter().collect::<BTreeSet<_>>().len(), ids.len(), "a block is named once");
                    for id in ids {
                        assert!(r.absorb_block(&id, &contract_keys::block::block_state(&id, o.blocks.0.get(&id).expect("the writer made it")).unwrap()));
                    }
                }
            }
        }
        panic!("the walk ends");
    }

    #[test]
    fn long_rows_are_asked_for_together() {
        let (o, mut r) = written();
        let (v, rounds) = walked(&o, &mut r, |r| r.rows_ahead());
        assert_eq!(v["rows"].as_array().unwrap().len(), ROWS);
        assert!(rounds <= 4, "{rounds} rounds");
        // CONTROL: the read alone asks for them one after another, and gives the same.
        let (_, mut r) = written();
        let (one, rounds) = walked(&o, &mut r, |r| r.rows());
        assert!(rounds >= ROWS, "control: {rounds} rounds");
        assert_eq!(one, v);
    }

    #[test]
    fn a_page_asks_for_its_own_long_rows_and_no_others() {
        let (o, mut r) = written();
        let s = Span { lo: Some(b"t".to_vec()), reverse: true, limit: 30, ..Span::default() };
        let mut asked = 0;
        let (p, rounds) = walked(&o, &mut r, |r| {
            let step = r.page_ahead(&s)?;
            if let Step::Need(ids) = &step {
                asked += ids.len();
            }
            Ok(step)
        });
        assert_eq!(p.rows.len(), 30);
        assert!(rounds <= 4, "{rounds} rounds");
        assert!(asked < 30 + 20, "{asked} blocks asked for 30 rows");
    }
}
