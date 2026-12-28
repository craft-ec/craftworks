//! THIS NODE as the account's DEVICE: which of the account's credentials is its own, and where on the account's key log
//! the owner key stands that gave it. What a reader checks a vouch's signature by (`reputation::item`).

pub struct Device {
    pub credential: Vec<u8>,
    pub key_seq: u32,
}

/// The one for this node key (`public`), from the account's credentials as the page holds them (its group's).
pub fn device(public: [u8; 32], creds: &[Vec<u8>], keys: &craftworks_idlog_contract::Log) -> Result<Device, &'static str> {
    for c in creds {
        let Some((_, owner, node, _)) = craftworks_identity::read_credential(c) else { continue };
        if node != public {
            continue;
        }
        if let Some(seq) = keys.events.iter().position(|e| e.key == owner) {
            return Ok(Device { credential: c.clone(), key_seq: seq as u32 });
        }
    }
    Err("no credential of this node on the account's key log")
}
