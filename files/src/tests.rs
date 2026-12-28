use super::*;

fn bytes(n: usize, seed: u8) -> Vec<u8> {
    let mut x = seed as u32 ^ 0x9E37;
    (0..n)
        .map(|_| {
            x = x.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            (x >> 16) as u8
        })
        .collect()
}
fn content(b: &[u8]) -> [u8; 32] {
    *blake3::hash(b).as_bytes()
}
/// A whole file coded: its plan, key, every generation's fragments, the index pieces and the root's hash.
struct Up {
    plan: Plan,
    key: [u8; 32],
    frags: Vec<Vec<(u8, Piece)>>,
    index: Vec<Piece>,
    root: [u8; 32],
}
fn upload(file: &[u8], salt: Option<&[u8; 32]>) -> Up {
    let plan = Plan::of(file.len() as u64);
    let key = content_key(&content(file), salt);
    let frags: Vec<_> = (0..plan.gens)
        .map(|g| {
            let (a, b) = plan.range(g);
            encode(&key, &plan, g, &file[a as usize..b as usize], EXTRA)
        })
        .collect();
    let stored: Vec<Listed> = frags
        .iter()
        .map(|f| f.iter().map(|(j, p)| (*j, p.hash())).collect())
        .collect();
    let (index, root) = index_hashed(&key, &plan, &stored);
    Up {
        plan,
        key,
        frags,
        index,
        root,
    }
}
/// Read it back as a reader holds only the reference: the root, the leaf, then fragments `pick(g)` per generation.
fn download(u: &Up, pick: impl Fn(u64, usize) -> Vec<usize>) -> Result<Vec<u8>, Error> {
    let at = |addr: [u8; 32]| {
        u.index
            .iter()
            .find(|p| p.address == addr)
            .unwrap()
            .state
            .clone()
    };
    let root = Root::open(&u.key, &u.root, &at(hashed_address(&u.key, &u.root)))?;
    assert_eq!(root.depth, 0);
    let mut out = Vec::new();
    for g in 0..root.plan.gens {
        let leaf = Root::leaf_of(g);
        let listed = open_leaf(
            &u.key,
            &root.plan,
            leaf,
            &root.children[leaf as usize],
            &at(hashed_address(&u.key, &root.children[leaf as usize])),
        )?;
        let l = listed[(g % GENS_PER_LEAF as u64) as usize].clone();
        let mut d = Decoder::new(&u.key, &root.plan, g, l);
        for i in pick(g, u.frags[g as usize].len()) {
            let (j, p) = &u.frags[g as usize][i];
            match d.add(*j, &p.state) {
                Ok(()) | Err(Error::Redundant) => {}
                Err(e) => return Err(e),
            }
            if d.done() {
                break;
            }
        }
        out.extend(d.plain()?);
    }
    Ok(out)
}

#[test]
fn chunks_adapt_so_a_file_codes_about_sixteen() {
    assert_eq!(Plan::of(100 * 1024).chunk, MIN_CHUNK);
    let p = Plan::of(2 * 1024 * 1024);
    assert_eq!((p.chunk, p.chunks, p.gens), (128 * 1024, 16, 1));
    let big = Plan::of(10 * 1024 * 1024 * 1024);
    assert_eq!(big.chunk, MAX_CHUNK);
    assert_eq!(big.gens, 10 * 1024 * 4 / GEN as u64);
}

#[test]
fn a_file_reads_back_from_its_first_sixteen_fragments_with_no_decoding() {
    let file = bytes(5 * 1024 * 1024 + 777, 1);
    let u = upload(&file, None);
    assert_eq!(download(&u, |_, n| (0..n).collect()).unwrap(), file);
}

#[test]
fn any_sixteen_of_twenty_four_rebuild_a_generation() {
    let file = bytes(3 * 1024 * 1024, 2);
    let u = upload(&file, None);
    // Only coded fragments first, then data ones — the worst order; and every chunk except a few lost.
    for lost in [
        vec![0, 1, 2, 3, 4, 5, 6, 7],
        vec![8, 9, 10, 11, 12, 13, 14, 15],
        vec![0, 3, 5, 9, 11, 14, 15, 2],
    ] {
        let got = download(&u, |_, n| {
            (0..n).rev().filter(|i| !lost.contains(i)).collect()
        })
        .unwrap();
        assert_eq!(got, file, "lost {lost:?}");
    }
    // Fifteen are not enough.
    let d = download(&u, |_, _| (0..15).collect());
    assert!(d.is_err());
}

