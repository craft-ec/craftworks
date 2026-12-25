//! PUTs of contracts the APP names — code, params and state it chose: the
//! contract and the key the node names it by. Where each PUT stands is the
//! PAGE's (`page::AppPut`): it sends, re-sends and ends it like every op.
//!
//! The builder publishes a web container this way (builder#104): the SDK
//! frames it and learns the outcome, and the app never touches the client API.
//!
//! **Matched by the KEY the answer names, never by position** (page-io):
//! acks and refusals arrive on one connection with no correlation id, beside
//! the engine's own PUTs; pairing by order would let a block's ack confirm the
//! app's container.
//!
//! **An ack is not durability** (see [`crate::Incoming::Ack`]): `Put` means the
//! node accepted it, not that anyone can read it. A publisher that must know
//! reads it back.

use std::cell::RefCell;
use std::sync::Arc;

use freenet_stdlib::prelude::{
    ContractCode, ContractContainer, ContractWasmAPIVersion, Parameters, WrappedContract, WrappedState,
};

/// How many contract codes [`code_of`] keeps: more than the contracts one page names.
const CODES_KEPT: usize = 16;

/// A contract's code WITH ITS HASH, hashed ONCE. Naming a contract hashes its whole code (80-400 KB), and a page names
/// one per item it shows (12-25: 1,026 posts, 1,031 reads). The codes named last are kept and found by their BYTES, so
/// a code is never given another's hash.
pub(crate) fn code_of(code: &[u8]) -> Arc<ContractCode<'static>> {
    thread_local!(static KEPT: RefCell<Vec<Arc<ContractCode<'static>>>> = const { RefCell::new(Vec::new()) });
    KEPT.with_borrow_mut(|kept| {
        if let Some(c) = kept.iter().find(|c| c.data() == code) {
            return c.clone();
        }
        let c = Arc::new(ContractCode::from(code.to_vec()));
        if kept.len() == CODES_KEPT {
            kept.remove(0);
        }
        kept.push(c.clone());
        c
    })
}

/// The contract, its key as the node NAMES it, and the state to put.
pub fn contract(code: &[u8], params: &[u8], state: &[u8]) -> (String, ContractContainer, WrappedState) {
    let c = ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(
        code_of(code),
        Parameters::from(params.to_vec()),
    )));
    (c.key().id().encode(), c, WrappedState::new(state.to_vec()))
}
