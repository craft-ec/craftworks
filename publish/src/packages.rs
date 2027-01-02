//! THE PACKAGES a release is made of: each by its name, its kind (`service`: started once and shared; `module`: mounted or
//! imported; `bytes`: handed over as it is) and the file it is cut from.
use std::path::{Path, PathBuf};

pub(crate) fn list(app: &Path, built: &Path) -> Vec<(&'static str, &'static str, PathBuf)> {
    let contracts = app.join("contracts");
    let mut all = vec![
        // The look: design tokens and base styles, applied by the loader before anything mounts.
        ("theme", "service", app.join("packages/theme.js")),
        ("header", "module", app.join("packages/header.js")),
        ("footer", "module", app.join("packages/footer.js")),
        ("home", "module", app.join("packages/home.js")),
        ("home-widgets", "service", app.join("packages/home-widgets.js")),
        ("home-board", "service", app.join("packages/home-board.js")),
        ("app-browser", "service", app.join("packages/app-browser.js")),
        // THE GUIDE: the websites that explain Craftworks, listed on one of them (the app browser's third tab).
        ("guide", "service", app.join("packages/guide.js")),
        ("account", "module", app.join("packages/account.js")),
        ("settings", "module", app.join("packages/settings.js")),
        // FAULTS: what a failure is, once (FOUNDATION.md §4); the loader reports through it.
        ("fault", "service", app.join("packages/fault.js")),
        // WHAT THE PAGE WAITS FOR NOW, in words, for every wait on the screen.
        ("steps", "service", app.join("packages/steps.js")),
        ("step-words", "service", app.join("packages/step-words.js")),
        // LIFECYCLES: every process's states, one table each (FOUNDATION.md §1, §3).
        ("lifecycle", "service", app.join("packages/lifecycle.js")),
        ("lifecycle-machines", "service", app.join("packages/lifecycle-machines.js")),
        ("lifecycle-journal", "service", app.join("packages/lifecycle-journal.js")),
        // DRAFTS: what is typed, saved as it is typed and put back (FOUNDATION.md §3, "Close at any time").
        ("drafts", "service", app.join("packages/drafts.js")),
        // THE DESKTOP (ARCHITECTURE §1): installed apps, the App Store, the Spaces app.
        ("installed", "service", app.join("packages/installed.js")),
        // YOUR ITEMS, one private list: what a library draws first (`items`).
        ("yours", "service", app.join("packages/yours.js")),
        // THE PUBLIC CATALOGS: an artist's, a writer's, a genre's items, each a public list of pointers.
        ("catalog", "service", app.join("packages/catalog.js")),
        ("requests", "service", app.join("packages/requests.js")),
        ("request-page", "service", app.join("packages/request-page.js")),
        // WHO ASKS TO JOIN a space, in the bell of whoever may let them in.
        ("join-asks", "service", app.join("packages/join-asks.js")),
        ("store", "module", app.join("packages/store.js")),
        ("spaces-app", "module", app.join("packages/spaces-app.js")),
        // WHERE an app is (its spaces), and the three ways an app shows them (rail, group, picker).
        ("places", "service", app.join("packages/places.js")),
        // THE SIDE PANEL (owner 10-15: "for all app, move spaces to side panel"): every app's places, as YouTube's and
        // Reddit's — Chat keeps its rail.
        ("places-side", "module", app.join("packages/places-side.js")),
        // APPS IN THEIR OWN FRAMES: the host (the system API) — what runs an app published as BYTES framed (FOUNDATION.md
        // §3, "Apps are installed").
        ("apphost", "service", app.join("packages/apphost.js")),
        // THE FRAME RUNTIME's bootstrap: the script an app's frame starts with (FOUNDATION §3).
        ("frame-runtime", "module", app.join("packages/frame-runtime.js")),
        // BUNDLES: a set that is an item of its own (any kinds, across capabilities), and the app that keeps them.
        ("bundles", "service", app.join("packages/bundles.js")),
        ("bundle-view", "service", app.join("packages/bundle-view.js")),
        ("bundle-app", "module", app.join("packages/bundle-app.js")),
        ("links", "service", app.join("packages/links.js")),
        ("save-panel", "service", app.join("packages/save-panel.js")),
        ("send-panel", "service", app.join("packages/send-panel.js")),
        ("bookmarks", "module", app.join("packages/bookmarks.js")),
        ("node", "service", app.join("packages/node.js")),
        ("node-line", "service", app.join("packages/node-line.js")),
        ("node-waits", "service", app.join("packages/node-waits.js")),
        ("identity", "service", app.join("packages/identity.js")),
        ("identity-keys", "service", app.join("packages/identity-keys.js")),
        ("auth", "service", app.join("packages/auth.js")),
        ("space", "service", app.join("packages/space.js")),
        ("login", "service", app.join("packages/login.js")),
        ("login-page", "module", app.join("packages/login-page.js")),
        // ABOUT: who makes this, how to give, whose work it is built with; and every licence in full, read when asked for.
        ("about-page", "module", app.join("packages/about-page.js")),
        ("licences", "bytes", app.join("THIRD-PARTY-LICENSES.txt")),
        ("access", "service", app.join("packages/access.js")),
        // The account's MLS group on this node: the source of every table key.
        // One agreed order of entries per object (several types: tail now; log, witnessed later).
        ("ordering", "service", app.join("packages/ordering.js")),
        ("keys", "service", app.join("packages/keys.js")),
        // Who belongs: your account's nodes (its devices list), and later spaces' members.
        ("membership", "service", app.join("packages/membership.js")),
        // Members and keys on BeeKEM: its own package (docs/proposals/members-and-keys-beekem.md).
        ("groups-glue", "module", built.join("craftworks_groups.js")),
        ("groups-wasm", "bytes", built.join("craftworks_groups_bg.wasm")),
        // A CO-EDITED DOCUMENT (`doc`, Automerge): loaded only by what co-edits.
        ("doc-glue", "module", built.join("craftworks_doc.js")),
        ("doc-wasm", "bytes", built.join("craftworks_doc_bg.wasm")),
        // RIVER's ROOMS (Freenet's group chat) kept with the account: River's own code is a package of its own (LGPL-3.0).
        ("river-glue", "module", built.join("craftworks_river.js")),
        ("river-wasm", "bytes", built.join("craftworks_river_bg.wasm")),
        ("river", "service", app.join("packages/river.js")),
        ("river-program", "service", app.join("packages/river-program.js")),
        ("river-page", "service", app.join("packages/river-page.js")),
        // The groups' trees and their operations (BeeKEM, through our check): the one door on a page.
        ("members", "service", app.join("packages/members.js")),
        ("feed-glue", "module", built.join("craftworks_feed.js")),
        ("feed-wasm", "bytes", built.join("craftworks_feed_bg.wasm")),
        ("core-glue", "module", built.join("craftworks_core.js")),
        ("core-wasm", "bytes", built.join("craftworks_core_bg.wasm")),
        // The identity delegate's code (the node needs it to run it).
        ("identity-wasm", "bytes", built.join("identity.wasm")),
        // The account's key event log (its DID names it) and the Register (a set of words' whoami).
        ("idlog-wasm", "bytes", contracts.join("idlog.wasm")),
        ("register-wasm", "bytes", contracts.join("register.wasm")),
        // The data: each node's rows for this app, as its own tail.
        // Tree blocks: the one door (fetch raced against parity, put).
        ("blocks", "service", app.join("packages/blocks.js")),
        ("storage", "service", app.join("packages/storage.js")),
        ("storage-keys", "service", app.join("packages/storage-keys.js")),
        ("storage-tail", "service", app.join("packages/storage-tail.js")),
        ("storage-writers", "service", app.join("packages/storage-writers.js")),
        ("storage-merged", "service", app.join("packages/storage-merged.js")),
        // EDGE (pins, labels) and its two components.
        ("edge", "service", app.join("packages/edge.js")),
        ("mute", "service", app.join("packages/mute.js")),
        ("pin-drag", "service", app.join("packages/pin-drag.js")),
        ("label-menu", "service", app.join("packages/label-menu.js")),
        ("history", "service", app.join("packages/history.js")),
        ("note", "module", app.join("packages/note.js")),
        ("content", "service", app.join("packages/content.js")),
        ("directory", "service", app.join("packages/directory.js")),
        // BAGS (read and written by `index` and `health`) and the page's REPORTS: neither needs a login.
        ("bags", "service", app.join("packages/bags.js")),
        ("health", "service", app.join("packages/health.js")),
        // A PERSON'S OWN REPORT of a problem (its form, sent), what became of it, and the page of both.
        ("report", "service", app.join("packages/report.js")),
        ("report-desk", "service", app.join("packages/report-desk.js")),
        ("reports", "module", app.join("packages/reports.js")),
        ("index", "service", app.join("packages/index.js")),
        ("conversation", "service", app.join("packages/conversation.js")),
        ("roles", "service", app.join("packages/roles.js")),
        ("moderation", "service", app.join("packages/moderation.js")),
        ("server-settings", "service", app.join("packages/server-settings.js")),
        ("person", "service", app.join("packages/person.js")),
        ("people-list", "service", app.join("packages/people-list.js")),
        ("activity", "service", app.join("packages/activity.js")),
        // TASKS: what this page is saving, sending and uploading, in words (the header lists it).
        ("tasks", "service", app.join("packages/tasks.js")),
        ("recovery", "service", app.join("packages/recovery.js")),
        ("contact", "module", app.join("packages/contact.js")),
        ("items", "service", app.join("packages/items.js")),
        ("items-rooms", "service", app.join("packages/items-rooms.js")),
        ("bar-chart", "service", app.join("packages/bar-chart.js")),
        ("item-stats", "service", app.join("packages/item-stats.js")),
        ("items-counts", "service", app.join("packages/items-counts.js")),
        ("items-read", "service", app.join("packages/items-read.js")),
        ("items-feed", "service", app.join("packages/items-feed.js")),
        ("items-yours", "service", app.join("packages/items-yours.js")),
        ("items-front", "service", app.join("packages/items-front.js")),
        ("items-one", "service", app.join("packages/items-one.js")),
        ("items-write", "service", app.join("packages/items-write.js")),
        ("items-answers", "service", app.join("packages/items-answers.js")),
        ("board", "module", app.join("packages/board.js")),
        // BLOG (§7): Board's posts as articles — drafts, schedules, publications (`blog-press`); no store of its own.
        ("blog-press", "service", app.join("packages/blog-press.js")),
        ("blog-write", "service", app.join("packages/blog-write.js")),
        ("blog-manage", "service", app.join("packages/blog-manage.js")),
        ("blog", "module", app.join("packages/blog.js")),
        // Everything tagged #<tag>, every kind.
        ("tag", "module", app.join("packages/tag.js")),
        ("paste", "bytes", app.join("packages/paste.js")),
        // FORMS (ARCHITECTURE §7): a form as an item, its responses sealed to its owners; its fields' pure logic.
        ("form", "module", app.join("packages/form.js")),
        ("form-fields", "service", app.join("packages/form-fields.js")),
        // VOTE (ARCHITECTURE §7): polls, proposals with delegation; its records and their one tally.
        ("vote", "module", app.join("packages/vote.js")),
        ("vote-tally", "service", app.join("packages/vote-tally.js")),
        ("highlight", "service", app.join("packages/highlight.js")),
        ("usage", "service", app.join("packages/usage.js")),
        ("where", "service", app.join("packages/where.js")),
        ("cards", "service", app.join("packages/cards.js")),
        ("actions", "service", app.join("packages/actions.js")),
        ("groups", "service", app.join("packages/groups.js")),
        ("share", "service", app.join("packages/share.js")),
        ("upkeep", "service", app.join("packages/upkeep.js")),
        ("app-icons", "service", app.join("packages/app-icons.js")),
        ("join-button", "service", app.join("packages/join-button.js")),
        // FIND SPACES: an app's page of the public spaces that have it.
        ("find-spaces", "service", app.join("packages/find-spaces.js")),
        ("files", "service", app.join("packages/files.js")),
        ("files-pieces", "service", app.join("packages/files-pieces.js")),
        ("files-mend", "service", app.join("packages/files-mend.js")),
        ("files-notes", "service", app.join("packages/files-notes.js")),
        ("file-keys", "service", app.join("packages/file-keys.js")),
        ("keep", "service", app.join("packages/keep.js")),
        ("copies", "service", app.join("packages/copies.js")),
        ("sending", "service", app.join("packages/sending.js")),
        ("copies-wasm", "bytes", built.join("copies.wasm")),
        ("attachments", "service", app.join("packages/attachments.js")),
        ("markdown", "service", app.join("packages/markdown.js")),
        ("md-editor", "service", app.join("packages/md-editor.js")),
        ("media-view", "service", app.join("packages/media-view.js")),
        ("read-along", "service", app.join("packages/read-along.js")),
        ("now-playing", "service", app.join("packages/now-playing.js")),
        ("play-row", "service", app.join("packages/play-row.js")),
        ("player-window", "service", app.join("packages/player-window.js")),
        ("outbox", "service", app.join("packages/outbox.js")),
        ("comments", "service", app.join("packages/comments.js")),
        ("media-look", "service", app.join("packages/media-look.js")),
        ("item-page", "service", app.join("packages/item-page.js")),
        ("members-list", "service", app.join("packages/members-list.js")),
        ("drive-store", "service", app.join("packages/drive-store.js")),
        ("uploaded", "service", app.join("packages/uploaded.js")),
        ("text-card", "service", app.join("packages/text-card.js")),
        ("insert-panel", "service", app.join("packages/insert-panel.js")),
        ("drive", "module", app.join("packages/drive.js")),
        ("kinds", "service", app.join("packages/kinds.js")),
        ("signals", "service", app.join("packages/signals.js")),
        ("audience", "service", app.join("packages/audience.js")),
        ("image-studio", "service", app.join("packages/image-studio.js")),
        ("zip", "service", app.join("packages/zip.js")),
        ("book-studio", "service", app.join("packages/book-studio.js")),
        ("book-view", "service", app.join("packages/book-view.js")),
        ("publisher", "service", app.join("packages/publisher.js")),
        ("publishing", "service", app.join("packages/publishing.js")),
        ("upload-drafts", "service", app.join("packages/upload-drafts.js")),
        ("circles", "service", app.join("packages/circles.js")),
        ("feed-bar", "service", app.join("packages/feed-bar.js")),
        ("tags", "service", app.join("packages/tags.js")),
        // CONTENT RATINGS (Mature, Adult): chosen, marked, and what they hide said, the same in every app.
        ("rating", "service", app.join("packages/rating.js")),
        ("video-player", "service", app.join("packages/video-player.js")),
        ("player-chrome", "service", app.join("packages/player-chrome.js")),
        ("video-studio", "service", app.join("packages/video-studio.js")),
        ("video-copy", "service", app.join("packages/video-copy.js")),
        ("media-parts", "service", app.join("packages/media-parts.js")),
        ("app-settings", "service", app.join("packages/app-settings.js")),
        ("space-home", "module", app.join("packages/space-home.js")),
        ("chat", "module", app.join("packages/chat.js")),
        ("mail", "module", app.join("packages/mail.js")),
        ("room", "service", app.join("packages/room.js")),
        // SEARCH through what was written in Chat: looked for on the page, and its page there.
        ("message-search", "service", app.join("packages/message-search.js")),
        ("chat-search", "service", app.join("packages/chat-search.js")),
        ("tail-wasm", "bytes", contracts.join("tail.wasm")),
        // The Block contract: a table's tree blocks, after a flush.
        ("block-wasm", "bytes", contracts.join("block.wasm")),
        ("sealed-wasm", "bytes", contracts.join("sealed.wasm")),
        // The Piece contract: a file's pieces since burning.
        ("piece-wasm", "bytes", contracts.join("piece.wasm")),
        // The Devices contract: an account's device credentials (one per DID, grow-only).
        ("devices-wasm", "bytes", contracts.join("devices.wasm")),
        ("bag-wasm", "bytes", contracts.join("bag.wasm")),
        // VOUCHES (docs/REPUTATION.md): an account's public vouches, its table `vouches`.
        ("vouch", "service", app.join("packages/vouch.js")),
        ("reputation", "service", app.join("packages/reputation.js")),
        // SUPPORT (`{ support }`: its X25519 public key, hex; SUPPORT_CONFIG names the file): `index.health` seals each
        // report to it — the health bag is public, only support (tools/health-watch, its secret) reads a report.
        ("support-config", "bytes", std::env::var("SUPPORT_CONFIG").map(std::path::PathBuf::from).unwrap_or_else(|_| app.join("packages/support-config.json"))),
    ];
    all.extend(media(app));
    all.extend(office(app));
    all.extend(builder(app, built, &contracts));
    all.extend(wiki(app).into_iter().chain(moderators(app)).chain(vendored(app)));
    all
}

