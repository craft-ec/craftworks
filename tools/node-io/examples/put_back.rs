//! PUT BACK what a node lost, from a COPY of its folder: code, parameters and state exactly as the copy has them.
//!   put_back <database copy> <contracts folder> <ids file> <ws> [--put]
//! The ids file: one item a line, its first word the id in hex (at least 16 characters; the rest of the line is ignored).
//! Without `--put` it only asks. It writes an item ONLY when the node says itself that nobody has it (its explicit
//! NotFound); one that is there is compared and left alone, one without an answer is left alone and listed.
//! The database is opened read only. Only the first 16 characters of an id are printed, never contents.
use anyhow::{ensure, Context, Result};
use craftec_tail_contract as tail;
use craftworks_bag_contract as bag;
use craftworks_idlog_contract as idlog;
use futures::StreamExt;
use redb::{ReadableDatabase, TableDefinition};
use std::time::Instant;
type Rows = TableDefinition<'static, &'static [u8], &'static [u8]>;
const STATE: Rows = TableDefinition::new("state");
const PARAMS: Rows = TableDefinition::new("contract_params");
const INDEX: Rows = TableDefinition::new("contract_index");

struct Item {
    id: [u8; 32],
    code: Vec<u8>,
    params: Vec<u8>,
    state: Vec<u8>,
}

/// What kind it is, by its CONTRACT (a sealed block may hold any bytes), and whether the contract would take it.
fn kind(i: &Item, contracts: &Contracts) -> Result<&'static str> {
    let h = *blake3::hash(&i.code).as_bytes();
    let (name, good) = if h == contracts.tail {
        ("table head", tail::read(&i.params, &i.state).is_some_and(|(_, t)| t.is_some()))
    } else if h == contracts.bag {
        ("list", bag::read(&i.params, &i.state).is_some())
    } else if h == contracts.idlog {
        let did: [u8; 32] = i.params.as_slice().try_into().context("a key log's parameters")?;
        ("key log", idlog::Log::parse(&i.state).is_some_and(|l| l.verify(&did)))
    } else if h == contracts.sealed {
        ("sealed block", i.params.len() == 32 && i.state.len() >= 42)
    } else {
        ("other", !i.state.is_empty())
    };
    ensure!(good, "the copy's state is not a valid {name}");
    Ok(name)
}
struct Contracts {
    tail: [u8; 32],
    bag: [u8; 32],
    idlog: [u8; 32],
    sealed: [u8; 32],
}

/// How the state that is there differs from the copy's, in the contract's own order.
fn compare(name: &str, i: &Item, there: &[u8]) -> String {
    if there == i.state {
        return "THERE, the same".into();
    }
    let word = |mine: u64, theirs: u64| match theirs.cmp(&mine) {
        std::cmp::Ordering::Greater => "newer than the copy",
        std::cmp::Ordering::Less => "OLDER than the copy",
        std::cmp::Ordering::Equal => "as new as the copy",
    };
    let (mine, theirs) = match name {
        "table head" => {
            let seq = |s: &[u8]| tail::read(&i.params, s).and_then(|(_, t)| t).map_or(0, |t| t.seq());
            (seq(&i.state), seq(there))
        }
        "key log" => {
            let n = |s: &[u8]| idlog::Log::parse(s).map_or(0, |l| l.events.len() as u64);
            (n(&i.state), n(there))
        }
        "list" => {
            let (a, b) = (bag::read(&i.params, &i.state).unwrap_or_default(), bag::read(&i.params, there).unwrap_or_default());
            let lacks = a.iter().filter(|x| !b.contains(x)).count();
            return format!("THERE, differs: {} entries, the copy has {}, {lacks} of them not there", b.len(), a.len());
        }
        _ => return "THERE, differs (this kind never changes: the one there stays)".into(),
    };
    format!("THERE, differs: {} (its number {theirs}, the copy's {mine})", word(mine, theirs))
}

