//! THE CODE HASHES this build carries for the contracts it names only by hash (idlog, devices): computed here from the
//! same `contracts/*.wasm` (`codes.rs`), so the code itself is not carried — 12-10: the two were 254,908 B of
//! identity.wasm, then 1,539 B under a package's 36 data pieces. `code_hash` is blake3 (`contract_keys::code_hash`);
//! a test pins the two equal.
//!
//! THE CODES IT DOES CARRY (bag, tail, sealed, piece, block) are carried DEFLATED, the same files' bytes (12-20: the
//! five were 469,132 B of identity.wasm; deflated, about 209 KB) — `codes.rs` inflates each once, on first use, and a
//! test pins the inflated bytes equal to the files.
use std::{env, fs, path::Path};

fn main() {
    let out = Path::new(&env::var("OUT_DIR").unwrap()).join("code_hashes.rs");
    let mut src = String::new();
    for (name, file) in [
        ("IDLOG_HASH", "idlog.wasm"),
        ("DEVICES_HASH", "devices.wasm"),
    ] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../contracts")
            .join(file);
        println!("cargo:rerun-if-changed={}", path.display());
        let code = fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
        src += &format!(
            "const {name}: [u8; 32] = {:?};\n",
            blake3::hash(&code).as_bytes()
        );
    }
    for file in ["bag", "tail", "sealed", "piece", "block"] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../contracts")
            .join(format!("{file}.wasm"));
        println!("cargo:rerun-if-changed={}", path.display());
        let code = fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
        // (Its HASH too, computed here: 12-23, a run hashed the four codes again at every `Held::of` — 329 KB of blake3
        // a call, the delegate's biggest cost.)
        src += &format!("const {}_HASH: [u8; 32] = {:?};\n", file.to_uppercase(), blake3::hash(&code).as_bytes());
        let packed = miniz_oxide::deflate::compress_to_vec(&code, 10);
        let out = Path::new(&env::var("OUT_DIR").unwrap()).join(format!("{file}.deflate"));
        fs::write(out, packed).unwrap();
    }
    println!("cargo:rerun-if-changed=build.rs");
    fs::write(out, src).unwrap();
}