#[test]
fn a_minted_fragment_replaces_one_that_was_never_stored() {
    let file = bytes(1024 * 1024, 3);
    let plan = Plan::of(file.len() as u64);
    let key = content_key(&content(&file), None);
    let sent = encode(&key, &plan, 0, &file, EXTRA);
    let extra = mint(&key, &plan, 0, &file, 30);
    // Stored: every fragment but three data ones, plus the minted one.
    let mut stored: Vec<(u8, Piece)> = sent
        .into_iter()
        .filter(|(j, _)| ![1, 4, 9].contains(j))
        .collect();
    stored.push((30, extra));
    let listed: Listed = stored.iter().map(|(j, p)| (*j, p.hash())).collect();
    let mut d = Decoder::new(&key, &plan, 0, listed);
    for (j, p) in stored.iter().rev() {
        let _ = d.add(*j, &p.state);
    }
    assert_eq!(d.plain().unwrap(), file);
}

#[test]
fn a_forged_fragment_or_index_is_refused() {
    let file = bytes(600 * 1024, 4);
    let u = upload(&file, None);
    let root_state = &u.index.last().unwrap().state;
    let mut bad = root_state.clone();
    *bad.last_mut().unwrap() ^= 1;
    assert_eq!(
        Root::open(&u.key, &u.root, &bad).unwrap_err(),
        Error::Forged
    );
    assert_eq!(
        Root::open(&[9; 32], &u.root, root_state).unwrap_err(),
        Error::Forged,
        "another key opens nothing"
    );
    // A fragment with a flipped byte: not what the index lists.
    let listed: Listed = u.frags[0].iter().map(|(j, p)| (*j, p.hash())).collect();
    let mut d = Decoder::new(&u.key, &u.plan, 0, listed);
    let mut f = u.frags[0][0].1.state.clone();
    f[100] ^= 0xFF;
    assert_eq!(d.add(0, &f).unwrap_err(), Error::Forged);
    // A genuine one twice: the second adds nothing.
    d.add(0, &u.frags[0][0].1.state).unwrap();
    assert_eq!(
        d.add(0, &u.frags[0][0].1.state).unwrap_err(),
        Error::Redundant
    );
}

#[test]
fn a_seek_reads_one_chunk_alone() {
    let file = bytes(8 * 1024 * 1024 + 5, 5);
    let u = upload(&file, None);
    let i = 21u64; // generation 1, chunk 5
    let g = (i / GEN as u64) as usize;
    let listed: Listed = u.frags[g].iter().map(|(j, p)| (*j, p.hash())).collect();
    let state = &u.frags[g][(i % GEN as u64) as usize].1.state;
    let got = read_chunk(&u.key, &u.plan, &listed, i, state).unwrap();
    let from = i as usize * u.plan.chunk;
    assert_eq!(got, file[from..from + u.plan.chunk]);
}

#[test]
fn the_same_content_in_the_same_space_is_the_same_file_and_another_space_s_is_not() {
    let file = bytes(700 * 1024, 6);
    let salt_a = [1u8; 32];
    let (a1, a2, b) = (
        upload(&file, Some(&salt_a)),
        upload(&file, Some(&salt_a)),
        upload(&file, Some(&[2; 32])),
    );
    assert_eq!(a1.key, a2.key);
    assert_eq!(
        a1.root, a2.root,
        "a resumed or repeated upload makes the very same file"
    );
    assert_eq!(a1.frags[0][3].1, a2.frags[0][3].1);
    assert_ne!(
        a1.key, b.key,
        "nobody outside a space can test whether a file is in it"
    );
    assert_ne!(
        a1.key,
        upload(&file, None).key,
        "a public file is keyed by its content alone"
    );
    assert_eq!(
        upload(&file, None).key,
        upload(&file, None).key,
        "public files dedup network-wide"
    );
}

