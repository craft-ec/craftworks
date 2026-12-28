//! THE BATCHED `Held` ON THE WIRE (sdk#455), through `pump` (rule 5: the one place an op is framed). Batching is per
//! page STEP: the asks one step makes go as ONE signer `Held` request of every id's contract, in the op's order, and
//! its answer reaches the page under the op's batch.

use super::*;
use freenet_stdlib::client_api::{ClientError, ClientRequest, DelegateRequest, HostResponse};
use freenet_stdlib::prelude::{ApplicationMessage, InboundDelegateMsg, OutboundDelegateMsg};

fn io() -> PageIo {
    let (_, signer) = wire::delegate_from_code(b"held batch signer code");
    let mut io = PageIo::new(
        page::server::Server::new(page::Page::unstarted(engine::Params::default(), page::PutPath::Wrapper, Ms(0)), page::server::SignerFacts { head_writable: true, head_id: [0; 32] }),
        Artefacts { block_code: b"held batch block code".to_vec(), register_code: b"held batch register code".to_vec(), register_params: wire::register_params(&[1u8; 32], wire::HEAD_NAME), signer },
    );
    io.signer_provisioned();
    io
}

/// The signer `Held` requests in page-io's frames, as the node reads them: (signer id, contracts).
fn helds_of(frames: &[Vec<u8>]) -> Vec<(u32, Vec<[u8; 32]>)> {
    let mut out = Vec::new();
    for f in frames {
        let Ok(ClientRequest::DelegateOp(DelegateRequest::ApplicationMessages { inbound, .. })) = bincode::deserialize::<ClientRequest>(f) else { continue };
        for m in inbound {
            if let InboundDelegateMsg::ApplicationMessage(am) = m {
                if let Some((id, signer_proto::Request::Held { contracts })) = signer_proto::decode_request(&am.payload) {
                    out.push((id, contracts));
                }
            }
        }
    }
    out
}

/// The signer's `Held` answer, as a node delivers it.
fn held_answer(io: &PageIo, hid: u32, present: Vec<bool>) -> Vec<u8> {
    let answer = signer_proto::encode_answer(hid, &signer_proto::Answer::Held { present });
    bincode::serialize(&Ok::<HostResponse, ClientError>(HostResponse::DelegateResponse {
        key: io.art.signer.clone(),
        values: vec![OutboundDelegateMsg::ApplicationMessage(ApplicationMessage::new(answer))],
    }))
    .expect("encodes")
}

#[test]
fn the_asks_of_one_page_step_are_one_held_request_of_every_id() {
    let mut io = io();
    let ids: Vec<Cid> = (0..signer_proto::MAX_HELD).map(|i| { let mut c = [0u8; 32]; c[..8].copy_from_slice(&(i as u64 + 1).to_be_bytes()); c }).collect();
    // 128 PUT answers in ONE page step (the page's own `answer`, no flush between them): each asks Held
    // (a wrapper-path PutOk), and the asks leave together when page-io pumps.
    for id in &ids {
        io.server.page.answer(Answer::PutOk(*id), Ms(1));
    }
    io.pump();
    let batch = helds_of(&io.take_frames());
    println!("{} ids asked in one step: {} Held request(s) of {:?} contract(s)", ids.len(), batch.len(), batch.iter().map(|(_, c)| c.len()).collect::<Vec<_>>());
    assert_eq!(batch.len(), 1, "the asks of one step were not ONE Held request");
    let want: Vec<[u8; 32]> = ids.iter().map(|id| wire::block::contract_for(&io.art.block_code, id)).collect();
    assert_eq!(batch[0].1, want, "the one request does not carry every id's contract in the op's order");
    // Its answer reaches the page under the op's batch, mapped by id: all present, every block confirmed.
    let bytes = held_answer(&io, batch[0].0, vec![true; ids.len()]);
    assert!(io.inbound(&bytes, Ms(2)), "the signer's Held answer was not taken");
    assert!(io.held.is_empty(), "the answered batch is still mapped");
    assert!(!io.server.page.waiting(), "a block of the answered batch is still owed an ask");
}