fn office(app: &Path) -> Vec<(&'static str, &'static str, PathBuf)> {
    vec![
        // DOCS: documents written together, live (`codoc`: each editor's changes merged — `doc`, Automerge).
        ("codoc", "service", app.join("packages/codoc.js")),
        // Who else has one open to edit, and where: said (`presence`) and drawn (`beside`).
        ("presence", "service", app.join("packages/presence.js")),
        ("beside", "service", app.join("packages/beside.js")),
        ("docs", "module", app.join("packages/docs.js")),
        // SHEETS and SLIDES: the other office apps — each a spec of the one office app (`office-app`) and its editor.
        ("office-app", "module", app.join("packages/office-app.js")),
        ("sheets", "module", app.join("packages/sheets.js")),
        ("slides", "module", app.join("packages/slides.js")),
        // A spreadsheet: its editor, its cells drawn; what its keys say, what its formulas come to, how a value shows.
        ("sheet-grid", "service", app.join("packages/sheet-grid.js")),
        ("sheet-view", "service", app.join("packages/sheet-view.js")),
        ("sheet-hand", "service", app.join("packages/sheet-hand.js")),
        ("sheet-book", "service", app.join("packages/sheet-book.js")),
        ("sheet-calc", "service", app.join("packages/sheet-calc.js")),
        ("sheet-functions", "service", app.join("packages/sheet-functions.js")),
        ("sheet-format", "service", app.join("packages/sheet-format.js")),
        ("slide-deck", "service", app.join("packages/slide-deck.js")),
        // …how one slide is drawn, the show with its presenter view, and the slides in a window of their own (the page's).
        ("slide-look", "module", app.join("packages/slide-look.js")),
        ("slide-show", "service", app.join("packages/slide-show.js")),
        ("slides-window", "service", app.join("packages/slides-window.js")),
        ("doc-editor", "service", app.join("packages/doc-editor.js")),
        // THE ONE TOP PANEL of the office apps (Docs, Sheets, Slides): title, menus, toolbar, canvas.
        ("office-shell", "service", app.join("packages/office-shell.js")),
        // A file opened in them: Word, Excel, PowerPoint, Markdown, CSV, read into what their editors hold.
        ("office-open", "service", app.join("packages/office-open.js")),
        ("open-sheet", "service", app.join("packages/open-sheet.js")),
        ("open-doc", "service", app.join("packages/open-doc.js")),
        ("open-deck", "service", app.join("packages/open-deck.js")),
        // What is open in them as a file to keep: Word, Excel, PowerPoint, Markdown, CSV.
        ("office-copy", "service", app.join("packages/office-copy.js")),
    ]
}

