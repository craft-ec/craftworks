//! WHERE ANOTHER EDITOR IS in the text (`presence`): a place that stays beside what it stood by, whatever is written before it.
use super::Doc;
use automerge::{Cursor, MoveCursor, ReadDoc};

/// A place's longest name here: what another's page says is never trusted to be one.
const LONGEST: usize = 120;

impl Doc {
    /// A caret at `pos`, by the character before it ("s": the start). (By the one after, what somebody else writes at the
    /// same spot would push it along.)
    pub fn cursor(&self, pos: usize) -> Result<String, String> {
        if pos == 0 {
            return Ok("s".into());
        }
        let c = self.am.get_cursor_moving(self.text_obj()?, pos - 1, None, MoveCursor::Before);
        c.map(|c| c.to_string()).map_err(|e| e.to_string())
    }

    /// Where that caret is now. None: it stands by something not here yet, or is no caret.
    pub fn place(&self, cursor: &str) -> Option<usize> {
        if cursor == "s" {
            return Some(0);
        }
        if cursor.len() < 3 || cursor.len() > LONGEST || !cursor.is_ascii() {
            return None;
        }
        let (t, c) = (self.text_obj().ok()?, Cursor::try_from(cursor).ok()?);
        let at = self.am.get_cursor_position(&t, &c, None).ok()?;
        Some((at + 1).min(self.am.length(&t)))
    }
}

#[cfg(feature = "page")]
mod page {
    use crate::page::Doc;
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    impl Doc {
        pub fn cursor(&self, pos: usize) -> Result<String, JsValue> {
            self.0.cursor(pos).map_err(|e| JsValue::from_str(&e))
        }
        pub fn place(&self, cursor: &str) -> Option<usize> {
            self.0.place(cursor)
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::Doc;

    #[test]
    fn a_caret_stays_by_its_character() {
        let (mut a, first) = Doc::create(&[1; 16]).unwrap();
        let hello = a.splice(0, 0, "hello world").unwrap();
        let mut b = Doc::load(&[2; 16], &[&first, &hello]).unwrap();
        let at = a.cursor(5).unwrap();
        assert!(at.len() <= super::LONGEST);
        assert_eq!(b.place(&at), Some(5));
        b.splice(0, 0, "so: ").unwrap();
        assert_eq!(b.place(&at), Some(9), "moved by what came before it");
        b.splice(9, 0, "!!").unwrap();
        assert_eq!(b.place(&at), Some(9), "not by what another writes at the same spot");
        b.splice(8, 1, "").unwrap();
        assert_eq!(b.place(&at), Some(8), "its character gone: after the one before");
        assert_eq!(b.place(&a.cursor(0).unwrap()), Some(0));
        let end = a.cursor(11).unwrap();
        assert_eq!(b.place(&end), b.text().ok().map(|t| t.len()));
        // By a character not here yet: unknown, then known.
        let more = a.splice(11, 0, " again").unwrap();
        let late = a.cursor(17).unwrap();
        assert_eq!(b.place(&late), None);
        b.apply(&[&more]).unwrap();
        assert!(b.place(&late).is_some());
    }

    #[test]
    fn what_is_no_caret_is_none() {
        let (mut a, _) = Doc::create(&[1; 16]).unwrap();
        a.splice(0, 0, "x").unwrap();
        let long = "9".repeat(500);
        for s in ["", "e", "-", "@", "é@é", "-é", "1@", "-1@zz", "1@01", "-99999999999999999999@01", "-18446744073709551615@01", &long] {
            assert_eq!(a.place(s), None, "{s}");
        }
    }
}
