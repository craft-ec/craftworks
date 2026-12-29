//! A NAME THAT LOOKS LIKE ANOTHER's: River's own comparison (names folded to what a reader sees), from
//! `ui/src/util/confusable.rs`, `display_name.rs` and `nickname.rs` of https://github.com/freenet/river at f523500,
//! © the Freenet Project, LGPL-3.0-only; its comments and what is not used here are left out. Why each rule is as it is stands
//! there: change one only as River does.
#![allow(clippy::all)]

use std::collections::HashSet;

/// A name as a reader sees it, in the two ways River folds one; `None`: nothing of it is seen.
pub struct Look([String; 2]);
impl Look {
    pub fn of(name: &str) -> Option<Look> {
        Some(Look(comparison_folds(name))).filter(|l| !l.0[0].is_empty())
    }
    /// Whether a reader takes one for the other.
    pub fn like(&self, other: &Look) -> bool {
        self.0.iter().zip(&other.0).any(|(a, b)| a == b)
    }
}
/// Whether a name is somebody's own: not a word that stands where there is none, nor one River made up (several have those).
pub fn chosen(name: &str) -> bool {
    let look = Look::of(name);
    look.is_some_and(|l| !["Unnamed", "Unknown", "Member"].iter().filter_map(|w| Look::of(w)).any(|w| w.like(&l))) && !folds_to_generated_handle(name)
}