fn wiki(app: &Path) -> Vec<(&'static str, &'static str, PathBuf)> {
    vec![
        // WIKI (ARCHITECTURE §7): pages by title, as sections over items; personal and a space's.
        ("wiki", "module", app.join("packages/wiki.js")),
        ("wiki-look", "service", app.join("packages/wiki-look.js")),
        ("wiki-pages", "service", app.join("packages/wiki-pages.js")),
    ]
}

fn vendored(app: &Path) -> Vec<(&'static str, &'static str, PathBuf)> {
    vec![
        // OTHERS' PROGRAMS, as they came (vendor/README.md).
        // mp4box.js (vendor/mp4box): run by `video-player` to stream an MP4 by range.
        ("mp4box", "bytes", app.join("vendor/mp4box/mp4box.all.min.js")),
        // Mediabunny (vendor/mediabunny, MPL-2.0): run by `video-studio` to make a video's renditions.
        ("mediabunny", "bytes", app.join("vendor/mediabunny/mediabunny.min.mjs")),
        // Its AC-3 and E-AC-3 decoder (vendor/mediabunny-ac3, MPL-2.0 and LGPL-2.1): fetched for a film with that sound.
        ("mediabunny-ac3", "bytes", app.join("vendor/mediabunny-ac3/mediabunny-ac3.min.mjs")),
        // PDF.js (vendor/pdfjs, Apache-2.0): run by `book-studio` to read a PDF book.
        ("pdfjs", "bytes", app.join("vendor/pdfjs/pdf.min.mjs")),
        ("pdfjs-worker", "bytes", app.join("vendor/pdfjs/pdf.worker.min.mjs")),
    ]
}

