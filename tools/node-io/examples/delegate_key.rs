//! A delegate wasm's NAME as a release's build history lists it (`<key>:<code hash>`, base58), one line per file:
//!   cargo run --example delegate_key -- <a.wasm>…
fn main() -> anyhow::Result<()> {
    for p in std::env::args().skip(1) {
        let (_, key) = wire::delegate_from_code(&std::fs::read(&p)?);
        println!("{}:{} {p}", key.encode(), key.code_hash().encode());
    }
    Ok(())
}
