//! A LINE SAID IS RECORDED AT ITS SITE, WITH NO TEXT (sdk#482; the architect): `say` counts one `Key::Said` at the site
//! and keeps the line for the app -- and nothing of the line enters the recording.

use super::*;
use instrument::{vocab::Key, Record as _};

#[test]
fn a_line_said_is_one_counted_said_at_its_site_and_its_text_stays_out_of_the_recording() {
    let mut p = Page::unstarted(Params::default(), PutPath::Page, Ms(0));
    p.record_into(64);
    let site = instrument::Site::of("page::said::test-site");
    p.say(site, "a secret key abcdef named in a line".into());
    let r = p.recording().expect("a recording");
    let said: Vec<_> = r.events().into_iter().filter(|e| matches!(e, instrument::Event::Counter { entry, .. } if entry.key == Key::Said)).collect();
    assert_eq!(said.len(), 1, "the line was not counted once");
    assert!(matches!(&said[0], instrument::Event::Counter { site: s, entry, .. } if *s == site && entry.value == 1));
    assert!(!format!("{:?}", r.events()).contains("abcdef"), "the line's text entered the recording");
    assert_eq!(p.take_unusable(), vec!["a secret key abcdef named in a line".to_string()], "the line was not kept for the app");
}