#[test]
fn a_last_generation_of_a_few_chunks_codes_too() {
    let file = bytes(17 * MIN_CHUNK * 17 + 3, 7); // chunks not a multiple of 16
    let u = upload(&file, None);
    let last = u.plan.gens - 1;
    assert!(u.plan.k(last) < GEN);
    let k = u.plan.k(last);
    // Last generation: drop its data fragments, decode from coded ones only.
    let got = download(&u, |g, n| {
        if g == last {
            (k..n).collect()
        } else {
            (0..n).collect()
        }
    })
    .unwrap();
    assert_eq!(got, file);
}

#[test]
fn a_huge_file_s_index_grows_an_inner_level() {
    // No bytes needed to test the tree: a plan with more leaves than the root lists.
    let key = [3u8; 32];
    let gens = (GENS_PER_LEAF * (FANOUT + 5)) as u64;
    let plan = Plan {
        size: gens * (GEN * MAX_CHUNK) as u64,
        chunk: MAX_CHUNK,
        chunks: gens * GEN as u64,
        gens,
    };
    let stored: Vec<Listed> = (0..gens)
        .map(|g| vec![(0u8, *blake3::hash(&g.to_be_bytes()).as_bytes())])
        .collect();
    let (pieces, root_hash) = index_hashed(&key, &plan, &stored);
    let at = |a: [u8; 32]| {
        pieces
            .iter()
            .find(|p| p.address == a)
            .unwrap()
            .state
            .clone()
    };
    let root = Root::open(&key, &root_hash, &at(hashed_address(&key, &root_hash))).unwrap();
    assert_eq!(root.depth, 1);
    // EVERY index piece below the root (`Root::index_pieces`): each one `index_hashed` stored, the root aside.
    assert_eq!(root.index_pieces().len(), pieces.len() - 1);
    let leaves = gens.div_ceil(GENS_PER_LEAF as u64);
    assert_eq!(root.index_pieces().iter().filter(|(l, _)| *l == 1).count() as u64, leaves.div_ceil(FANOUT as u64));
    // A piece's place in its parent (`Root::parent`, `gen_slot`), the page's walk and the node's.
    assert_eq!(Root::parent(0, FANOUT as u64 + 3), ((1, 1), 3));
    assert_eq!(Root::gen_slot(GENS_PER_LEAF as u64 + 5), 5);
    // The last generation, through the inner level down to its leaf.
    let g = gens - 1;
    let leaf = Root::leaf_of(g);
    let path = root.path(leaf);
    assert_eq!(path, vec![(1, leaf / FANOUT as u64), (0, leaf)]);
    let inner_hash = root.children[path[0].1 as usize];
    let inner = open_inner(&key, &inner_hash, &at(hashed_address(&key, &inner_hash)))
    .unwrap();
    let leaf_hash = inner[(leaf % FANOUT as u64) as usize];
    let listed = open_leaf(
        &key,
        &plan,
        leaf,
        &leaf_hash,
        &at(hashed_address(&key, &leaf_hash)),
    )
    .unwrap();
    assert_eq!(
        listed[(g % GENS_PER_LEAF as u64) as usize],
        stored[g as usize]
    );
    // Every piece fits a sealed contract.
    assert!(
        pieces.iter().all(|p| p.state.len() <= 256 * 1024 + 1024),
        "{}",
        pieces.iter().map(|p| p.state.len()).max().unwrap()
    );
}

#[test]
fn every_fragment_fits_a_sealed_contract() {
    let u = upload(&bytes(64 * 1024 * 1024 + 1, 8), None);
    let max = u
        .frags
        .iter()
        .flatten()
        .map(|(_, p)| p.state.len())
        .max()
        .unwrap();
    assert!(max <= 256 * 1024 + 1024, "{max}");
}

