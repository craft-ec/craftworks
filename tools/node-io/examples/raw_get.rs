//! A RAW GET of contract ids (hex) on each node, as a client of that node: raw_get <ws>... -- <id hex>...
use anyhow::Result;
#[tokio::main]
async fn main() -> Result<()> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let i = a.iter().position(|x| x == "--").expect("--");
    for id in &a[i + 1..] {
        let b: [u8; 32] = hex::decode(id)?.try_into().map_err(|_| anyhow::anyhow!("32 bytes"))?;
        for ws in &a[..i] {
            let t = std::time::Instant::now();
            let said = match node_io::get(ws, b).await {
                Ok(Some(s)) => format!("FOUND {} B (first byte {})", s.len(), s.first().copied().unwrap_or(0)),
                Ok(None) => "NOT FOUND".into(),
                Err(e) => format!("ERR {e}"),
            };
            let port = ws.split(':').nth(2).and_then(|p| p.get(..5)).unwrap_or(ws);
            println!("{} {port} {said} {} ms", &id[..12], t.elapsed().as_millis());
        }
    }
    Ok(())
}
