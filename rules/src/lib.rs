//! THE RULES the page and the identity delegate both run (TOKEN §7: one implementation): token chains read and
//! written (`tokens`, `wallet`), editions, the WREN allowance, the KEEPER loop and the WITNESS rule over what a caller
//! read — pure, no network and no node types, so the delegate links them beside its own node library (the page's core
//! re-exports them).

pub mod admission;
pub mod allowance;
pub mod clock;
pub mod editions;
pub mod guards;
pub mod history;
pub mod keeper;
pub mod members;
pub mod misdeed;
pub mod ordering;
pub mod rekey;
pub mod statement;
pub mod steps;
pub mod tokens;
pub mod wallet;
pub mod witness;
