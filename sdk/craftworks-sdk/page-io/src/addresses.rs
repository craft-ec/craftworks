//! A SITE'S ADDRESS: the contract an app's site lives in, and its id read from a link, a path or a pointer.

use super::*;

/// A site's contract: `site_code` under `app`'s site params, derived from the person's Register params
/// (`contract_keys::site::site_params`, the ONE relabelling). `None` for a bad app id or a keyset that is not
/// mode 0. Its id is the site's stable link (builder#117).
pub fn site_contract(site_code: &[u8], register_params: &[u8], app: &str) -> Option<ContractContainer> {
    let params = contract_keys::site::site_params(register_params, app)?;
    Some(ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(
        std::sync::Arc::new(ContractCode::from(site_code.to_vec())),
        Parameters::from(params),
    ))))
}

/// WHICH SITE A PAGE WAS SERVED FROM (sdk#399 step 4, the architect): the site contract's instance id in the page's
/// own path, `/v1/contract/web/<link>/...` -- the inverse of [`PageIo::site_link`], and the one owner of "which site"
/// a path or an address names (a person running someone else's app runs THAT publisher's site, which no derivation
/// from their own params names). STRICT: the link must decode to the 32-byte id AND encode back to itself
/// (`from_base58` zero-pads a short text into a well-formed wrong id); anything else is `None`, never a guess.
pub fn site_id_of_path(path: &str) -> Option<[u8; 32]> {
    site_path(path).ok()
}

/// A site ADDRESS as a person gives one (sdk#472's keepSet; the loader handover uses [`site_id_of_path`]): a bare link
/// (`<id>`), a node URL (`http(s)://<host:port>/v1/contract/web/<id>/...`, its scheme and authority stripped), or the
/// path itself -- with the same strict round-trip. Anything else is REFUSED BY NAME ([`AddressRefused`]); a caller
/// shows or maps the name, never guesses.
pub fn site_id_of_address(text: &str) -> Result<[u8; 32], AddressRefused> {
    let text = text.trim();
    if text.is_empty() {
        return Err(AddressRefused::Empty);
    }
    if let Some(rest) = text.strip_prefix("http://").or_else(|| text.strip_prefix("https://")) {
        let path = rest.find('/').map(|at| &rest[at..]).ok_or(AddressRefused::NotASitePath)?;
        return site_path(path);
    }
    if text.contains("://") {
        // `craftec://` among them: nothing defines one, so nothing reads one.
        return Err(AddressRefused::UnknownScheme);
    }
    if text.starts_with('/') {
        return site_path(text);
    }
    if text.contains(['/', '?', '#']) {
        return Err(AddressRefused::NotASitePath);
    }
    site_id_of_link(text).ok_or(AddressRefused::NotASiteLink)
}

/// THE path form, parsed in ONE place (both [`site_id_of_path`] and [`site_id_of_address`] come through here).
pub(crate) fn site_path(path: &str) -> Result<[u8; 32], AddressRefused> {
    let link = path.strip_prefix("/v1/contract/web/").ok_or(AddressRefused::NotASitePath)?.split(['/', '?', '#']).next().unwrap_or("");
    site_id_of_link(link).ok_or(AddressRefused::NotASiteLink)
}

/// THE LOADER'S POINTER CHECK (ARCHITECTURE §19, the bootstrap): a site's `pointer.json`, read by its one owner
/// (`wire::webapp::read_site_pointer`), its site link RECOMPUTED -- `site_contract(site_code, register_params, app)`,
/// the one relabelling -- and REFUSED unless that is the link the page was served from (`site_id_of_path`): a
/// swapped pointer names another link. Returns the app id and the owner's Register id (`contract_keys::instance` over the code hash of
/// `register_code`), whose tree the app is in. Pure: the loader runs it before any node is asked.
pub fn open_pointer(pointer: &[u8], page_path: &str, site_code: &[u8], register_code: &[u8]) -> Result<(String, [u8; 32]), PointerRefused> {
    let (params, app) = wire::webapp::read_site_pointer(pointer).ok_or(PointerRefused::NotAPointer)?;
    let page = site_id_of_path(page_path).ok_or(PointerRefused::NotASitePath)?;
    let site = site_contract(site_code, &params, &app).ok_or(PointerRefused::NotAPointer)?;
    let mut names = [0u8; 32];
    names.copy_from_slice(&site.key().id().as_bytes()[..32]);
    if names != page {
        return Err(PointerRefused::NotThisSite { names, page });
    }
    Ok((app, contract_keys::instance(&contract_keys::code_hash(register_code), &params)))
}

/// Why a page's pointer is refused, by name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PointerRefused {
    /// Not the bytes a site's pointer is (`wire::webapp::site_pointer`), or it names no site.
    NotAPointer,
    /// The page's own path is not a site's (`/v1/contract/web/<link>/`).
    NotASitePath,
    /// The pointer names ANOTHER site's link than the page was served from: never read.
    NotThisSite { names: [u8; 32], page: [u8; 32] },
}

impl std::fmt::Display for PointerRefused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PointerRefused::NotAPointer => write!(f, "this site's pointer.json is not a site pointer"),
            PointerRefused::NotASitePath => write!(f, "this page is not served from a site's path (/v1/contract/web/<link>/)"),
            PointerRefused::NotThisSite { .. } => write!(f, "this site's pointer names another site: it is not this page's own, and is not read"),
        }
    }
}

/// Why a text is not a site address, by name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AddressRefused {
    /// Nothing given.
    Empty,
    /// A scheme other than http(s) -- `craftec://` included: nothing defines it.
    UnknownScheme,
    /// A URL or path that is not `/v1/contract/web/<link>/...`, or a bare text with a path in it.
    NotASitePath,
    /// The link is not exactly a site's 32-byte id: not base58, or a short text that decodes (the round-trip trap).
    NotASiteLink,
}

/// A site id as TEXT (base58, as the node serves it at `/v1/contract/web/<text>/`): the inverse of
/// [`site_id_of_address`], so the text form of a site id has one owner in both directions (sdk#472 names targets by it).
pub fn site_text(id: &[u8; 32]) -> String {
    freenet_stdlib::prelude::ContractInstanceId::new(*id).encode()
}

/// A bare link: exactly the 32-byte id that encodes back to it.
pub(crate) fn site_id_of_link(link: &str) -> Option<[u8; 32]> {
    if link.is_empty() {
        return None;
    }
    let id = freenet_stdlib::prelude::ContractInstanceId::from_base58(link).ok()?;
    (site_text(&id) == link).then(|| *id)
}