fn strip_spaces(s: &str) -> String {
    s.chars().filter(|c| *c != ' ').collect()
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Fold {
    Visual,
    CaseInsensitive,
}

fn comparison_folds(name: &str) -> [String; 2] {
    [
        strip_spaces(&skeleton_with(name, Fold::Visual)),
        strip_spaces(&skeleton_with(name, Fold::CaseInsensitive)),
    ]
}

fn skeleton_with(name: &str, fold: Fold) -> String {
    let mut out = String::with_capacity(name.len());
    for c in name.chars() {
        if is_display_hidden(c) {
            if c.is_whitespace() {
                out.push(' ');
            }
            continue;
        }
        if c == '\u{200C}' || c == '\u{200D}' {
            continue;
        }
        if let Some(ascii) = fold_presentation_form(c) {
            out.push(ascii);
            continue;
        }
        if let Some(folded) = fold_small_capital(c) {
            out.push(folded);
            continue;
        }
        if is_combining_mark(c) {
            continue;
        }
        out.push(strip_latin_accent(c).unwrap_or(c));
    }

    let out: String = out.chars().map(fold_homoglyph).collect();

    let out = match fold {
        Fold::Visual => fold_bar_class(&out).to_lowercase(),
        Fold::CaseInsensitive => fold_bar_class(&out.to_lowercase()),
    };

    let out: String = out
        .chars()
        .map(|c| {
            let folded = fold_homoglyph(c);
            if folded == c {
                c
            } else {
                fold_bar_char(folded)
            }
        })
        .collect();

    let out: String = out.chars().map(fold_ascii_confusable).collect();

    let mut out = out;
    for (from, to) in MULTI_CONFUSABLES {
        if out.contains(from) {
            out = out.replace(from, to);
        }
    }

    let mut collapsed = String::with_capacity(out.len());
    let mut last_was_space = false;
    for c in out.chars() {
        let c = if c.is_whitespace() { ' ' } else { c };
        let is_space = c == ' ';
        if !(is_space && last_was_space) {
            collapsed.push(c);
        }
        last_was_space = is_space;
    }
    collapsed.trim().to_string()
}

const MULTI_CONFUSABLES: [(&str, &str); 3] = [("rn", "m"), ("cl", "d"), ("vv", "w")];

fn fold_bar_class(s: &str) -> String {
    s.chars().map(fold_bar_char).collect()
}

fn fold_bar_char(c: char) -> char {
    match c {
        'l' | 'I' | '1' | '|' | '!' => '1',
        other => other,
    }
}

fn fold_ascii_confusable(c: char) -> char {
    match c {
        '0' => 'o',
        '5' | '$' => 's',
        '3' => 'e',
        '@' | '4' => 'a',
        '7' => 't',
        other => other,
    }
}

fn fold_homoglyph(c: char) -> char {
    match c {
        '\u{0410}' => 'A', // А
        '\u{0412}' => 'B', // В
        '\u{0415}' => 'E', // Е
        '\u{041A}' => 'K', // К
        '\u{041C}' => 'M', // М
        '\u{041D}' => 'H', // Н
        '\u{041E}' => 'O', // О
        '\u{0420}' => 'P', // Р
        '\u{0421}' => 'C', // С
        '\u{0422}' => 'T', // Т
        '\u{0423}' => 'Y', // У
        '\u{0425}' => 'X', // Х
        '\u{0405}' => 'S', // Ѕ
        '\u{0406}' => 'I', // І
        '\u{0408}' => 'J', // Ј
        '\u{04AE}' => 'Y', // Ү
        '\u{04BA}' => 'H', // Һ
        '\u{0430}' => 'a', // а
        '\u{0435}' => 'e', // е
        '\u{043E}' => 'o', // о
        '\u{0440}' => 'p', // р
        '\u{0441}' => 'c', // с
        '\u{0443}' => 'y', // у
        '\u{0445}' => 'x', // х
        '\u{0455}' => 's', // ѕ
        '\u{0456}' => 'i', // і
        '\u{0458}' => 'j', // ј
        '\u{04BB}' => 'h', // һ
        '\u{04CF}' => 'l', // ӏ
        '\u{0501}' => 'd', // ԁ
        '\u{0475}' => 'v', // ѵ
        '\u{0391}' => 'A', // Α
        '\u{0392}' => 'B', // Β
        '\u{0395}' => 'E', // Ε
        '\u{0396}' => 'Z', // Ζ
        '\u{0397}' => 'H', // Η
        '\u{0399}' => 'I', // Ι
        '\u{039A}' => 'K', // Κ
        '\u{039C}' => 'M', // Μ
        '\u{039D}' => 'N', // Ν
        '\u{039F}' => 'O', // Ο
        '\u{03A1}' => 'P', // Ρ
        '\u{03A4}' => 'T', // Τ
        '\u{03A5}' => 'Y', // Υ
        '\u{03A7}' => 'X', // Χ
        '\u{03F9}' => 'C',
        '\u{03F2}' => 'c',
        '\u{2C80}' => 'A',
        '\u{2C81}' => 'a',
        '\u{2C82}' => 'B',
        '\u{2C83}' => 'b',
        '\u{2C85}' => 'r', // small gamma; the CAPITAL is Γ-shaped and is not here
        '\u{2C88}' => 'E',
        '\u{2C89}' => 'e',
        '\u{2C8E}' => 'H',
        '\u{2C8F}' => 'h',
        '\u{2C92}' => 'I',
        '\u{2C93}' => 'i',
        '\u{2C94}' => 'K',
        '\u{2C95}' => 'k',
        '\u{2C98}' => 'M',
        '\u{2C99}' => 'm',
        '\u{2C9A}' => 'N',
        '\u{2C9B}' => 'n',
        '\u{2C9E}' => 'O',
        '\u{2C9F}' => 'o',
        '\u{2CA2}' => 'P',
        '\u{2CA3}' => 'p',
        '\u{2CA4}' => 'C',
        '\u{2CA5}' => 'c',
        '\u{2CA6}' => 'T',
        '\u{2CA7}' => 't',
        '\u{2CA8}' => 'Y',
        '\u{2CA9}' => 'y',
        '\u{2CAC}' => 'X',
        '\u{2CAD}' => 'x',
        '\u{2CBD}' => 'w',
        '\u{2CCE}' => 'P',
        '\u{2CCF}' => 'p',
        '\u{2CD0}' => 'L',
        '\u{2CD1}' => 'l',
        '\u{0585}' => 'o',
        '\u{0578}' => 'n',
        '\u{A4D0}' => 'B',
        '\u{A4D1}' => 'P',
        '\u{A4D2}' => 'd',
        '\u{A4D3}' => 'D',
        '\u{A4D4}' => 'T',
        '\u{A4D6}' => 'G',
        '\u{A4D7}' => 'K',
        '\u{A4D9}' => 'J',
        '\u{A4DA}' => 'C',
        '\u{A4DC}' => 'Z',
        '\u{A4DD}' => 'F',
        '\u{A4DF}' => 'M',
        '\u{A4E0}' => 'N',
        '\u{A4E1}' => 'L',
        '\u{A4E2}' => 'S',
        '\u{A4E3}' => 'R',
        '\u{A4E6}' => 'V',
        '\u{A4E7}' => 'H',
        '\u{A4EA}' => 'W',
        '\u{A4EB}' => 'X',
        '\u{A4EC}' => 'Y',
        '\u{A4EE}' => 'A',
        '\u{A4F0}' => 'E',
        '\u{A4F2}' => 'I',
        '\u{A4F3}' => 'O',
        '\u{A4F4}' => 'U',
        '\u{13A0}' => 'D',
        '\u{13A1}' => 'R',
        '\u{13A2}' => 'T',
        '\u{13A5}' => 'i',
        '\u{13A9}' => 'Y',
        '\u{13AA}' => 'A',
        '\u{13AB}' => 'J',
        '\u{13AC}' => 'E',
        '\u{13B3}' => 'W',
        '\u{13B7}' => 'M',
        '\u{13BB}' => 'H',
        '\u{13BD}' => 'Y',
        '\u{13C0}' => 'G',
        '\u{13C2}' => 'h',
        '\u{13C3}' => 'Z',
        '\u{13CF}' => 'b',
        '\u{13D2}' => 'R',
        '\u{13D4}' => 'W',
        '\u{13D5}' => 'S',
        '\u{13D9}' => 'V',
        '\u{13DA}' => 'S',
        '\u{13DE}' => 'L',
        '\u{13DF}' => 'C',
        '\u{13E2}' => 'P',
        '\u{13E6}' => 'K',
        '\u{13E7}' => 'd',
        '\u{13F3}' => 'G',
        '\u{13F4}' => 'B',
        '\u{AB75}' => 'i',
        '\u{AB81}' => 'r',
        '\u{AB83}' => 'w',
        '\u{AB93}' => 'z',
        '\u{ABA9}' => 'v',
        '\u{ABAA}' => 's',
        '\u{ABAF}' => 'c',
        '\u{01C0}' => 'l',
        '\u{0251}' => 'a',
        '\u{0131}' => 'i',
        '\u{2223}' => 'l',
        '\u{03BF}' => 'o', // ο
        '\u{03C1}' => 'p', // ρ
        '\u{03BD}' => 'v', // ν
        other => other,
    }
}

fn is_combining_mark(c: char) -> bool {
    matches!(u32::from(c),
        0x0483..=0x0489
        | 0x2DE0..=0x2DFF // Combining Cyrillic Letters
        | 0xA66F | 0xA674..=0xA67D // vzmet, combining Cyrillic letters, kavyka, payerok
        | 0x0300..=0x036F   // Combining Diacritical Marks
        | 0x1AB0..=0x1AFF // Combining Diacritical Marks Extended
        | 0x1DC0..=0x1DFF // Combining Diacritical Marks Supplement
        | 0x20D0..=0x20F0 // Combining Diacritical Marks for Symbols
        | 0xFE20..=0xFE2F // Combining Half Marks
    )
}

fn fold_presentation_form(c: char) -> Option<char> {
    let cp = u32::from(c);
    if (0xFF01..=0xFF5E).contains(&cp) {
        return char::from_u32(cp - 0xFEE0);
    }
    if let Some(letter) = fold_letterlike(cp) {
        return Some(letter);
    }
    if let Some(letter) = fold_nfkc_letter(c) {
        return Some(letter);
    }
    if (0x1D400..=0x1D6A3).contains(&cp) {
        let idx = (cp - 0x1D400) % 52;
        return Some(if idx < 26 {
            (b'A' + idx as u8) as char
        } else {
            (b'a' + (idx - 26) as u8) as char
        });
    }
    if cp == 0x1D6A4 {
        return Some('\u{0131}');
    }
    if cp == 0x1D6A5 {
        return Some('j');
    }
    if (0x1D6A8..=0x1D7C9).contains(&cp) {
        let slot = ((cp - 0x1D6A8) % 58) as usize;
        return MATH_GREEK_FOLD.chars().nth(slot);
    }
    if cp == 0x1D7CA {
        return Some('\u{03DC}');
    }
    if cp == 0x1D7CB {
        return Some('\u{03DD}');
    }
    if (0x1D7CE..=0x1D7FF).contains(&cp) {
        return Some((b'0' + ((cp - 0x1D7CE) % 10) as u8) as char);
    }
    None
}

fn fold_nfkc_letter(c: char) -> Option<char> {
    Some(match u32::from(c) {
        0x00AA => 'a', // FEMININE ORDINAL INDICATOR
        0x00BA => 'o', // MASCULINE ORDINAL INDICATOR
        0x02B0 => 'h', // MODIFIER LETTER SMALL H
        0x02B2 => 'j', // MODIFIER LETTER SMALL J
        0x02B3 => 'r', // MODIFIER LETTER SMALL R
        0x02B7 => 'w', // MODIFIER LETTER SMALL W
        0x02B8 => 'y', // MODIFIER LETTER SMALL Y
        0x02E1 => 'l', // MODIFIER LETTER SMALL L
        0x02E2 => 's', // MODIFIER LETTER SMALL S
        0x02E3 => 'x', // MODIFIER LETTER SMALL X
        0x1D2C => 'A', // MODIFIER LETTER CAPITAL A
        0x1D2E => 'B', // MODIFIER LETTER CAPITAL B
        0x1D30 => 'D', // MODIFIER LETTER CAPITAL D
        0x1D31 => 'E', // MODIFIER LETTER CAPITAL E
        0x1D33 => 'G', // MODIFIER LETTER CAPITAL G
        0x1D34 => 'H', // MODIFIER LETTER CAPITAL H
        0x1D35 => 'I', // MODIFIER LETTER CAPITAL I
        0x1D36 => 'J', // MODIFIER LETTER CAPITAL J
        0x1D37 => 'K', // MODIFIER LETTER CAPITAL K
        0x1D38 => 'L', // MODIFIER LETTER CAPITAL L
        0x1D39 => 'M', // MODIFIER LETTER CAPITAL M
        0x1D3A => 'N', // MODIFIER LETTER CAPITAL N
        0x1D3C => 'O', // MODIFIER LETTER CAPITAL O
        0x1D3E => 'P', // MODIFIER LETTER CAPITAL P
        0x1D3F => 'R', // MODIFIER LETTER CAPITAL R
        0x1D40 => 'T', // MODIFIER LETTER CAPITAL T
        0x1D41 => 'U', // MODIFIER LETTER CAPITAL U
        0x1D42 => 'W', // MODIFIER LETTER CAPITAL W
        0x1D43 => 'a', // MODIFIER LETTER SMALL A
        0x1D47 => 'b', // MODIFIER LETTER SMALL B
        0x1D48 => 'd', // MODIFIER LETTER SMALL D
        0x1D49 => 'e', // MODIFIER LETTER SMALL E
        0x1D4D => 'g', // MODIFIER LETTER SMALL G
        0x1D4F => 'k', // MODIFIER LETTER SMALL K
        0x1D50 => 'm', // MODIFIER LETTER SMALL M
        0x1D52 => 'o', // MODIFIER LETTER SMALL O
        0x1D56 => 'p', // MODIFIER LETTER SMALL P
        0x1D57 => 't', // MODIFIER LETTER SMALL T
        0x1D58 => 'u', // MODIFIER LETTER SMALL U
        0x1D5B => 'v', // MODIFIER LETTER SMALL V
        0x1D62 => 'i', // LATIN SUBSCRIPT SMALL LETTER I
        0x1D63 => 'r', // LATIN SUBSCRIPT SMALL LETTER R
        0x1D64 => 'u', // LATIN SUBSCRIPT SMALL LETTER U
        0x1D65 => 'v', // LATIN SUBSCRIPT SMALL LETTER V
        0x1D9C => 'c', // MODIFIER LETTER SMALL C
        0x1DA0 => 'f', // MODIFIER LETTER SMALL F
        0x1DBB => 'z', // MODIFIER LETTER SMALL Z
        0x2071 => 'i', // SUPERSCRIPT LATIN SMALL LETTER I
        0x207F => 'n', // SUPERSCRIPT LATIN SMALL LETTER N
        0x2090 => 'a', // LATIN SUBSCRIPT SMALL LETTER A
        0x2091 => 'e', // LATIN SUBSCRIPT SMALL LETTER E
        0x2092 => 'o', // LATIN SUBSCRIPT SMALL LETTER O
        0x2093 => 'x', // LATIN SUBSCRIPT SMALL LETTER X
        0x2095 => 'h', // LATIN SUBSCRIPT SMALL LETTER H
        0x2096 => 'k', // LATIN SUBSCRIPT SMALL LETTER K
        0x2097 => 'l', // LATIN SUBSCRIPT SMALL LETTER L
        0x2098 => 'm', // LATIN SUBSCRIPT SMALL LETTER M
        0x2099 => 'n', // LATIN SUBSCRIPT SMALL LETTER N
        0x209A => 'p', // LATIN SUBSCRIPT SMALL LETTER P
        0x209B => 's', // LATIN SUBSCRIPT SMALL LETTER S
        0x209C => 't', // LATIN SUBSCRIPT SMALL LETTER T
        0x212A => 'K', // KELVIN SIGN
        0x212B => 'A',  // ANGSTROM SIGN
        0x2145 => 'D',  // DOUBLE-STRUCK ITALIC CAPITAL D
        0x2146 => 'd',  // DOUBLE-STRUCK ITALIC SMALL D
        0x2147 => 'e',  // DOUBLE-STRUCK ITALIC SMALL E
        0x2148 => 'i',  // DOUBLE-STRUCK ITALIC SMALL I
        0x2149 => 'j',  // DOUBLE-STRUCK ITALIC SMALL J
        0x2160 => 'I',  // ROMAN NUMERAL ONE
        0x2164 => 'V',  // ROMAN NUMERAL FIVE
        0x2169 => 'X',  // ROMAN NUMERAL TEN
        0x216C => 'L',  // ROMAN NUMERAL FIFTY
        0x216D => 'C',  // ROMAN NUMERAL ONE HUNDRED
        0x216E => 'D',  // ROMAN NUMERAL FIVE HUNDRED
        0x216F => 'M',  // ROMAN NUMERAL ONE THOUSAND
        0x2170 => 'i',  // SMALL ROMAN NUMERAL ONE
        0x2174 => 'v',  // SMALL ROMAN NUMERAL FIVE
        0x2179 => 'x',  // SMALL ROMAN NUMERAL TEN
        0x217C => 'l',  // SMALL ROMAN NUMERAL FIFTY
        0x217D => 'c',  // SMALL ROMAN NUMERAL ONE HUNDRED
        0x217E => 'd',  // SMALL ROMAN NUMERAL FIVE HUNDRED
        0x217F => 'm',  // SMALL ROMAN NUMERAL ONE THOUSAND
        0x2C7C => 'j',  // LATIN SUBSCRIPT SMALL LETTER J
        0x2C7D => 'V',  // MODIFIER LETTER CAPITAL V
        0xA7F2 => 'C',  // MODIFIER LETTER CAPITAL C
        0xA7F3 => 'F',  // MODIFIER LETTER CAPITAL F
        0xA7F4 => 'Q',  // MODIFIER LETTER CAPITAL Q
        0x107A5 => 'q', // MODIFIER LETTER SMALL Q
        _ => return None,
    })
}

fn fold_small_capital(c: char) -> Option<char> {
    Some(match u32::from(c) {
        0x0262 => 'G',
        0x026A => 'I',
        0x0274 => 'N',
        0x0280 => 'R',
        0x028F => 'Y',
        0x0299 => 'B',
        0x029C => 'H',
        0x029F => 'L',
        0x1D00 => 'A',
        0x1D04 => 'C',
        0x1D05 => 'D',
        0x1D07 => 'E',
        0x1D0A => 'J',
        0x1D0B => 'K',
        0x1D0D => 'M',
        0x1D0F => 'O',
        0x1D18 => 'P',
        0x1D1B => 'T',
        0x1D1C => 'U',
        0x1D20 => 'V',
        0x1D21 => 'W',
        0x1D22 => 'Z',
        0xA730 => 'F',
        0xA731 => 'S',
        0xA7AE => 'I', // LATIN CAPITAL LETTER SMALL CAPITAL I
        0xA7AF => 'Q',
        0x1D26 => '\u{0393}', // Γ
        0x1D27 => '\u{039B}', // Λ
        0x1D28 => '\u{03A0}', // Π
        0x1D29 => '\u{03A1}', // Ρ — becomes Latin P via `fold_homoglyph`
        0x1D2A => '\u{03A8}', // Ψ
        0xAB65 => '\u{03A9}', // Ω
        0x1D2B => '\u{041B}', // Л
        _ => return None,
    })
}

const MATH_GREEK_FOLD: &str = concat!(
    "\u{0391}\u{0392}\u{0393}\u{0394}\u{0395}\u{0396}\u{0397}\u{0398}", // Α Β Γ Δ Ε Ζ Η Θ
    "\u{0399}\u{039A}\u{039B}\u{039C}\u{039D}\u{039E}\u{039F}\u{03A0}", // Ι Κ Λ Μ Ν Ξ Ο Π
    "\u{03A1}\u{0398}\u{03A3}\u{03A4}\u{03A5}\u{03A6}\u{03A7}\u{03A8}", // Ρ Θsym Σ Τ Υ Φ Χ Ψ
    "\u{03A9}\u{2207}\u{03B1}\u{03B2}\u{03B3}\u{03B4}\u{03B5}\u{03B6}", // Ω ∇ α β γ δ ε ζ
    "\u{03B7}\u{03B8}\u{03B9}\u{03BA}\u{03BB}\u{03BC}\u{03BD}\u{03BE}", // η θ ι κ λ μ ν ξ
    "\u{03BF}\u{03C0}\u{03C1}\u{03C2}\u{03C3}\u{03C4}\u{03C5}\u{03C6}", // ο π ρ ς σ τ υ φ
    "\u{03C7}\u{03C8}\u{03C9}\u{2202}\u{03B5}\u{03B8}\u{03BA}\u{03C6}", // χ ψ ω ∂ εsym θsym κsym φsym
    "\u{03C1}\u{03C0}",                                                 // ρsym πsym
);

fn fold_letterlike(cp: u32) -> Option<char> {
    Some(match cp {
        0x2102 | 0x212D => 'C',
        0x2107 => 'E',
        0x210A => 'g',
        0x210B | 0x210C | 0x210D => 'H',
        0x210E | 0x210F => 'h',
        0x2110 | 0x2111 => 'I',
        0x2112 => 'L',
        0x2113 => 'l',
        0x2115 => 'N',
        0x2119 => 'P',
        0x211A => 'Q',
        0x211B | 0x211C | 0x211D => 'R',
        0x2124 | 0x2128 => 'Z',
        0x212C => 'B',
        0x212F | 0x2130 => 'E',
        0x2131 => 'F',
        0x2133 => 'M',
        0x2134 => 'o',
        _ => return None,
    })
}

fn strip_latin_accent(c: char) -> Option<char> {
    let cp = u32::from(c);
    let table_char = |table: &str, offset: u32| -> Option<char> {
        table
            .chars()
            .nth((cp - offset) as usize)
            .filter(|f| *f != '\0')
    };
    match cp {
        0x00C0..=0x00FF => table_char(LATIN1_FOLD, 0x00C0),
        0x0100..=0x017F => table_char(LATIN_EXT_A_FOLD, 0x0100),
        0x0180..=0x024F => table_char(LATIN_EXT_B_FOLD, 0x0180),
        0x1E00..=0x1EFF => table_char(LATIN_EXT_ADD_FOLD, 0x1E00),
        _ => None,
    }
}

const LATIN1_FOLD: &str = concat!(
    "AAAAAA\0C",   // À Á Â Ã Ä Å Æ Ç
    "EEEEIIII",    // È É Ê Ë Ì Í Î Ï
    "\0NOOOOO\0",  // Ð Ñ Ò Ó Ô Õ Ö ×
    "\0UUUUY\0\0", // Ø Ù Ú Û Ü Ý Þ ß
    "aaaaaa\0c",   // à á â ã ä å æ ç
    "eeeeiiii",    // è é ê ë ì í î ï
    "\0nooooo\0",  // ð ñ ò ó ô õ ö ÷
    "\0uuuuy\0y",  // ø ù ú û ü ý þ ÿ
);

const LATIN_EXT_A_FOLD: &str = concat!(
    "AaAaAaCc",    // Ā ā Ă ă Ą ą Ć ć
    "CcCcCcDd",    // Ĉ ĉ Ċ ċ Č č Ď ď
    "\0\0EeEeEe",  // Đ đ Ē ē Ĕ ĕ Ė ė
    "EeEeGgGg",    // Ę ę Ě ě Ĝ ĝ Ğ ğ
    "GgGgHh\0\0",  // Ġ ġ Ģ ģ Ĥ ĥ Ħ ħ
    "IiIiIiIi",    // Ĩ ĩ Ī ī Ĭ ĭ Į į
    "I\0\0\0JjKk", // İ ı Ĳ ĳ Ĵ ĵ Ķ ķ
    "\0LlLlLlL",   // ĸ Ĺ ĺ Ļ ļ Ľ ľ Ŀ
    "l\0\0NnNnN",  // ŀ Ł ł Ń ń Ņ ņ Ň
    "n\0\0\0OoOo", // ň ŉ Ŋ ŋ Ō ō Ŏ ŏ
    "Oo\0\0RrRr",  // Ő ő Œ œ Ŕ ŕ Ŗ ŗ
    "RrSsSsSs",    // Ř ř Ś ś Ŝ ŝ Ş ş
    "SsTtTt\0\0",  // Š š Ţ ţ Ť ť Ŧ ŧ
    "UuUuUuUu",    // Ũ ũ Ū ū Ŭ ŭ Ů ů
    "UuUuWwYy",    // Ű ű Ų ų Ŵ ŵ Ŷ ŷ
    "YZzZzZzs",    // Ÿ Ź ź Ż ż Ž ž ſ
);

const LATIN_EXT_B_FOLD: &str = concat!(
    "\0\0\0\0\0\0\0\0", // U+0180 ƀ Ɓ Ƃ ƃ Ƅ ƅ Ɔ Ƈ
    "\0\0\0\0\0\0\0\0", // U+0188 ƈ Ɖ Ɗ Ƌ ƌ ƍ Ǝ Ə
    "\0\0\0\0\0\0\0\0", // U+0190 Ɛ Ƒ ƒ Ɠ Ɣ ƕ Ɩ Ɨ
    "\0\0\0\0\0\0\0\0", // U+0198 Ƙ ƙ ƚ ƛ Ɯ Ɲ ƞ Ɵ
    "Oo\0\0\0\0\0\0",   // U+01A0 Ơ ơ Ƣ ƣ Ƥ ƥ Ʀ Ƨ
    "\0\0\0\0\0\0\0U",  // U+01A8 ƨ Ʃ ƪ ƫ Ƭ ƭ Ʈ Ư
    "u\0\0\0\0\0\0\0",  // U+01B0 ư Ʊ Ʋ Ƴ ƴ Ƶ ƶ Ʒ
    "\0\0\0\0\0\0\0\0", // U+01B8 Ƹ ƹ ƺ ƻ Ƽ ƽ ƾ ƿ
    "\0\0\0\0\0\0\0\0", // U+01C0 ǀ ǁ ǂ ǃ Ǆ ǅ ǆ Ǉ
    "\0\0\0\0\0AaI",    // U+01C8 ǈ ǉ Ǌ ǋ ǌ Ǎ ǎ Ǐ
    "iOoUuUuU",         // U+01D0 ǐ Ǒ ǒ Ǔ ǔ Ǖ ǖ Ǘ
    "uUuUu\0Aa",        // U+01D8 ǘ Ǚ ǚ Ǜ ǜ ǝ Ǟ ǟ
    "Aa\0\0\0\0Gg",     // U+01E0 Ǡ ǡ Ǣ ǣ Ǥ ǥ Ǧ ǧ
    "KkOoOo\0\0",       // U+01E8 Ǩ ǩ Ǫ ǫ Ǭ ǭ Ǯ ǯ
    "j\0\0\0Gg\0\0",    // U+01F0 ǰ Ǳ ǲ ǳ Ǵ ǵ Ƕ Ƿ
    "NnAa\0\0\0\0",     // U+01F8 Ǹ ǹ Ǻ ǻ Ǽ ǽ Ǿ ǿ
    "AaAaEeEe",         // U+0200 Ȁ ȁ Ȃ ȃ Ȅ ȅ Ȇ ȇ
    "IiIiOoOo",         // U+0208 Ȉ ȉ Ȋ ȋ Ȍ ȍ Ȏ ȏ
    "RrRrUuUu",         // U+0210 Ȑ ȑ Ȓ ȓ Ȕ ȕ Ȗ ȗ
    "SsTt\0\0Hh",       // U+0218 Ș ș Ț ț Ȝ ȝ Ȟ ȟ
    "\0\0\0\0\0\0Aa",   // U+0220 Ƞ ȡ Ȣ ȣ Ȥ ȥ Ȧ ȧ
    "EeOoOoOo",         // U+0228 Ȩ ȩ Ȫ ȫ Ȭ ȭ Ȯ ȯ
    "OoYy\0\0\0\0",     // U+0230 Ȱ ȱ Ȳ ȳ ȴ ȵ ȶ ȷ
    "\0\0\0\0\0\0\0\0", // U+0238 ȸ ȹ Ⱥ Ȼ ȼ Ƚ Ⱦ ȿ
    "\0\0\0\0\0\0\0\0", // U+0240 ɀ Ɂ ɂ Ƀ Ʉ Ʌ Ɇ ɇ
    "\0\0\0\0\0\0\0\0", // U+0248 Ɉ ɉ Ɋ ɋ Ɍ ɍ Ɏ ɏ
);

const LATIN_EXT_ADD_FOLD: &str = concat!(
    "AaBbBbBb",       // U+1E00 Ḁ ḁ Ḃ ḃ Ḅ ḅ Ḇ ḇ
    "CcDdDdDd",       // U+1E08 Ḉ ḉ Ḋ ḋ Ḍ ḍ Ḏ ḏ
    "DdDdEeEe",       // U+1E10 Ḑ ḑ Ḓ ḓ Ḕ ḕ Ḗ ḗ
    "EeEeEeFf",       // U+1E18 Ḙ ḙ Ḛ ḛ Ḝ ḝ Ḟ ḟ
    "GgHhHhHh",       // U+1E20 Ḡ ḡ Ḣ ḣ Ḥ ḥ Ḧ ḧ
    "HhHhIiIi",       // U+1E28 Ḩ ḩ Ḫ ḫ Ḭ ḭ Ḯ ḯ
    "KkKkKkLl",       // U+1E30 Ḱ ḱ Ḳ ḳ Ḵ ḵ Ḷ ḷ
    "LlLlLlMm",       // U+1E38 Ḹ ḹ Ḻ ḻ Ḽ ḽ Ḿ ḿ
    "MmMmNnNn",       // U+1E40 Ṁ ṁ Ṃ ṃ Ṅ ṅ Ṇ ṇ
    "NnNnOoOo",       // U+1E48 Ṉ ṉ Ṋ ṋ Ṍ ṍ Ṏ ṏ
    "OoOoPpPp",       // U+1E50 Ṑ ṑ Ṓ ṓ Ṕ ṕ Ṗ ṗ
    "RrRrRrRr",       // U+1E58 Ṙ ṙ Ṛ ṛ Ṝ ṝ Ṟ ṟ
    "SsSsSsSs",       // U+1E60 Ṡ ṡ Ṣ ṣ Ṥ ṥ Ṧ ṧ
    "SsTtTtTt",       // U+1E68 Ṩ ṩ Ṫ ṫ Ṭ ṭ Ṯ ṯ
    "TtUuUuUu",       // U+1E70 Ṱ ṱ Ṳ ṳ Ṵ ṵ Ṷ ṷ
    "UuUuVvVv",       // U+1E78 Ṹ ṹ Ṻ ṻ Ṽ ṽ Ṿ ṿ
    "WwWwWwWw",       // U+1E80 Ẁ ẁ Ẃ ẃ Ẅ ẅ Ẇ ẇ
    "WwXxXxYy",       // U+1E88 Ẉ ẉ Ẋ ẋ Ẍ ẍ Ẏ ẏ
    "ZzZzZzht",       // U+1E90 Ẑ ẑ Ẓ ẓ Ẕ ẕ ẖ ẗ
    "wy\0\0\0\0\0\0", // U+1E98 ẘ ẙ ẚ ẛ ẜ ẝ ẞ ẟ
    "AaAaAaAa",       // U+1EA0 Ạ ạ Ả ả Ấ ấ Ầ ầ
    "AaAaAaAa",       // U+1EA8 Ẩ ẩ Ẫ ẫ Ậ ậ Ắ ắ
    "AaAaAaAa",       // U+1EB0 Ằ ằ Ẳ ẳ Ẵ ẵ Ặ ặ
    "EeEeEeEe",       // U+1EB8 Ẹ ẹ Ẻ ẻ Ẽ ẽ Ế ế
    "EeEeEeEe",       // U+1EC0 Ề ề Ể ể Ễ ễ Ệ ệ
    "IiIiOoOo",       // U+1EC8 Ỉ ỉ Ị ị Ọ ọ Ỏ ỏ
    "OoOoOoOo",       // U+1ED0 Ố ố Ồ ồ Ổ ổ Ỗ ỗ
    "OoOoOoOo",       // U+1ED8 Ộ ộ Ớ ớ Ờ ờ Ở ở
    "OoOoUuUu",       // U+1EE0 Ỡ ỡ Ợ ợ Ụ ụ Ủ ủ
    "UuUuUuUu",       // U+1EE8 Ứ ứ Ừ ừ Ử ử Ữ ữ
    "UuYyYyYy",       // U+1EF0 Ự ự Ỳ ỳ Ỵ ỵ Ỷ ỷ
    "Yy\0\0\0\0\0\0", // U+1EF8 Ỹ ỹ Ỻ ỻ Ỽ ỽ Ỿ ỿ
);

fn is_format_control(c: char) -> bool {
    if c == '\u{200C}' || c == '\u{200D}' {
        return false;
    }
    matches!(u32::from(c),
        0x00AD                  // SOFT HYPHEN
        | 0x0600..=0x0605       // ARABIC NUMBER SIGN..ARABIC NUMBER MARK ABOVE
        | 0x061C                // ARABIC LETTER MARK
        | 0x06DD                // ARABIC END OF AYAH
        | 0x070F                // SYRIAC ABBREVIATION MARK
        | 0x0890..=0x0891       // ARABIC POUND/PIASTRE MARK ABOVE
        | 0x08E2                // ARABIC DISPUTED END OF AYAH
        | 0x180E                // MONGOLIAN VOWEL SEPARATOR
        | 0x200B..=0x200F       // ZWSP, ZWNJ, ZWJ, LRM, RLM (joiners excepted above)
        | 0x202A..=0x202E       // bidi embedding / override
        | 0x2060..=0x2064       // word joiner, invisible operators
        | 0x2066..=0x206F       // bidi isolates, deprecated formatting
        | 0xFEFF                // ZERO WIDTH NO-BREAK SPACE / BOM
        | 0xFFF9..=0xFFFB       // interlinear annotation anchors
        | 0x110BD | 0x110CD     // KAITHI NUMBER SIGN, ...ABOVE
        | 0x13430..=0x1343F     // Egyptian hieroglyph format controls
        | 0x1BCA0..=0x1BCA3     // shorthand format controls
        | 0x1D173..=0x1D17A     // musical beam/slur/phrase controls
        | 0xE0001               // LANGUAGE TAG
        | 0xE0020..=0xE007F     // TAG SPACE..CANCEL TAG
    )
}

fn is_display_hidden(c: char) -> bool {
    if c.is_control() {
        return true;
    }
    if is_format_control(c) {
        return true;
    }

    matches!(u32::from(c),
        0x00A9 | 0x00AE
        | 0x203C | 0x2049
        | 0x200B | 0x200E | 0x200F
        | 0x2028..=0x2029
        | 0x202A..=0x202E
        | 0x2060..=0x2064 | 0x2066..=0x206F
        | 0x2122 | 0x2139
        | 0x2190..=0x21FF
        | 0x2300..=0x23FF
        | 0x2460..=0x24FF
        | 0x25A0..=0x27BF
        | 0x2900..=0x297F
        | 0x2B00..=0x2BFF
        | 0x20D0..=0x20F0
        | 0x0488..=0x0489 | 0x1ABE | 0xA670..=0xA672
        | 0x3030 | 0x303D | 0x3297 | 0x3299
        | 0xFE00..=0xFE0F
        | 0xFEFF
        | 0x00AD | 0x061C | 0x180E | 0xFFF0..=0xFFFB
        | 0x115F | 0x1160 | 0x2800 | 0x3164 | 0xFFA0
        | 0x034F | 0x180B..=0x180D | 0x180F | 0x17B4..=0x17B5 | 0x2065
        | 0x1BCA0..=0x1BCA3 | 0x1D173..=0x1D17A
        | 0x066D | 0x06DE | 0xA673
        | 0x10100..=0x101FC
        | 0xFFED..=0xFFEE
        | 0x1FB00..=0x1FBFF | 0x1CC00..=0x1CEBF
        | 0xE000..=0xF8FF
        | 0x1F000..=0x1FAFF
        | 0xE0000..=0xE0FFF
        | 0xF0000..=0xFFFFD
        | 0x100000..=0x10FFFD
    )
}

fn folds_to_generated_handle(name: &str) -> bool {
    let pools = handle_skeletons();
    for (fold_index, candidate) in comparison_folds(name)
        .iter()
        .enumerate()
    {
        if candidate.is_empty() {
            continue;
        }
        let chars: Vec<char> = candidate.chars().collect();
        for split in 1..chars.len() {
            let head: String = chars[..split].iter().collect();
            if !pools.first[fold_index].contains(&head) {
                continue;
            }
            let tail: String = chars[split..].iter().collect();
            if pools.last[fold_index].contains(&tail) {
                return true;
            }
        }
    }
    false
}

struct HandleSkeletons {
    first: [HashSet<String>; 2],
    last: [HashSet<String>; 2],
}

fn handle_skeletons() -> &'static HandleSkeletons {
    static POOLS: std::sync::OnceLock<HandleSkeletons> = std::sync::OnceLock::new();
    POOLS.get_or_init(|| {
        let fold_pool = |words: &[&str]| {
            let mut sets = [
                HashSet::new(),
                HashSet::new(),
            ];
            for word in words {
                for (i, folded) in comparison_folds(word)
                    .into_iter()
                    .enumerate()
                {
                    sets[i].insert(folded);
                }
            }
            sets
        };
        HandleSkeletons {
            first: fold_pool(&FIRST_NAMES),
            last: fold_pool(&LAST_NAMES),
        }
    })
}