#[tokio::main]
async fn main() -> Result<()> {
    let mut a: Vec<String> = std::env::args().skip(1).collect();
    let put = a.iter().any(|x| x == "--put");
    a.retain(|x| x != "--put");
    ensure!(a.len() == 4, "put_back <database copy> <contracts folder> <ids file> <ws> [--put]");
    let (folder, ws) = (&a[1], &a[3]);
    let contracts = Contracts {
        tail: *blake3::hash(include_bytes!("../../../contracts/tail.wasm")).as_bytes(),
        bag: *blake3::hash(include_bytes!("../../../contracts/bag.wasm")).as_bytes(),
        idlog: *blake3::hash(include_bytes!("../../../contracts/idlog.wasm")).as_bytes(),
        sealed: *blake3::hash(include_bytes!("../../../contracts/sealed.wasm")).as_bytes(),
    };
    let wanted: Vec<String> = std::fs::read_to_string(&a[2])?.lines().filter_map(|l| l.split_whitespace().next()).map(|w| w.chars().take(64).collect()).collect();
    ensure!(!wanted.is_empty() && wanted.iter().all(|w| w.len() >= 16 && w.chars().all(|c| c.is_ascii_hexdigit())), "an id has at least 16 hex characters");
    let db = redb::ReadOnlyDatabase::open(&a[0]).context("opening the copy read only")?;
    let r = db.begin_read()?;
    let (states, params, index) = (r.open_table(STATE)?, r.open_table(PARAMS)?, r.open_table(INDEX)?);
    let mut codes = std::collections::HashMap::<[u8; 32], Vec<u8>>::new();
    let (mut items, mut unusable) = (Vec::new(), 0);
    for w in &wanted {
        let read = (|| -> Result<(Item, &'static str)> {
            // (The id from its first characters: the rows are in the order of their ids, so its row is the next one.)
            let mut from = hex::decode(&w[..w.len() / 2 * 2])?;
            from.resize(32, 0);
            let (k, s) = states.range(from.as_slice()..)?.next().context("not in the copy")??;
            let id: [u8; 32] = k.value().try_into().context("a row's key")?;
            ensure!(hex::encode(id).starts_with(w.as_str()), "not in the copy");
            let params = params.get(&id[..])?.context("no parameters in the copy")?.value().to_vec();
            let hash: [u8; 32] = index.get(&id[..])?.context("no contract named in the copy")?.value().try_into().context("a contract's hash")?;
            if !codes.contains_key(&hash) {
                // (The node's file: a version and the hash, 40 bytes, then the code.)
                let f = std::fs::read(format!("{folder}/{}.wasm", bs58::encode(hash).into_string())).context("the contract's file")?;
                let code = f.get(40..).unwrap_or_default().to_vec();
                ensure!(*blake3::hash(&code).as_bytes() == hash, "the contract's file is not the code it is named by");
                codes.insert(hash, code);
            }
            let item = Item { id, code: codes[&hash].clone(), params, state: s.value().to_vec() };
            let mut h = blake3::Hasher::new();
            h.update(&hash);
            h.update(&item.params);
            ensure!(*h.finalize().as_bytes() == id, "the id does not follow from the code and parameters");
            let name = kind(&item, &contracts)?;
            Ok((item, name))
        })();
        match read {
            Ok(i) => items.push(i),
            Err(e) => { unusable += 1; println!("{} CAN'T USE: {e:#}", &w[..16]); }
        }
    }
    println!("{} items read from the copy, {unusable} can't be used; {}", items.len(), if put { "PUTTING BACK what is on no node" } else { "ONLY ASKING, nothing is written" });
    let said: Vec<(&'static str, &'static str)> = futures::stream::iter(&items).map(|(i, name)| async move {
        let t = Instant::now();
        let (what, line) = match node_io::get_said(ws, i.id).await {
            Err(e) => ("no answer", format!("NO ANSWER ({e:#}), left alone")),
            Ok(Ok(there)) => (if there == i.state { "there, the same" } else { "there, differs" }, compare(name, i, &there)),
            Ok(Err(Some(wire::GetFail::NotFound))) if !put => ("on no node", "ON NO NODE, would be put back".into()),
            Ok(Err(Some(wire::GetFail::NotFound))) => match node_io::put(ws, node_io::container(&i.code, i.params.clone()), i.state.clone()).await {
                Ok((s, _)) if s == "ACCEPTED" => match node_io::get(ws, i.id).await {
                    Ok(Some(s)) if s == i.state => ("PUT BACK", "PUT BACK, reads back the same".into()),
                    Ok(Some(s)) => ("put back, then differs", format!("PUT, then {}", compare(name, i, &s))),
                    _ => ("put, not read back", "PUT, but NOT READ BACK".into()),
                },
                Ok((s, _)) => ("not accepted", format!("NOT ACCEPTED: {s:.160}")),
                Err(e) => ("not accepted", format!("NOT ACCEPTED: {e:#}")),
            },
            Ok(Err(why)) => ("no answer", format!("NO CLEAR ANSWER ({:.120}), left alone", format!("{why:?}"))),
        };
        println!("{} {name}, {} bytes: {line} ({} ms)", hex::encode(&i.id[..8]), i.state.len(), t.elapsed().as_millis());
        (*name, what)
    }).buffer_unordered(4).collect().await;
    let mut n = std::collections::BTreeMap::new();
    for s in said { *n.entry(s).or_insert(0) += 1; }
    println!("RESULT");
    for ((name, what), c) in n { println!("  {name}: {what} {c}"); }
    Ok(())
}
