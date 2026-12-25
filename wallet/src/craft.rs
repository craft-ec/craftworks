//! $CRAFT (TOKEN §7g, owner 12-25: "the reward … is distributed to the receiver match the value"): made only as the match
//! of what a contribution pays in WREN — as much to each it pays, none to who paid — with no premine, no sale, no
//! authority. Its DEFINITION is fixed here, the same bytes on every page and tool of a network, so anyone may put it and
//! nobody owns it.

use craftworks_token_contract::{self as t, Definition, Matched};

/// $CRAFT's definition on the network of clock `beacon` (the token code `code_hash`, the key log code `idlog`): `matched` — the
/// token paid in (WREN), the contribution contract's code, and the account of Craftworks' share.
pub fn definition(code_hash: [u8; 32], beacon: [u8; 32], idlog: [u8; 32], matched: Matched) -> Definition {
    Definition {
        code_hash,
        decimals: t::DECIMALS,
        min_send: 1,
        genesis_owner: [0; 32],
        genesis_amount: 0,
        name: b"CRAFT".to_vec(),
        nonce: *b"craftworks craft",
        beacon,
        margin: t::MARGIN,
        idlog,
        mint: None,
        freeze: None,
        ids: t::Ids::None,
        royalty: None,
        cap: 0,
        item: [0; 32],
        version: [0; 32],
        soulbound: false,
        transfer_fee: None,
        sale: None,
        matched: Some(matched),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn craft_is_one_definition_for_a_network() {
        let m = Matched { paid: [4; 32], program: [5; 32], share: [6; 32] };
        let d = definition([1; 32], [2; 32], [3; 32], m);
        assert_eq!(Definition::decode(&d.encode()), Some(d.clone()), "a valid definition");
        assert_eq!(d.encode(), definition([1; 32], [2; 32], [3; 32], m).encode(), "the same bytes everywhere");
        assert_ne!(d.encode(), definition([1; 32], [2; 32], [3; 32], Matched { share: [7; 32], ..m }).encode());
    }
}
