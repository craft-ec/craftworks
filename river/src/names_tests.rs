use super::names::{chosen, Look};

fn like(a: &str, b: &str) -> bool {
    Look::of(a).zip(Look::of(b)).is_some_and(|(a, b)| a.like(&b))
}
#[test]
fn a_name_that_reads_the_same_is_like_it() {
    // (Cyrillic, a zero for an O, an I for an l, a space, marks nobody sees, letters of mathematics, rn for m.)
    for (a, b) in [("Olga", "\u{41e}lga"), ("Olga", "0lga"), ("Paul", "PauI"), ("Ian Clarke", "ian  clarke"), ("Olga", "Ol\u{200b}ga"), ("Olga", "\u{1d40e}\u{1d425}\u{1d420}\u{1d41a}"), ("Tom", "Torn")] {
        assert!(like(a, b), "{a} {b}");
    }
    for (a, b) in [("Olga", "Olgi"), ("Ann", "Anna"), ("Bob", "Rob"), ("\u{200b}", "\u{200b}"), ("", "")] {
        assert!(!like(a, b), "{a} {b}");
    }
}
#[test]
fn what_nobody_chose_is_nobodys() {
    assert!(chosen("Olga") && chosen("\u{674e}\u{5c0f}\u{9f8d}"));
    for n in ["Member", "unkn0wn", "Unnamed", "Amber Worm", "amberworm", "\u{200b}", ""] {
        assert!(!chosen(n), "{n}");
    }
}
