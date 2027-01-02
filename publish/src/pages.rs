//! THE PAGES of the app, and which need someone logged in. (What each app is called, its icon and what its frame may ask
//! for: `apps.json`, which goes into the manifest as it is.)

// The app's PAGES (route → its package): the manifest's `pages`, and where each page's needs start.
// ACCESS, as any website's routes: every page is PUBLIC (opened by anyone; what each shows is the access rules' —
// `roles`/`audience` — and a guest is "anyone"), except these, which open only for someone logged in (the loader
// draws `login-page` there for a visitor, never a dialog).
// (DOCS too: a document's text is its owner's or its group's sealed table — nothing of it reads for a guest.)
// (An app with a PUBLIC side is not here: a link to a public note or file opens for anyone — 12-27; its own page sends a
// guest to its Discover, `where`. CHAT and CONTACT are: their own page is a person's messages and people, and only their
// Discover is public — the loader's rule.)
pub const LOGIN_ONLY: &[&str] = &["/studio", "/store", "/settings", "/docs", "/sheets", "/slides", "/chat", "/mail", "/contact"];
pub const PAGES: &[(&str, &str)] = &[
    ("/about", "about-page"),
    ("/bookmarks", "bookmarks"),
    ("/studio", "studio"),
    ("/reports", "reports"),
    ("/moderation", "moderation-page"),
    ("/statistics", "statistics-page"),
    ("/docs", "docs"),
    ("/sheets", "sheets"),
    ("/slides", "slides"),
    ("/builder", "builder"),
    ("/templates", "templates"),
    ("/bundle", "bundle-app"),
    ("/spaces", "spaces-app"),
    ("/store", "store"),
    ("/form", "form"),
    ("/blog", "blog"),
    ("/wiki", "wiki"),
    ("/vote", "vote"),
    ("/tag", "tag"),
    ("/paste", "paste"),
    ("/caption", "caption"),
    ("/video", "media"),
    ("/audio", "media"),
    ("/image", "media"),
    ("/book", "media"),
    ("/space", "space-home"),
    ("/", "home"),
    ("/settings", "settings"),
    ("/note", "note"),
    ("/chat", "chat"),
    ("/mail", "mail"),
    ("/contact", "contact"),
    ("/board", "board"),
    ("/drive", "drive"),
];
