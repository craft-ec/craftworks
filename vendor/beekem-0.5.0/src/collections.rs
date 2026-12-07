//! The collection types: `BTreeMap`/`BTreeSet` always (craftworks, G2c 3c/3d.8, 12-08: upstream used `HashMap`/
//! `HashSet` under `std` — a process's random hash seed then ordered an operation's predecessor list, and so its bytes
//! and its hash: the same tree, the same step, a different operation in every process. Ordered maps make an operation
//! a function of the tree alone — the seeded simulation replays, and two nodes holding one tree build one operation.)

pub use alloc::collections::{btree_map::Entry, BTreeMap as Map, BTreeSet as Set};
