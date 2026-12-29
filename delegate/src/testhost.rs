//! The tests' HOST: the delegate's secrets as a map.
use craftworks_identity::Host;
use std::collections::HashMap;

thread_local! {
    /// What THIS NODE holds of the network's contracts (`Host::node_holds`); none: a node that cannot say.
    pub static NODE: std::cell::RefCell<Option<HashMap<[u8; 32], Vec<u8>>>> = const { std::cell::RefCell::new(None) };
    /// …and a PUT it stored and did not publish (`sim_tests::delivery`), known whatever else it says.
    pub static STORED: std::cell::RefCell<HashMap<[u8; 32], Vec<u8>>> = std::cell::RefCell::new(HashMap::new());
}
#[derive(Default, Clone)]
pub struct Map(pub HashMap<Vec<u8>, Vec<u8>>);
impl Host for Map {
    fn get_secret(&self, key: &[u8]) -> Option<Vec<u8>> {
        self.0.get(key).cloned()
    }
    fn set_secret(&mut self, key: &[u8], value: &[u8]) -> bool {
        self.0.insert(key.to_vec(), value.to_vec());
        true
    }
    fn node_holds(&self, id: &[u8; 32]) -> Option<Option<Vec<u8>>> {
        if let Some(st) = STORED.with(|s| s.borrow().get(id).cloned()) {
            return Some(Some(st));
        }
        NODE.with(|n| n.borrow().as_ref().map(|n| n.get(id).cloned()))
    }
}

/// Every step upkeep RECORDED (`upkeep::followed`, the one record), for every member: `step: why`.
pub fn said(m: &Map) -> Vec<String> {
    m.0.iter()
        .filter(|(k, _)| k.starts_with(craftworks_identity::UPKEEP_DECIDED))
        .filter_map(|(_, v)| bincode::deserialize::<Vec<craftworks_identity::Decided>>(v).ok())
        .flatten()
        .map(|d| format!("{}: {}", d.step, d.why))
        .collect()
}