#[test]
fn two_uploads_of_one_file_that_stored_different_fragments_never_share_an_index_address() {
    let file = bytes(300_000, 7);
    let u = upload(&file, None);
    // A second upload of the same file: one fragment fewer stored in generation 0 (the network refused it then).
    let mut stored: Vec<Listed> = u
        .frags
        .iter()
        .map(|f| f.iter().map(|(j, p)| (*j, p.hash())).collect())
        .collect();
    stored[0].pop();
    // By hash: each upload's pieces at their own addresses, and each opens from its own reference.
    let (a, a_root) = index_hashed(
        &u.key,
        &u.plan,
        &u.frags
            .iter()
            .map(|f| f.iter().map(|(j, p)| (*j, p.hash())).collect())
            .collect::<Vec<_>>(),
    );
    let (b, b_root) = index_hashed(&u.key, &u.plan, &stored);
    assert_ne!(a_root, b_root);
    assert_eq!(a.last().unwrap().address, hashed_address(&u.key, &a_root));
    assert_eq!(b.last().unwrap().address, hashed_address(&u.key, &b_root));
    let addrs = |ps: &[Piece]| {
        ps.iter()
            .map(|p| p.address)
            .collect::<std::collections::HashSet<_>>()
    };
    assert!(
        addrs(&a).is_disjoint(&addrs(&b)),
        "the leaves differ, so every piece differs"
    );
    for (ps, root) in [(&a, a_root), (&b, b_root)] {
        let r = Root::open(&u.key, &root, &ps.last().unwrap().state).unwrap();
        let leaf = ps
            .iter()
            .find(|p| p.address == hashed_address(&u.key, &r.children[0]))
            .unwrap();
        let listed = open_leaf(&u.key, &u.plan, 0, &r.children[0], &leaf.state).unwrap();
        assert_eq!(
            listed[0].len(),
            if root == b_root {
                stored[0].len()
            } else {
                stored[0].len() + 1
            }
        );
    }
    // The same stored set indexes the same way twice (deterministic: a resumed upload writes the same pieces).
    assert_eq!(index_hashed(&u.key, &u.plan, &stored).1, b_root);
}

#[test]
fn a_fragment_made_again_is_the_one_stored() {
    // `keep` repairs a generation by making its missing fragments again: each must be the very piece stored (address,
    // bytes, hash), or the repair would occupy its address with one the index rejects.
    let file = bytes(3 * 16 * 64 * 1024 + 12_345, 9);
    let plan = Plan::of(file.len() as u64);
    let key = content_key(&content(&file), None);
    for g in 0..plan.gens as u64 {
        let (a, b) = plan.range(g);
        let plain = &file[a as usize..b as usize];
        for (j, p) in encode(&key, &plan, g, plain, EXTRA) {
            let again = mint(&key, &plan, g, plain, j);
            assert_eq!((again.address, again.state.clone(), again.hash()), (p.address, p.state.clone(), p.hash()), "generation {g}, fragment {j}");
        }
    }
}

/// A generation's READ in rounds (`Decoder::missing` / `none` / `not_there`, page and node): what has not come back is
/// asked again; one that came back empty is made again once it decodes — one still in flight never is.
#[test]
fn a_reads_rounds_ask_again_only_what_did_not_come_back() {
    let u = upload(&vec![7u8; 300_000], None);
    let at = |addr: [u8; 32]| u.index.iter().find(|p| p.address == addr).unwrap().state.clone();
    let root = Root::open(&u.key, &u.root, &at(hashed_address(&u.key, &u.root))).unwrap();
    let leaf = &root.children[0];
    let listed = open_leaf(&u.key, &root.plan, 0, leaf, &at(hashed_address(&u.key, leaf))).unwrap()[0].clone();
    let mut d = Decoder::new(&u.key, &root.plan, 0, listed.clone());
    assert_eq!(d.missing().len(), listed.len(), "round one asks every listed fragment");
    let frags = &u.frags[0];
    // Fragment 0 not there, the next k arrive; the rest still in flight when it decodes.
    d.none(frags[0].0);
    for (j, p) in frags.iter().skip(1).take(d.k()) {
        d.add(*j, &p.state).unwrap();
    }
    assert!(d.done());
    assert_eq!(d.not_there(), vec![frags[0].0], "only the one that came back empty is made again");
    assert!(d.missing().contains(&frags[0].0) && !d.missing().contains(&frags[1].0));
    // An empty answer then a real one: there after all.
    let mut e = Decoder::new(&u.key, &root.plan, 0, listed);
    e.none(frags[0].0);
    e.add(frags[0].0, &frags[0].1.state).unwrap();
    assert!(e.not_there().is_empty());
}