const FIRST_NAMES: [&str; 100] = ["Acid", "Zero", "Crash", "Cyber", "Ghost", "Neon", "Razor", "Static", "Phantom", "Chrome", "Glitch", "Cipher", "Daemon", "Null", "Hex", "Rogue", "Vapor", "Plasma", "Volt", "Frost", "Quantum", "Binary", "Proxy", "Logic", "Echo", "Pixel", "Neural", "Photon", "Onyx", "Cobalt", "Nitro", "Turbo", "Solar", "Lunar", "Cosmic", "Astro", "Argon", "Xenon", "Neutron", "Proton", "Flux", "Prism", "Laser", "Lumen", "Nova", "Pulsar", "Quasar", "Comet", "Meteor", "Orbit", "Zenith", "Nebula", "Aurora", "Halcyon", "Obsidian", "Titanium", "Iridium", "Mercury", "Silicon", "Carbon", "Crystal", "Granite", "Velvet", "Indigo", "Violet", "Crimson", "Scarlet", "Azure", "Magenta", "Amber", "Copper", "Silver", "Ember", "Cinder", "Blaze", "Tempest", "Thunder", "Monsoon", "Zephyr", "Glacier", "Tundra", "Midnight", "Twilight", "Umbra", "Eclipse", "Stellar", "Astral", "Lucid", "Silent", "Hollow", "Feral", "Wired", "Analog", "Digital", "Modular", "Fractal", "Syntax", "Bitwise", "Cache", "Packet"];

