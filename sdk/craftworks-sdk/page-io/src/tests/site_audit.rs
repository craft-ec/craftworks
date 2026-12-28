//! AN AUDIT'S SITE READ IS THE PUBLISHER'S (sdk#493; rule 4, one read path): an audited site is read by the same GET,
//! never subscribed, PUT or signed, and its answer comes back as its label's `Head`.

use super::*;
fn page() -> PageIo {
    let (_, signer) = wire::delegate_from_code(b"site audit signer");
    PageIo::new(
        page::server::Server::new(page::Page::unstarted(engine::Params::default(), page::PutPath::Page, Ms(0)), page::server::SignerFacts::default()),
        Artefacts { block_code: b"b".to_vec(), register_code: b"r".to_vec(), register_params: wire::register_params(&[1u8; 32], wire::HEAD_NAME), signer },
    )
}

#[test]
fn an_audited_sites_read_is_the_publishers_get_never_followed_put_or_signed() {
    let mut io = page();
    let id = [0x51; 32];
    // THE CONTROL: a site neither published nor audited is refused by name.
    assert!(io.site_read("kept").expect_err("refused").contains("not being published or audited"));
    io.audit_site("kept", id);
    assert_eq!(io.site_read("kept"), Ok((id, false)), "an audited site is not read by id, UNfollowed");
    assert!(io.site_put("kept").expect_err("refused").contains("only being audited"), "an audited site was PUT");
    // Its answer is this page's, as the label's head (an audited site is in the ONE list of sites).
    assert_eq!(io.site_by_id(&id).as_deref(), Some("kept"));
    io.end_site_audit("kept");
    assert!(io.site_read("kept").is_err(), "the audit ended and the site is still read");
}
