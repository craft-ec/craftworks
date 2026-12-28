//! THE OPENING TABLES' WIRING (sdk#484): a reader starts where its provenance says (each machine's ONE writer is by TYPE,
//! in opening.rs: a private field whose only `&mut` method is `step`), and
//! the Reconnected column holds through PageIo (its live gate is the probe live-reconnect, sdk#491).

use super::*;

fn owner() -> PageIo {
    let (_, signer) = wire::delegate_from_code(b"opening wiring signer");
    PageIo::new(
        page::server::Server::new(page::Page::unstarted(engine::Params::default(), page::PutPath::Page, Ms(0)), page::server::SignerFacts::default()),
        Artefacts { block_code: b"b".to_vec(), register_code: b"r".to_vec(), register_params: wire::register_params(&[1u8; 32], wire::HEAD_NAME), signer },
    )
}

/// Frames that register a delegate or carry a signer request: what a reconnect must NOT re-send for an open page.
fn signer_frames(frames: &[Vec<u8>]) -> usize {
    use freenet_stdlib::client_api::{ClientRequest, DelegateRequest};
    frames
        .iter()
        .filter(|f| matches!(bincode::deserialize::<ClientRequest>(f), Ok(ClientRequest::DelegateOp(DelegateRequest::RegisterDelegate { .. } | DelegateRequest::ApplicationMessages { .. }))))
        .count()
}

/// THE MACHINES START ONLY AT CONSTRUCTION (the architect on #499/#503: what the type cannot say). Each machine's
/// state is private and only its `step` writes it, but its INITIAL constructors are crate-visible, so a mid-life
/// `self.head_sub = HeadSubState::unasked()` would reset it past `step`. This is a source check, the rule's allowed
/// case, with its reason: no `.opening =` / `.head_known =` / `.head_sub =` anywhere, and the constructors are
/// called only inside `new`, `build` or `reader`. THE CONTROL: a planted mid-life reset is caught.
#[test]
fn the_machines_are_started_only_at_construction() {
    fn violations(src: &str) -> Vec<String> {
        let code = &src[..src.find("#[cfg(test)]\nmod tests;").expect("the first tests module")];
        let mut fn_name = String::new();
        let mut out = Vec::new();
        for (i, raw) in code.lines().enumerate() {
            let line = raw.split("//").next().unwrap_or_default();
            if let Some(rest) = line.trim_start().strip_prefix("pub fn ").or_else(|| line.trim_start().strip_prefix("pub(crate) fn ")).or_else(|| line.trim_start().strip_prefix("fn ")) {
                if raw.starts_with("    ") && !raw.starts_with("        ") {
                    fn_name = rest.split(['(', '<']).next().unwrap_or_default().to_string();
                }
            }
            let reassigns = [".opening =", ".head_known =", ".head_sub ="].iter().any(|w| line.contains(w));
            let constructs = ["OpeningState::", "HeadKnownState::", "HeadSubState::"].iter().any(|w| line.contains(w));
            if reassigns || (constructs && !matches!(fn_name.as_str(), "new" | "build" | "reader")) {
                out.push(format!("{}: in fn {fn_name}: {}", i + 1, raw.trim()));
            }
        }
        out
    }
    let src = concat!(include_str!("../inbound.rs"), include_str!("../outbound.rs"), include_str!("../publishing.rs"), include_str!("../standing.rs"), include_str!("../lib.rs"));
    assert_eq!(violations(src), Vec::<String>::new(), "a machine started or reset outside construction");
    // THE CONTROL: a mid-life reset, planted in `reconnected`, is caught (so the reader finds real bodies).
    let planted = src.replacen("        self.frames = wire::Reassembler::default();", "        self.frames = wire::Reassembler::default();\n        self.head_sub = HeadSubState::unasked();", 1);
    assert_ne!(planted, src, "the control planted nothing");
    let caught = violations(&planted);
    assert!(caught.len() == 1 && caught[0].contains("in fn reconnected"), "a planted mid-life reset was not caught: {caught:?}");
}

/// A READER's head is NAMED (someone published it), never "the signer has a record" (nobody said so).
#[test]
fn a_reader_starts_named_and_reader() {
    let io = PageIo::reader(page::server::Server::new(page::Page::unstarted(engine::Params::default(), page::PutPath::Page, Ms(0)), page::server::SignerFacts::default()), b"b".to_vec(), [4; 32], 1);
    assert_eq!(io.head_known.get(), opening::HeadKnown::Named);
    assert_eq!(*io.opening.get(), Opening::Reader);
    assert!(io.provisioned() && io.read_only());
}

/// THE RECONNECTED COLUMN through PageIo: an OPEN page re-registers nothing and asks the signer nothing (the install
/// survives; freenet v0.2.138 client_events.rs 1712-1730) and stays open (its head's re-read WITH subscribe is the
/// live probe's to show, live-reconnect). THE CONTROL: a page still QUERYING keeps its query out (re-sent on its RTO), and is not open.
#[test]
fn a_reconnect_keeps_an_open_page_open_and_sends_the_signer_nothing() {
    let mut io = owner();
    let (c, _) = wire::delegate_from_code(b"opening wiring signer");
    io.begin(c);
    io.open(OpenEvent::EmptyAck("registered".into()));
    assert!(matches!(io.opening.get(), Opening::Querying { .. }), "THE SETUP: the registration's answer did not move to Querying");
    let mut querying = owner();
    let (c2, _) = wire::delegate_from_code(b"opening wiring signer");
    querying.begin(c2);
    querying.open(OpenEvent::EmptyAck("registered".into()));
    let params = wire::register_params(&[2u8; 32], wire::HEAD_NAME);
    let id = io.register_id_of(&params);
    io.open(OpenEvent::Register(Some((params, id))));
    assert!(io.provisioned(), "THE SETUP: the page is not open");
    io.take_frames();
    querying.take_frames();
    io.reconnected(Ms(5_000));
    let frames = io.take_frames();
    assert!(io.provisioned() && matches!(io.opening.get(), Opening::Open { .. }), "a reconnect changed an open page's opening");
    assert_eq!(signer_frames(&frames), 0, "an open page re-registered or asked the signer on a reconnect");
    assert_eq!(io.impossible_cells(), 0);
    querying.reconnected(Ms(5_000));
    assert!(matches!(querying.opening.get(), Opening::Querying { .. }) && !querying.provisioned(), "THE CONTROL: a querying page's opening moved on a reconnect");
}
