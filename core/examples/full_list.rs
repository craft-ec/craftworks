//! For tools/release-probes/k140-writers-list.mjs: the entries a list written OVER many times holds. Prints `n` nonces
//! (hex, one a line) that seal `plain` into entries whose first ground form has at least `bits` of work: at 15, n = 1100
//! are what is left of some 8,800 entries written.
//!   cargo run --release --example full_list -- <address hex> <key hex> <epoch> <plain> <n> <bits>
//! `work <address hex> <state hex on stdin>`: the work of each entry a state carries, one a line (k141).
use craftworks_bag_contract::{grind, work};

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let bytes = |s: &str| -> Vec<u8> { (0..s.len() / 2).map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16).expect("hex")).collect() };
    if a[0] == "work" {
        let address = bytes(&a[1]);
        for line in std::io::stdin().lines() {
            for item in craftworks_bag_contract::read(&address, &bytes(line.expect("a line").trim())).expect("a bag state") {
                println!("{}", work(&address, &item));
            }
        }
        return;
    }
    let (address, key) = (craftworks_identity::unhex32(&a[0]).expect("an address"), craftworks_identity::unhex32(&a[1]).expect("a key"));
    let (epoch, n, bits): (u32, usize, u32) = (a[2].parse().expect("an epoch"), a[4].parse().expect("n"), a[5].parse().expect("bits"));
    let seed = blake3::hash(&address);
    let found = (0u64..).map(|i| -> [u8; 12] { blake3::keyed_hash(seed.as_bytes(), &i.to_le_bytes()).as_bytes()[..12].try_into().expect("12 bytes") });
    for nonce in found.filter(|x| work(&address, &grind(&address, &craftworks_identity::bag_seal(&key, epoch, a[3].as_bytes(), *x))) >= bits).take(n) {
        println!("{}", nonce.iter().map(|b| format!("{b:02x}")).collect::<String>());
    }
}
