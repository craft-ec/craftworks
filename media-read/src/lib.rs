// READS a Craftworks file for a published site: the `files` crate, with a plain door (no wasm-bindgen: one small file).
use craftworks_files as f;
static mut OUT: Vec<u8> = Vec::new();
static mut DEC: Vec<Option<f::Decoder>> = Vec::new();
fn out(v: Vec<u8>) -> i32 {
    unsafe {
        let n = v.len() as i32;
        OUT = v;
        n
    }
}
unsafe fn s<'a>(p: *const u8, n: usize) -> &'a [u8] {
    core::slice::from_raw_parts(p, n)
}
unsafe fn b(p: *const u8) -> [u8; 32] {
    s(p, 32).try_into().unwrap()
}
#[no_mangle]
pub extern "C" fn alloc(n: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(n.max(1));
    let p = v.as_mut_ptr();
    core::mem::forget(v);
    p
}
#[no_mangle]
pub unsafe extern "C" fn dealloc(p: *mut u8, n: usize) {
    drop(Vec::from_raw_parts(p, 0, n.max(1)))
}
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn result() -> *const u8 {
    OUT.as_ptr()
}
fn id(code: [u8; 32], at: [u8; 32]) -> i32 {
    let mut h = blake3::Hasher::new();
    h.update(&code).update(&at);
    out(h.finalize().as_bytes().to_vec())
}
// The contract holding an index piece (by its hash), or fragment j of generation g.
#[no_mangle]
pub unsafe extern "C" fn at_hash(code: *const u8, key: *const u8, hash: *const u8) -> i32 {
    id(b(code), f::hashed_address(&b(key), &b(hash)))
}
#[no_mangle]
pub unsafe extern "C" fn at_frag(code: *const u8, key: *const u8, g: u32, j: u32) -> i32 {
    id(b(code), f::fragment_address(&b(key), g as u64, j as u8))
}
// depth(1) ‖ size(8, LE) ‖ chunk(4, LE) ‖ hashes
#[no_mangle]
pub unsafe extern "C" fn root(key: *const u8, hash: *const u8, p: *const u8, n: usize) -> i32 {
    match f::Root::open(&b(key), &b(hash), s(p, n)) {
        Ok(r) => {
            let mut v = vec![r.depth];
            v.extend(r.plan.size.to_le_bytes());
            v.extend((r.plan.chunk as u32).to_le_bytes());
            r.children.iter().for_each(|c| v.extend(c));
            out(v)
        }
        Err(_) => -1,
    }
}
#[no_mangle]
pub unsafe extern "C" fn inner(key: *const u8, hash: *const u8, p: *const u8, n: usize) -> i32 {
    match f::open_inner(&b(key), &b(hash), s(p, n)) {
        Ok(v) => out(v.concat()),
        Err(_) => -1,
    }
}
// Per generation: count(1) ‖ (j(1) ‖ hash(32))*
#[no_mangle]
pub unsafe extern "C" fn leaf(
    key: *const u8,
    size: f64,
    no: u32,
    hash: *const u8,
    p: *const u8,
    n: usize,
) -> i32 {
    match f::open_leaf(
        &b(key),
        &f::Plan::of(size as u64),
        no as u64,
        &b(hash),
        s(p, n),
    ) {
        Ok(gs) => {
            let mut v = vec![];
            for g in gs {
                v.push(g.len() as u8);
                for (j, h) in g {
                    v.push(j);
                    v.extend(h)
                }
            }
            out(v)
        }
        Err(_) => -1,
    }
}
#[allow(static_mut_refs)]
#[no_mangle]
pub unsafe extern "C" fn dec_new(
    key: *const u8,
    size: f64,
    g: u32,
    p: *const u8,
    n: usize,
) -> usize {
    let listed = s(p, n)
        .chunks(33)
        .map(|e| (e[0], e[1..].try_into().unwrap()))
        .collect();
    DEC.push(Some(f::Decoder::new(
        &b(key),
        &f::Plan::of(size as u64),
        g as u64,
        listed,
    )));
    DEC.len() - 1
}
#[allow(static_mut_refs)]
#[no_mangle]
pub unsafe extern "C" fn dec_add(d: usize, j: u32, p: *const u8, n: usize) -> i32 {
    let x = DEC[d].as_mut().unwrap();
    let _ = x.add(j as u8, s(p, n));
    x.done() as i32
}
#[allow(static_mut_refs)]
#[no_mangle]
pub unsafe extern "C" fn dec_plain(d: usize) -> i32 {
    match DEC[d].as_ref().unwrap().plain() {
        Ok(v) => out(v),
        Err(_) => -1,
    }
}
#[allow(static_mut_refs)]
#[no_mangle]
pub unsafe extern "C" fn dec_free(d: usize) {
    DEC[d] = None
}
// ONE CHUNK alone (i of the file), from its own piece.
#[no_mangle]
pub unsafe extern "C" fn chunk(
    key: *const u8,
    size: f64,
    l: *const u8,
    ln: usize,
    i: u32,
    p: *const u8,
    n: usize,
) -> i32 {
    let listed: f::Listed = s(l, ln)
        .chunks(33)
        .map(|e| (e[0], e[1..].try_into().unwrap()))
        .collect();
    match f::read_chunk(
        &b(key),
        &f::Plan::of(size as u64),
        &listed,
        i as u64,
        s(p, n),
    ) {
        Ok(v) => out(v),
        Err(_) => -1,
    }
}
