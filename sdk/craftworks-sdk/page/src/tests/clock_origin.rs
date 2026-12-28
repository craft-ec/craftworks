use super::*;

const EPOCH_MS: u64 = 1_790_253_181_367;

/// sdk#397's guard: a round trip longer than the page has existed is IMPOSSIBLE, and says so. A page made at
/// the browser's epoch clock answers a request that was dated 0 -- against another clock's origin, as page-io's
/// copy of the clock once did -- and the sample trips the assert. Mutant "no assert" -> red.
#[test]
#[should_panic(expected = "dated against another clock's origin")]
fn a_sample_longer_than_the_page_has_existed_is_refused_loudly() {
    // Unstarted: nothing else on the wire, so the request goes into an EMPTY queue and its answer is a sample.
    let mut p = Page::unstarted(Params::default(), PutPath::Page, Ms(EPOCH_MS));
    p.send_ext(Ext::SignerFirst, Ms(0));
    p.ext_answered(Ext::SignerFirst, Ms(EPOCH_MS + 10));
}

/// THE CONTROL: the same request dated by the page's own clock is a 10 ms sample.
#[test]
fn a_request_dated_by_the_pages_clock_is_its_round_trip() {
    let mut p = Page::unstarted(Params::default(), PutPath::Page, Ms(EPOCH_MS));
    p.send_ext(Ext::SignerFirst, Ms(EPOCH_MS + 100));
    p.ext_answered(Ext::SignerFirst, Ms(EPOCH_MS + 110));
    assert_eq!(p.rto.srtt_ms(), Some(10.0), "the sample was not the 10 ms round trip");
}