const LAST_NAMES: [&str; 100] = ["Override", "Phreak", "Wraith", "Surge", "Spike", "Pulse", "Breaker", "Worm", "Drift", "Storm", "Specter", "Cascade", "Cortex", "Reaper", "Circuit", "Modem", "Kernel", "Daylight", "Vector", "Falcon", "Raven", "Socket", "Glider", "Nomad", "Sentinel", "Havoc", "Relay", "Vertex", "Payload", "Mainframe", "Runner", "Prowler", "Seeker", "Voyager", "Corsair", "Ronin", "Vagabond", "Wanderer", "Pilgrim", "Courier", "Beacon", "Lantern", "Compass", "Anchor", "Harbor", "Keystone", "Bastion", "Citadel", "Rampart", "Bulwark", "Talon", "Osprey", "Kestrel", "Condor", "Harrier", "Albatross", "Skylark", "Nightjar", "Peregrine", "Corvid", "Lynx", "Jackal", "Viper", "Cobra", "Mantis", "Panther", "Jaguar", "Ocelot", "Wolfhound", "Serpent", "Foundry", "Forge", "Anvil", "Crucible", "Furnace", "Bellows", "Piston", "Turbine", "Dynamo", "Flywheel", "Lattice", "Matrix", "Nexus", "Conduit", "Junction", "Gateway", "Bridge", "Tunnel", "Terminal", "Console", "Sigil", "Rune", "Glyph", "Token", "Ledger", "Archive", "Codex", "Almanac", "Manifest", "Protocol"];
