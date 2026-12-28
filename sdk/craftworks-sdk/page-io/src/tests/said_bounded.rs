//! THE LINES SAID TO THE APP ARE BOUNDED with NO reader (sdk#482; the architect): page-io's list, driven through its
//! own inbound -- 10,000 frames it cannot read, and nothing ever reads the list -- holds the newest
//! `KEEP` and counts the rest; the one read drains it and says how many were dropped.

use super::*;

#[test]
fn ten_thousand_unusable_frames_with_no_reader_stay_bounded() {
    let (_, signer) = wire::delegate_from_code(b"said signer code");
    let mut io = PageIo::new(
        page::server::Server::new(page::Page::unstarted(engine::Params::default(), page::PutPath::Page, Ms(0)), page::server::SignerFacts::default()),
        Artefacts { block_code: b"said block code".to_vec(), register_code: b"said register code".to_vec(), register_params: wire::register_params(&[1u8; 32], wire::HEAD_NAME), signer },
    );
    // Frames the node could send that page-io cannot read (`Incoming::Unusable`): a writer's page owns them.
    for i in 0..10_000u32 {
        io.inbound(&[0xff, 0xfe, (i & 0xff) as u8], Ms(1 + u64::from(i)));
    }
    let kept = io.unusable().len();
    println!("10,000 unusable frames: {kept} kept");
    assert_eq!(kept, page::unusable::KEEP, "page-io's list is not capped at KEEP (or the answers never reached it)");
    let read = io.take_unusable();
    assert!(read[0].starts_with(&format!("{} earlier line(s) dropped", 10_000 - page::unusable::KEEP)), "{:?}", read.first());
    assert!(io.unusable().is_empty(), "the one read did not drain");
}