fn moderators(app: &Path) -> Vec<(&'static str, &'static str, PathBuf)> {
    vec![
        // CONTENT REPORTED to the moderators: who they are and what they decided, the form, what came of it, their page.
        ("moderators", "service", app.join("packages/moderators.js")),
        // (`{ list }`: the account that keeps the list of moderators; MODERATORS_CONFIG names the file. Null: none yet.)
        ("moderators-config", "bytes", std::env::var("MODERATORS_CONFIG").map(std::path::PathBuf::from).unwrap_or_else(|_| app.join("packages/moderators-config.json"))),
        ("report-item", "service", app.join("packages/report-item.js")),
        ("moderation-desk", "service", app.join("packages/moderation-desk.js")),
        ("moderation-page", "module", app.join("packages/moderation-page.js")),
        ("moderation-menu", "service", app.join("packages/moderation-menu.js")),
        ("site-stats", "service", app.join("packages/site-stats.js")),
        ("statistics-page", "module", app.join("packages/statistics-page.js")),
    ]
}

/// Videos, Audio, Images and Books: their page, what it is browsed by, and one's own uploads managed.
fn media(app: &Path) -> Vec<(&'static str, &'static str, PathBuf)> {
    vec![
        // One page for every media app (Videos, Audio): its route chooses the domain.
        ("media", "module", app.join("packages/media.js")),
        // What it is browsed by (artists, albums, shows, genres, years …), those pages, and an item's details corrected.
        ("media-catalog", "service", app.join("packages/media-catalog.js")),
        // A video's cover chosen from its own pictures; a thing taken off a list of what was left part way.
        ("cover-picker", "service", app.join("packages/cover-picker.js")),
        ("left-off", "service", app.join("packages/left-off.js")),
        ("media-browse", "service", app.join("packages/media-browse.js")),
        ("media-details", "service", app.join("packages/media-details.js")),
        // Studio: one's own uploads managed; many changed at once, in the page.
        ("studio", "module", app.join("packages/studio.js")),
        ("bulk", "service", app.join("packages/bulk.js")),
        ("upload-parts", "service", app.join("packages/upload-parts.js")),
        ("media-download", "service", app.join("packages/media-download.js")),
        ("parts-look", "service", app.join("packages/parts-look.js")),
        ("parts-panel", "service", app.join("packages/parts-panel.js")),
        ("caption-store", "service", app.join("packages/caption-store.js")),
        ("caption", "module", app.join("packages/caption.js")),
    ]
}

