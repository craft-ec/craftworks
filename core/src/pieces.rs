//! A file's pieces: their puts, their burning, and where each lives.
use super::*;

impl Core {
    /// A FILE PIECE to put, as `(id hex, frames)`: the `piece` contract at its address, its state
    /// `LIVE ‖ burn hash ‖ piece`.
    pub fn frames_piece(
        &mut self,
        p: &craftworks_files::Piece,
        burn: &[u8; 32],
    ) -> Result<(String, Vec<Vec<u8>>), String> {
        let s = self.stream();
        let state = [&[2u8][..], burn, &p.state].concat();
        let c = wire::block::block_contract(&self.piece_code, &p.address);
        let name = c.key().id().encode();
        Ok((
            name,
            wire::frame_put(c, freenet_stdlib::prelude::WrappedState::new(state), s)?,
        ))
    }

    /// BURN the piece at `address`: its `piece` contract given `BURNED ‖ sha-256(secret) ‖ secret` (it takes it only
    /// if that is the burn hash its first write named). `(id hex, frames)`.
    pub fn frames_burn(
        &mut self,
        address: &[u8; 32],
        secret: &[u8; 32],
    ) -> Result<(String, Vec<Vec<u8>>), String> {
        use sha2::Digest;
        let s = self.stream();
        let state = [&[3u8][..], sha2::Sha256::digest(secret).as_slice(), secret].concat();
        let c = wire::block::block_contract(&self.piece_code, address);
        let name = c.key().id().encode();
        Ok((
            name,
            wire::frame_put(c, freenet_stdlib::prelude::WrappedState::new(state), s)?,
        ))
    }

    /// KEEP a file piece: the state it is stored as (a GET's answer, whole) put again at `address`, its `piece`
    /// contract. `(id hex, frames)`.
    pub fn frames_keep_piece(
        &mut self,
        address: &[u8; 32],
        state: &[u8],
    ) -> Result<(String, Vec<Vec<u8>>), String> {
        let s = self.stream();
        let c = wire::block::block_contract(&self.piece_code, address);
        let name = c.key().id().encode();
        Ok((
            name,
            wire::frame_put(
                c,
                freenet_stdlib::prelude::WrappedState::new(state.to_vec()),
                s,
            )?,
        ))
    }

    /// The contract id (bytes) where a file piece at `address` is fetched: its `piece` contract's.
    pub fn piece_id(&self, address: &[u8; 32]) -> [u8; 32] {
        wire::block::contract_for(&self.piece_code, address)
    }

    pub fn set_piece_code(&mut self, code: &[u8]) {
        self.piece_code = code.to_vec();
    }
}