/// A generation's STORE, rateless (`store_next`, page and node): one not stored is replaced by the next `j`, never
/// waited on; done at k + EXTRA, or with k once MAX_LISTED were tried; failed below k.
#[test]
fn a_store_replaces_what_was_not_stored() {
    let plan = Plan::of(4 * 1024 * 1024);
    let k = plan.k(0);
    let want = k + EXTRA;
    assert_eq!(store_next(&plan, 0, want, want, 0), StoreNext::Done);
    assert_eq!(store_next(&plan, 0, want - 2, want, 2), StoreNext::Wait, "enough out to reach it");
    assert_eq!(store_next(&plan, 0, want - 1, want, 0), StoreNext::Mint(want as u8), "one refused: the next j");
    assert_eq!(store_next(&plan, 0, k, MAX_LISTED, 0), StoreNext::Done, "every j tried, k stored");
    assert_eq!(store_next(&plan, 0, k - 1, MAX_LISTED, 1), StoreNext::Wait);
    assert_eq!(store_next(&plan, 0, k - 1, MAX_LISTED, 0), StoreNext::Failed);
}

/// A ROOT's SHAPE is its size's: one that lists another number of pieces, another depth, or a size past the largest is
/// refused before anything is counted from it; a leaf listing nothing for a part too. CONTROL: the same bytes
/// with the shape their size gives.
#[test]
fn a_root_of_another_shape_than_its_size_gives_is_refused() {
    let key = [7; 32];
    let opened = |size: u64, depth: u8, children: usize| {
        let mut b = [MAGIC.as_slice(), &[CODEC], &size.to_be_bytes(), &(Plan::of(size.min(MAX_SIZE)).chunk as u32).to_be_bytes(), &[depth]].concat();
        b.resize(b.len() + 32 * children, 1);
        let p = seal_index_h(&key, b"root", &b);
        Root::open(&key, &p.hash(), &p.state).map(|r| r.plan.size)
    };
    assert_eq!(opened(1 << 20, 0, 1), Ok(1 << 20), "control");
    for (size, depth, children) in [(1 << 20, 0, 0), (1 << 20, 0, 2), (1 << 20, 1, 1), (MAX_SIZE + 1, 0, 1), (u64::MAX, 0, 1)] {
        assert_eq!(opened(size, depth, children), Err(Error::Malformed), "{size} {depth} {children}");
    }
    let plan = Plan::of(1 << 20);
    let leaf = |n: usize| {
        let p = seal_index_h(&key, b"leaf", &[vec![n as u8], vec![0; 33 * n]].concat());
        open_leaf(&key, &plan, 0, &p.hash(), &p.state).map(|l| l[0].len())
    };
    assert_eq!((leaf(1), leaf(0)), (Ok(1), Err(Error::Malformed)));
}

/// A file's content hash joined from its parts is its bytes' own, whatever its size.
#[test]
fn the_parts_hashes_join_to_the_content_hash() {
    const P: usize = 4 * 1024 * 1024;
    for size in [1, 70_000, P - 1, P, P + 1, 2 * P, 3 * P + 5, 5 * P, 7 * P + 123] {
        let b: Vec<u8> = (0..size).map(|i| (i * 31 % 251) as u8).collect();
        let plan = Plan::of(size as u64);
        let parts: Vec<[u8; 32]> = (0..plan.gens).map(|g| plan.range(g)).enumerate().map(|(g, (a, z))| part_hash(&plan, g as u64, &b[a as usize..z as usize])).collect();
        assert_eq!(content_hash(&plan, &parts), Some(*blake3::hash(&b).as_bytes()), "{size} bytes, {} part(s)", plan.gens);
        assert_eq!(content_hash(&plan, &parts[1..]), None, "a part missing");
    }
}