fn builder(app: &Path, built: &Path, contracts: &Path) -> Vec<(&'static str, &'static str, PathBuf)> {
    vec![
        // BUILDER: a person's own websites, each a site of its own on Freenet. What a site is and the pages made of it, its
        // text (what an agent changes, what a sample is), what can be put in one, and the drafts, keys and publishing.
        ("builder", "module", app.join("packages/builder.js")),
        ("site-build", "module", app.join("packages/site-build.js")),
        ("site-file", "module", app.join("packages/site-file.js")),
        ("site-xz", "module", app.join("packages/site-xz.js")),
        ("site-kit", "service", app.join("packages/site-kit.js")),
        ("site-master", "service", app.join("packages/site-master.js")),
        ("site-text", "service", app.join("packages/site-text.js")),
        ("site-items", "service", app.join("packages/site-items.js")),
        ("sites", "service", app.join("packages/sites.js")),
        ("site-listing", "service", app.join("packages/site-listing.js")),
        ("site-samples", "bytes", app.join("packages/site-samples.json")),
        ("site-wasm", "bytes", contracts.join("site.wasm")),
        // (Its permanent copies are in the contract every package's pieces are in.)
        ("webapp-wasm", "bytes", contracts.join("webapp.wasm")),
        ("site-versions", "module", app.join("packages/site-versions.js")),
        ("site-jobs", "service", app.join("packages/site-jobs.js")),
        ("awake", "service", app.join("packages/awake.js")),
        // …its editor, in parts.
        ("builder-look", "module", app.join("packages/builder-look.js")),
        ("builder-editor", "service", app.join("packages/builder-editor.js")),
        ("builder-save", "service", app.join("packages/builder-save.js")),
        ("builder-draw", "service", app.join("packages/builder-draw.js")),
        ("builder-tree", "service", app.join("packages/builder-tree.js")),
        ("builder-canvas", "service", app.join("packages/builder-canvas.js")),
        ("builder-left", "service", app.join("packages/builder-left.js")),
        ("builder-right", "service", app.join("packages/builder-right.js")),
        ("builder-insert", "service", app.join("packages/builder-insert.js")),
        ("builder-master", "service", app.join("packages/builder-master.js")),
        ("builder-do", "service", app.join("packages/builder-do.js")),
        ("builder-publish", "service", app.join("packages/builder-publish.js")),
        ("builder-versions", "service", app.join("packages/builder-versions.js")),
        ("builder-file", "service", app.join("packages/builder-file.js")),
        ("builder-agent", "service", app.join("packages/builder-agent.js")),
        ("builder-templates", "service", app.join("packages/builder-templates.js")),
        // …a site, a layout or a section kept for others to begin from, how one looks, and using one.
        ("site-template", "service", app.join("packages/site-template.js")),
        ("site-preview", "service", app.join("packages/site-preview.js")),
        ("builder-everyone", "service", app.join("packages/builder-everyone.js")),
        ("builder-from", "service", app.join("packages/builder-from.js")),
        // TEMPLATES, every app's in one catalog: its page, a list and one of them large, and the form its maker changes it with.
        ("templates", "module", app.join("packages/templates.js")),
        ("template-view", "service", app.join("packages/template-view.js")),
        ("template-form", "service", app.join("packages/template-form.js")),
        // …media by link in a published site: the site's one script, and what it reads files with.
        ("site-reader", "bytes", app.join("media-read/reader.js")),
        ("site-reader-wasm", "bytes", built.join("site-reader.wasm")),
        // …an agent let into a draft: the line to it, its words, and its side as a file to keep.
        ("site-agent", "service", app.join("packages/site-agent.js")),
        ("site-guide", "bytes", app.join("packages/site-guide.md")),
        ("site-connector", "bytes", app.join("packages/site-connector.mjs")),
    ]
}
