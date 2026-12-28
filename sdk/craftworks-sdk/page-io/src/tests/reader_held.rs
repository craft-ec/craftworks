//! A READER WITH ITS OWN NODE'S HeldSigner (sdk#493: a keeper auditing someone else's app). It asks `Held` through
//! that signer and nothing else; on a socket it shares with the person's own page, each page takes only its own answers.

use super::*;
use freenet_stdlib::client_api::{ClientError, ClientRequest, DelegateRequest, HostResponse};
use freenet_stdlib::prelude::{ApplicationMessage, InboundDelegateMsg, OutboundDelegateMsg};

const SIGNER: &[u8] = b"reader held signer code";

fn server() -> page::server::Server {
    page::server::Server::new(page::Page::unstarted(engine::Params::default(), page::PutPath::Wrapper, Ms(0)), page::server::SignerFacts::default())
}

fn reader(held: bool) -> PageIo {
    let (_, key) = wire::delegate_from_code(SIGNER);
    if held {
        PageIo::reader_with_held(server(), b"block code".to_vec(), [5; 32], 3, wire::signer::HeldSigner::of(key))
    } else {
        PageIo::reader(server(), b"block code".to_vec(), [5; 32], 3)
    }
}

fn owner() -> PageIo {
    let (_, signer) = wire::delegate_from_code(SIGNER);
    let mut io = PageIo::new(server(), Artefacts { block_code: b"block code".to_vec(), register_code: b"r".to_vec(), register_params: wire::register_params(&[1u8; 32], wire::HEAD_NAME), signer });
    io.signer_provisioned();
    io
}

/// The signer requests in `frames`, as the node reads them: (request id, is it a `Held`).
fn requests(frames: &[Vec<u8>]) -> Vec<(u32, bool)> {
    let mut out = Vec::new();
    for f in frames {
        let Ok(ClientRequest::DelegateOp(DelegateRequest::ApplicationMessages { inbound, .. })) = bincode::deserialize::<ClientRequest>(f) else { continue };
        for m in inbound {
            if let InboundDelegateMsg::ApplicationMessage(am) = m {
                if let Some((id, req)) = signer_proto::decode_request(&am.payload) {
                    out.push((id, matches!(req, signer_proto::Request::Held { .. })));
                }
            }
        }
    }
    out
}

fn answer(id: u32, a: &signer_proto::Answer) -> Vec<u8> {
    let (_, key) = wire::delegate_from_code(SIGNER);
    bincode::serialize(&Ok::<HostResponse, ClientError>(HostResponse::DelegateResponse {
        key,
        values: vec![OutboundDelegateMsg::ApplicationMessage(ApplicationMessage::new(signer_proto::encode_answer(id, a)))],
    }))
    .expect("encodes")
}

fn ask(io: &mut PageIo, n: u64) {
    for i in 0..n {
        let mut c = [0u8; 32];
        c[..8].copy_from_slice(&(i + 1).to_be_bytes());
        io.server.page.answer(Answer::PutOk(c), Ms(1));
    }
    io.pump();
}

/// The reader asks `Held` through its OWN node's signer, and the answer lands on its page. THE CONTROL: a plain
/// reader frames no signer request at all (its blocks are "not held" and fetched).
#[test]
fn a_reader_with_a_held_signer_asks_held_and_nothing_else() {
    let mut io = reader(true);
    io.server.page.answer(Answer::PutOk([9; 32]), Ms(1));
    io.pump();
    let asked = requests(&io.take_frames());
    assert_eq!(asked.len(), 1, "one Held request: {asked:?}");
    assert!(asked[0].1, "the reader framed a signer request that is not a Held");
    assert!(asked[0].0 >= (1 << 31) | (3 << 23), "the reader's id is not in its own range: {:#x}", asked[0].0);
    assert!(io.inbound(&answer(asked[0].0, &signer_proto::Answer::Held { present: vec![true] }), Ms(2)), "its own Held answer was not taken");
    assert!(io.held.is_empty(), "the answered batch is still mapped");
    let mut plain = reader(false);
    plain.server.page.answer(Answer::PutOk([9; 32]), Ms(1));
    plain.pump();
    assert!(requests(&plain.take_frames()).is_empty(), "THE CONTROL: a plain reader asked a signer");
}

/// ONE SOCKET, TWO PAGES, ONE SIGNER: the person's own page and a keeper's reader never share a `Held` id, and each
/// takes only its own answer. A reader never takes a signing answer. THE CONTROL: each takes its own.
#[test]
fn each_page_on_a_socket_takes_only_its_own_signer_answers() {
    let (mut me, mut keeper) = (owner(), reader(true));
    ask(&mut me, 1);
    ask(&mut keeper, 1);
    let mine = requests(&me.take_frames());
    let theirs = requests(&keeper.take_frames());
    assert_eq!((mine.len(), theirs.len()), (1, 1));
    assert_ne!(mine[0].0, theirs[0].0, "the two pages asked under one id: an answer would reach both");
    let to_me = answer(mine[0].0, &signer_proto::Answer::Held { present: vec![true] });
    let to_keeper = answer(theirs[0].0, &signer_proto::Answer::Held { present: vec![false] });
    assert!(!keeper.inbound(&to_me, Ms(2)), "the reader took the owner page's Held answer");
    assert!(keeper.inbound(&to_keeper, Ms(2)), "THE CONTROL: the reader did not take its own");
    assert!(me.inbound(&to_me, Ms(2)), "THE CONTROL: the owner page did not take its own");
    let signed = answer(1, &signer_proto::Answer::AlreadySigned(vec![1; 96]));
    assert!(!keeper.inbound(&signed, Ms(3)), "a reader took a signing answer");
}
