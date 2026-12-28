use super::*;

const O: &str = "did:o";
const A: &str = "did:a";
const M: &str = "did:m";
const X: &str = "did:x";

fn w() -> BTreeMap<String, String> {
    [("no", O), ("na", A), ("nm", M), ("nx", X)].iter().map(|(n, d)| (n.to_string(), d.to_string())).collect()
}
/// An act by `node`, made at `at`.
fn act(id: &str, node: &str, at: u64, v: Value) -> Row {
    let mut v = v;
    v["at"] = at.into();
    Row { id: id.into(), value: v.to_string(), writer: Some(node.into()) }
}
fn gov(rows: &[Row]) -> Gov {
    Gov::replay(rows, &w(), Some(O), 1e15)
}
use serde_json::json;

#[test]
fn the_owner_grants_and_only_the_owner() {
    let g = gov(&[
        act("1", "na", 1, json!({"act":"grant","did":M,"role":"admin"})),
        act("2", "no", 2, json!({"act":"grant","did":A,"role":"admin"})),
    ]);
    assert_eq!(g.role(A, true).as_deref(), Some("admin"));
    assert_eq!(g.role(M, true).as_deref(), Some("member"));
    assert_eq!(g.role(O, false).as_deref(), Some("owner"));
    assert_eq!(g.role(X, false), None);
    assert_eq!(g.counted.len(), 1);
}

#[test]
fn acts_count_in_time_order_not_row_order() {
    // The grant (at 1) comes before the admin's removal of M (at 2), whichever row is first.
    let rows = [act("b", "na", 2, json!({"act":"remove","did":M})), act("a", "no", 1, json!({"act":"grant","did":A,"role":"admin"}))];
    let g = gov(&rows);
    assert_eq!(g.role(M, true), None);
    assert!(!g.roster.contains(M));
    // Without the grant first, a member cannot remove a member.
    let g = gov(&[act("b", "na", 2, json!({"act":"remove","did":M}))]);
    assert_eq!(g.role(M, true).as_deref(), Some("member"));
}

#[test]
fn an_invite_admits_while_in_force_and_counts_its_uses() {
    let g = gov(&[
        act("1", "na", 1, json!({"act":"invite","code":"c1","expires":100,"uses":1})),
        act("2", "na", 2, json!({"act":"admitted","code":"c1","did":X})),
        act("3", "na", 3, json!({"act":"admitted","code":"c1","did":"did:y"})),
        act("4", "na", 200, json!({"act":"invite","code":"c2","expires":150})),
    ]);
    assert!(g.roster.contains(X));
    assert!(!g.roster.contains("did:y"), "one use only");
    assert_eq!(g.invites["c1"].admitted, vec![X.to_string()]);
    // c1 used up (whatever the time); c2 in force until it expires.
    assert_eq!(g.live_invites(50.0).iter().map(|i| i.code.as_str()).collect::<Vec<_>>(), vec!["c2"]);
    assert!(g.live_invites(150.0).is_empty(), "c2 expired");
}

#[test]
fn a_revoked_invite_admits_nobody_and_only_its_maker_or_a_moderator_revokes() {
    let g = gov(&[
        act("1", "na", 1, json!({"act":"invite","code":"c"})),
        act("2", "nm", 2, json!({"act":"revoke-invite","code":"c"})),
        act("3", "na", 3, json!({"act":"admitted","code":"c","did":X})),
    ]);
    assert!(g.roster.contains(X), "M is neither the maker nor a moderator");
    let g = gov(&[
        act("1", "na", 1, json!({"act":"invite","code":"c"})),
        act("2", "no", 2, json!({"act":"revoke-invite","code":"c"})),
        act("3", "na", 3, json!({"act":"admitted","code":"c","did":X})),
    ]);
    assert!(!g.roster.contains(X));
}

#[test]
fn open_joins_count_only_while_the_space_is_open() {
    let open = act("1", "no", 1, json!({"act":"policy","path":"","action":"join","who":"anyone"}));
    let join = act("2", "na", 2, json!({"act":"admitted","code":"open","did":X}));
    assert!(!gov(&[join.clone()]).roster.contains(X));
    let g = gov(&[open, join]);
    assert!(g.roster.contains(X));
    assert!(g.is_public());
}

#[test]
fn a_ban_keeps_them_out_until_unbanned() {
    let g = gov(&[
        act("1", "no", 1, json!({"act":"ban","did":X})),
        act("2", "na", 2, json!({"act":"added","did":X})),
    ]);
    assert!(!g.roster.contains(X) && g.bans.contains(X));
    let g = gov(&[
        act("1", "no", 1, json!({"act":"ban","did":X})),
        act("2", "no", 2, json!({"act":"unban","did":X})),
        act("3", "na", 3, json!({"act":"added","did":X})),
    ]);
    assert!(g.roster.contains(X) && !g.bans.contains(X));
}

#[test]
fn policies_inherit_along_the_path_and_are_judged_as_they_were_then() {
    let g = gov(&[
        act("1", "no", 10, json!({"act":"policy","path":"board","action":"post","who":"admins"})),
        act("2", "no", 20, json!({"act":"policy","path":"board/p/1","action":"post","who":"anyone"})),
        act("3", "no", 30, json!({"act":"policy","path":"board","action":"post","who":"inherit"})),
    ]);
    assert_eq!(g.effective("board/p/1", "post", f64::INFINITY), "anyone");
    assert_eq!(g.effective("board/p/2", "post", 15.0), "admins");
    assert_eq!(g.effective("board/p/2", "post", f64::INFINITY), "members", "inherit drops the override");
    assert_eq!(g.effective("board/p/2", "post", 5.0), "members");
}

#[test]
fn inviting_follows_the_invite_policy_as_it_was_then() {
    let g = gov(&[
        act("1", "no", 1, json!({"act":"policy","path":"","action":"invite","who":"admins"})),
        act("2", "nm", 2, json!({"act":"invite","code":"m"})),
        act("3", "na", 0, json!({"act":"invite","code":"early"})),
    ]);
    assert!(!g.invites.contains_key("m"), "members may not invite after the policy");
    assert!(g.invites.contains_key("early"), "before the policy they could");
}

#[test]
fn rows_of_an_unknown_node_and_of_the_removed_do_not_count_and_removals_name_their_nodes() {
    let g = gov(&[
        act("1", "nz", 1, json!({"act":"app","app":"chat","on":true})),
        act("2", "no", 2, json!({"act":"remove","did":"did:gone","nodes":["ngone"]})),
        act("3", "ngone", 3, json!({"act":"invite","code":"late"})),
    ]);
    assert!(g.apps.is_empty());
    assert_eq!(g.learned, vec![("ngone".to_string(), "did:gone".to_string())]);
    assert!(!g.invites.contains_key("late"), "a removed member's act does not count");
}

#[test]
fn transfer_hands_the_space_on() {
    let g = gov(&[act("1", "no", 1, json!({"act":"transfer","did":A})), act("2", "no", 2, json!({"act":"grant","did":M,"role":"admin"}))]);
    assert_eq!(g.owner.as_deref(), Some(A));
    assert_eq!(g.role(O, true).as_deref(), Some("admin"));
    assert_eq!(g.role(M, true).as_deref(), Some("member"), "the old owner grants nothing");
}

#[test]
fn a_member_leaves_and_is_gone_until_added_back() {
    let g = gov(&[act("1", "nm", 1, json!({"act":"leave"}))]);
    assert_eq!(g.role(M, true), None, "left");
    assert!(g.gone.contains(M));
    assert_eq!(g.counted.len(), 1);
    // Only oneself; and not the owner (the space is handed on first).
    let g = gov(&[act("1", "na", 1, json!({"act":"leave","did":M})), act("2", "no", 2, json!({"act":"leave"}))]);
    assert!(g.gone.is_empty());
    assert_eq!(g.role(O, false).as_deref(), Some("owner"));
    // Added back: no longer gone.
    let g = gov(&[act("1", "nm", 1, json!({"act":"leave"})), act("2", "no", 2, json!({"act":"added","did":M}))]);
    assert!(!g.gone.contains(M));
    assert_eq!(g.role(M, true).as_deref(), Some("member"));
    // Removed and banned are gone too.
    let g = gov(&[act("1", "no", 1, json!({"act":"remove","did":M})), act("2", "no", 2, json!({"act":"ban","did":X}))]);
    assert_eq!(g.gone.iter().cloned().collect::<Vec<_>>(), vec![M.to_string(), X.to_string()]);
}

#[test]
fn a_leave_and_a_ban_name_their_nodes_so_their_rows_stay_theirs() {
    let rows = [
        act("1", "nm", 1, json!({"act":"leave","did":M,"nodes":["nm","nm3"]})),
        act("2", "no", 2, json!({"act":"ban","did":X,"nodes":["nx2"]})),
    ];
    let g = gov(&rows);
    let learned: BTreeMap<_, _> = g.learned.iter().cloned().collect();
    assert_eq!(learned.get("nm3").map(String::as_str), Some(M), "a leaver out of the group: its nodes from its own act");
    assert!(g.gone.contains(M));
    assert_eq!(learned.get("nx2").map(String::as_str), Some(X));
    // Naming nodes it was not written by: nothing learned (and not counted: its writer is nobody's).
    let g = gov(&[act("1", "nz", 1, json!({"act":"leave","did":M,"nodes":["nq"]}))]);
    assert!(g.learned.is_empty() && g.gone.is_empty());
}

/// WHOSE A DEVICE IS comes from the accounts, or from an act that counts by them: a device nobody is known to have names
/// itself nobody's, and a member who may remove no one names no one's. CONTROL: once it is known as theirs, its leave
/// counts.
#[test]
fn an_act_that_does_not_count_makes_no_device_anyones() {
    let leave = act("1", "nm2", 5, json!({"act":"leave","did":M,"nodes":["nm2"]}));
    let app = act("2", "nz", 6, json!({"act":"app","app":"chat","on":true}));
    let g = gov(&[leave.clone(), app.clone(), act("3", "nm", 4, json!({"act":"ban","did":O,"nodes":["nz"]})), act("4", "nz", 4, json!({"act":"leave","did":O,"nodes":["nz"]}))]);
    assert!(g.learned.is_empty() && g.gone.is_empty() && g.apps.is_empty() && g.counted.is_empty(), "{:?}", g.counted);
    let mut known = w();
    known.insert("nm2".into(), M.into());
    assert!(Gov::replay(&[leave], &known, Some(O), 1e15).gone.contains(M));
}

// COMPOSED ROLES.
fn mods(perms: Value) -> Row {
    act("r1", "na", 10, json!({"act":"role","role":"mods","name":"Moderators","perms":perms}))
}
fn admin_a() -> Row {
    act("g", "no", 1, json!({"act":"grant","did":A,"role":"admin"}))
}

#[test]
fn an_admin_composes_a_role_and_its_holder_may_what_it_carries() {
    let g = gov(&[
        admin_a(),
        mods(json!(["moderate"])),
        act("as", "na", 11, json!({"act":"assign","did":M,"role":"mods"})),
        act("h1", "nm", 12, json!({"act":"hide","table":"t","item":"1"})),
        act("h2", "nx", 13, json!({"act":"hide","table":"t","item":"2"})),
    ]);
    assert_eq!(g.defined["mods"].name, "Moderators");
    assert!(g.may(M, Some("member"), "moderate"));
    assert!(!g.may(X, Some("member"), "moderate"));
    let hides: Vec<&str> = g.counted.iter().filter(|a| a["act"] == "hide").map(|a| a["item"].as_str().unwrap()).collect();
    assert_eq!(hides, ["1"]);
}

#[test]
fn a_member_composes_nothing_and_nobody_carries_more_than_they_hold() {
    let g = gov(&[
        act("r0", "nm", 5, json!({"act":"role","role":"x","name":"X","perms":["post"]})),
        admin_a(),
        // A role with "roles" and "moderate" only, given to M: M may not make or give one carrying "remove".
        act("r1", "na", 10, json!({"act":"role","role":"helpers","name":"Helpers","perms":["roles","moderate"]})),
        act("r2", "na", 11, json!({"act":"role","role":"bouncers","name":"Bouncers","perms":["remove"]})),
        act("a1", "na", 12, json!({"act":"assign","did":M,"role":"helpers"})),
        act("r3", "nm", 13, json!({"act":"role","role":"mine","name":"Mine","perms":["remove"]})),
        act("a2", "nm", 14, json!({"act":"assign","did":X,"role":"bouncers"})),
        act("r4", "nm", 15, json!({"act":"role","role":"ok","name":"Ok","perms":["moderate"]})),
        act("a3", "nm", 16, json!({"act":"assign","did":X,"role":"ok"})),
        // Nobody gives the owner a role.
        act("a4", "na", 17, json!({"act":"assign","did":O,"role":"helpers"})),
    ]);
    assert!(!g.defined.contains_key("x"));
    assert!(!g.defined.contains_key("mine"));
    assert!(g.defined.contains_key("ok"));
    assert!(!g.may(X, Some("member"), "remove"));
    assert!(g.may(X, Some("member"), "moderate"));
    assert!(g.held.get(O).is_none());
}

#[test]
fn a_policy_names_a_role_its_holders_and_admins_pass() {
    let g = gov(&[
        admin_a(),
        mods(json!(["moderate"])),
        act("as", "na", 11, json!({"act":"assign","did":M,"role":"mods"})),
        act("p", "na", 12, json!({"act":"policy","path":"chat/team","action":"post","who":"role:mods"})),
    ]);
    assert_eq!(g.effective("chat/team", "post", f64::INFINITY), "role:mods");
    assert!(g.passes_did("role:mods", M, Some("member")));
    assert!(g.passes_did("role:mods", A, Some("admin")));
    assert!(!g.passes_did("role:mods", X, Some("member")));
    assert!(!g.passes_did("role:mods", M, None));
}

#[test]
fn a_composed_remove_stands_above_members_and_below_admins() {
    let g = gov(&[
        admin_a(),
        act("r", "na", 10, json!({"act":"role","role":"b","name":"Bouncers","perms":["remove"]})),
        act("as", "na", 11, json!({"act":"assign","did":M,"role":"b"})),
        act("x1", "nm", 12, json!({"act":"remove","did":A})),
        act("x2", "nm", 13, json!({"act":"remove","did":X})),
    ]);
    assert_eq!(g.role(A, true).as_deref(), Some("admin"));
    assert_eq!(g.role(X, true), None);
}

#[test]
fn a_deleted_role_and_a_removed_member_hold_nothing() {
    let g = gov(&[
        admin_a(),
        mods(json!(["moderate"])),
        act("a1", "na", 11, json!({"act":"assign","did":M,"role":"mods"})),
        act("a2", "na", 12, json!({"act":"assign","did":X,"role":"mods"})),
        act("rm", "na", 13, json!({"act":"remove","did":X})),
        act("back", "na", 14, json!({"act":"added","did":X})),
        act("d", "na", 15, json!({"act":"role","role":"mods","on":false})),
    ]);
    assert!(!g.defined.contains_key("mods"));
    assert!(!g.may(M, Some("member"), "moderate"));
    assert!(!g.held.get(X).is_some_and(|h| h.contains("mods")));
}


/// APPS are named by their route — whatever the manifest lists, never a list here: every current app is taken, and
/// a name that is no app's (the control) is not.
#[test]
fn an_app_is_any_route_name_and_nothing_else() {
    let names = ["chat", "board", "note", "mail", "contact", "drive", "video", "audio", "caption"];
    let mut rows: Vec<Row> = names.iter().enumerate().map(|(i, n)| act(&format!("a{i}"), "no", i as u64 + 1, json!({"act":"app","app":n,"on":true}))).collect();
    rows.push(act("bad", "no", 99, json!({"act":"app","app":"Not An App!","on":true})));
    let g = gov(&rows);
    for n in names {
        assert_eq!(g.apps.get(n), Some(&true), "{n} added");
    }
    assert!(!g.apps.contains_key("Not An App!"), "a malformed name is refused");
}

/// A LIST of named people: a member makes it; `list:<id>` passes its people and its maker, nobody else — not even an
/// admin (the control: a role audience passes admins); and only its maker changes it.
#[test]
fn a_list_passes_its_people_and_maker_only() {
    let mk = |people: &[&str]| json!({"act":"list","list":"l1","people":people});
    let g = gov(&[
        act("1", "no", 1, json!({"act":"added","did":A})),
        act("2", "no", 2, json!({"act":"added","did":M})),
        act("3", "no", 3, json!({"act":"added","did":X})),
        act("4", "no", 4, json!({"act":"grant","did":A,"role":"admin"})),
        act("5", "nm", 5, mk(&[X])),
        // Another member changing M's list: refused.
        act("6", "na", 6, mk(&[A])),
    ]);
    let role = |d: &str| g.role(d, true);
    assert!(g.passes_did("list:l1", X, role(X).as_deref()), "listed");
    assert!(g.passes_did("list:l1", M, role(M).as_deref()), "its maker");
    assert!(!g.passes_did("list:l1", A, role(A).as_deref()), "an admin not listed does not pass a list");
    assert!(g.passes_did("admins", A, role(A).as_deref()), "control: the admin passes an admins audience");
    assert_eq!(g.lists["l1"].0, M, "the list is still its maker's");
}

#[test]
fn a_personal_space_replays_its_owners_policies_in_time() {
    // A personal space: the owner's acts only (its first owner is the account), its groups as `who`.
    let g = gov(&[
        act("1", "no", 10, json!({"act":"policy","path":"","action":"comment","who":"followers"})),
        act("2", "no", 20, json!({"act":"policy","path":"text","action":"comment","who":"friends"})),
        act("3", "no", 30, json!({"act":"policy","path":"text","action":"comment","who":"inherit"})),
    ]);
    assert_eq!(g.policy_at("text", "comment", 15.0), None, "nothing at the app's path yet");
    assert_eq!(g.effective("text", "comment", 15.0), "followers", "inherited from the space");
    assert_eq!(g.effective("text", "comment", 25.0), "friends", "the app's own, while it was set");
    assert_eq!(g.effective("text", "comment", 35.0), "followers", "inherit: the space's again");
    assert_eq!(g.effective("text", "comment", 5.0), "members", "control: before any act, the built-in default");
}

#[test]
fn no_space_role_passes_a_personal_group() {
    for who in PERSONAL_WHO {
        assert!(valid_who(who), "{who} is a valid who");
        assert!(!passes(who, Some("owner")), "{who}: not by a role, even the owner's");
    }
    assert!(passes("members", Some("member")), "control: a member passes members");
}

#[test]
fn a_signals_own_action_takes_a_policy_and_an_unknown_one_does_not() {
    let g = gov(&[
        act("1", "no", 1, json!({"act":"policy","path":"text","action":"save","who":"admins"})),
        act("2", "no", 2, json!({"act":"policy","path":"text","action":"teleport","who":"admins"})),
    ]);
    assert_eq!(g.policy_at("text", "save", 1e15), Some("admins"), "a signal's action (save) is a policy action");
    assert_eq!(g.policy_at("text", "teleport", 1e15), None, "control: an action no one declared is dropped");
}

#[test]
fn every_interaction_the_pages_catalog_names_is_an_action_here() {
    // `packages/signals.js` declares each interaction's policy action (`action: "…"`); a policy for one this list lacks
    // would be dropped at replay — the two must not drift.
    let src = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../packages/signals.js")).expect("the catalog");
    let named: Vec<&str> = src.split("action: \"").skip(1).filter_map(|r| r.split('"').next()).collect();
    assert!(named.len() >= 6, "the catalog's actions found: {named:?}");
    for a in &named {
        assert!(*a == "read" || ACTIONS.contains(a), "the catalog names `{a}`, which is not a policy action here");
    }
}

#[test]
fn a_clock_behind_drops_an_act_a_causal_time_keeps_it() {
    // The owner makes A an admin at 1000 (the owner's clock). A saw it, then removed M — but A's clock is 300 behind.
    let grant = act("g", "no", 1000, json!({"act":"grant","did":A,"role":"admin"}));
    // Timed by A's own clock (700): replayed BEFORE the grant, when A was a plain member — dropped.
    let g = gov(&[grant.clone(), act("r", "na", 700, json!({"act":"remove","did":M}))]);
    assert_eq!(g.role(M, true).as_deref(), Some("member"), "the wall-clock time puts the removal before the grant");
    // Timed past what A had seen (`ordering`'s dag: max(now, latest seen + 1) = 1001), naming it: counted.
    let g = gov(&[grant, act("r", "na", 1001, json!({"act":"remove","did":M,"deps":["g"]}))]);
    assert_eq!(g.role(M, true), None);
}

#[test]
fn a_level_group_admits_by_level_and_stays_private() {
    let pol = act("1", "no", 1, json!({"act":"policy","path":"","action":"join","who":"level:pro"}));
    let join = act("2", "no", 2, json!({"act":"admitted","code":"level","did":X}));
    let g = gov(&[pol.clone(), join.clone()]);
    assert!(g.roster.contains(X), "a level admission counts under a level join policy");
    assert!(!g.is_public(), "a level group is not public");
    // Without the level policy, "level" admits no one; an unknown level is no policy at all.
    assert!(!gov(&[join.clone()]).roster.contains(X));
    let bad = act("1", "no", 1, json!({"act":"policy","path":"","action":"join","who":"level:gold"}));
    assert!(!gov(&[bad, join]).roster.contains(X));
}

#[test]
fn any_member_takes_out_a_lapsed_member_who_may_come_back() {
    let pol = act("1", "no", 1, json!({"act":"policy","path":"","action":"join","who":"level:vip"}));
    let a_in = act("2", "no", 2, json!({"act":"admitted","code":"level","did":A}));
    let x_in = act("3", "no", 3, json!({"act":"admitted","code":"level","did":X}));
    let lapse = act("4", "na", 4, json!({"act":"lapsed","did":X}));
    let g = gov(&[pol.clone(), a_in.clone(), x_in.clone(), lapse.clone()]);
    assert!(!g.roster.contains(X), "a member (A) took X out");
    assert!(!g.bans.contains(X), "a lapse is not a ban");
    // X contributes again: admitted again.
    let back = act("5", "no", 5, json!({"act":"admitted","code":"level","did":X}));
    assert!(gov(&[pol.clone(), a_in.clone(), x_in.clone(), lapse.clone(), back]).roster.contains(X));
    // Not a member (M was never admitted): refused. Nobody lapses the owner.
    let m_lapse = act("4", "nm", 4, json!({"act":"lapsed","did":X}));
    assert!(gov(&[pol.clone(), a_in.clone(), x_in.clone(), m_lapse]).roster.contains(X));
    let o_lapse = act("4", "na", 4, json!({"act":"lapsed","did":O}));
    assert!(gov(&[pol, a_in, x_in, o_lapse]).roster.contains(O));
}

#[test]
fn a_level_is_what_runs_today_as_a_month() {
    let d = 86_400_000.0;
    let now = 100.0 * d + 5.0;
    // 6 over 30 days from today: 6/month — PRO. 10 over 7 days, two days ago: 42.86/month — VIP.
    assert_eq!(level_from(r#"[{"at":8640000000,"amount":6,"days":30}]"#, now), ("pro", 6.0));
    assert_eq!(level_from(&format!(r#"[{{"at":{},"amount":10,"days":7}}]"#, 98.0 * d), now).0, "vip");
    // Ran out yesterday (one day from 99): free. Nothing: free. Two that add up (3 + 3 a month): PRO.
    assert_eq!(level_from(&format!(r#"[{{"at":{},"amount":30,"days":1}}]"#, 99.0 * d), now).0, "free");
    assert_eq!(level_from("[]", now).0, "free");
    assert_eq!(level_from(&format!(r#"[{{"at":{0},"amount":3,"days":30}},{{"at":{0},"amount":3,"days":30}}]"#, 90.0 * d), now).0, "pro");
    assert!(level_reaches("vip", "pro") && level_reaches("pro", "pro") && !level_reaches("pro", "vip") && !level_reaches("free", "pro"));
}

#[test]
fn a_lapse_counts_only_in_a_level_group_and_never_against_an_admin() {
    // An ORDINARY space: a member's `lapsed` against another member, or an admin, counts for nothing.
    let a_in = act("1", "no", 1, json!({"act":"added","did":A}));
    let m_in = act("2", "no", 2, json!({"act":"added","did":M}));
    let lapse = act("3", "nm", 3, json!({"act":"lapsed","did":A}));
    assert!(gov(&[a_in.clone(), m_in.clone(), lapse.clone()]).roster.contains(A), "not a level group: refused");
    // A LEVEL GROUP: an admin is never lapsed; a member is.
    let pol = act("0", "no", 0, json!({"act":"policy","path":"","action":"join","who":"level:pro"}));
    let admin = act("2b", "no", 2, json!({"act":"grant","did":A,"role":"admin"}));
    assert!(gov(&[pol.clone(), a_in.clone(), m_in.clone(), admin, lapse]).roster.contains(A), "an admin: refused");
    let lapse_m = act("3", "na", 3, json!({"act":"lapsed","did":M}));
    assert!(!gov(&[pol, a_in, m_in, lapse_m]).roster.contains(M));
    assert!(!level_reaches("vip", "gold") && !level_reaches("free", "gold"), "an unknown level is reached by nobody");
}

/// THE ONE STAMP (`Gov::stamp`, the page's and the node's): deps = the counted heads, newest first; `at` past the latest
/// counted time, never following a clock far ahead; an act's own `at` kept. `missing`: ids named but not held.
#[test]
fn stamp_names_the_heads_and_moves_past_the_latest_time() {
    use serde_json::json;
    let mut g = Gov::default();
    g.counted = vec![json!({ "id": "a", "at": 100.0, "deps": [] }), json!({ "id": "b", "at": 200.0, "deps": ["a"] }), json!({ "id": "c", "at": 9.0e12, "deps": [] })];
    let v = g.stamp(json!({ "act": "admitted", "did": "d" }), 150.0);
    assert_eq!(v["deps"], json!(["c", "b"]), "heads only, newest first");
    assert_eq!(v["at"], json!(201.0), "just past the latest — the clock far ahead not followed");
    assert_eq!(g.stamp(json!({ "act": "x" }), 5000.0)["at"], json!(5000.0), "now, when now is later");
    assert_eq!(g.stamp(json!({ "act": "x", "at": 42.0 }), 5000.0)["at"], json!(42.0), "its own time kept");
    let have: BTreeSet<String> = ["b".to_string(), "c".to_string()].into();
    assert_eq!(g.missing(&have), vec!["a".to_string()]);
}

#[test]
fn a_person_enters_by_itself_with_a_proof_the_acts_admit() {
    let invite = act("i", "no", 1, json!({"act":"invite","code":"abcd-efgh","uses":1}));
    // A CODE, bound to X's DID: X enters; the same proof names nobody else.
    let p = join_proof("abcd-efgh", X);
    let g = gov(&[invite.clone()]);
    assert!(g.admits(X, &json!({"join":"code","p":p}), 2.0).is_ok());
    assert!(g.admits(M, &json!({"join":"code","p":p}), 2.0).is_err(), "seen in the clear, it lets nobody else in");
    assert!(g.admits(X, &json!({"join":"code","p":join_proof("wrong-code", X)}), 2.0).is_err());
    // X's own `join` act: listed, the code's one use spent — a second person's proof then fails.
    let joined = gov(&[invite.clone(), act("j", "nx", 2, json!({"act":"join","join":"code","p":p}))]);
    assert!(joined.roster.contains(X));
    assert!(joined.admits(M, &json!({"join":"code","p":join_proof("abcd-efgh", M)}), 3.0).is_err(), "uses spent");
    // Control: the same act with no invite in force counts for nothing.
    assert!(!gov(&[act("j", "nx", 2, json!({"act":"join","join":"code","p":p}))]).roster.contains(X));
    // The OPEN door: only once the owner set it.
    assert!(gov(&[]).admits(X, &json!({"join":"open"}), 2.0).is_err());
    let open = gov(&[act("p", "no", 1, json!({"act":"policy","path":"","action":"join","who":"anyone"}))]);
    assert!(open.admits(X, &json!({"join":"open"}), 2.0).is_ok());
    // Never the banned.
    let banned = gov(&[
        act("p", "no", 1, json!({"act":"policy","path":"","action":"join","who":"anyone"})),
        act("b", "no", 2, json!({"act":"ban","did":X})),
    ]);
    assert!(banned.admits(X, &json!({"join":"open"}), 3.0).is_err());
    // A join act naming SOMEONE ELSE counts for nothing.
    assert!(!open_with(&[act("j", "nm", 2, json!({"act":"join","did":X,"join":"open"}))]).roster.contains(X));
}

fn open_with(more: &[Row]) -> Gov {
    let mut rows = vec![act("p", "no", 1, json!({"act":"policy","path":"","action":"join","who":"anyone"}))];
    rows.extend_from_slice(more);
    gov(&rows)
}

#[test]
fn an_entry_is_judged_the_same_whenever_it_is_read() {
    let invite = act("i", "no", 1, json!({"act":"invite","code":"abcd-efgh","uses":1,"expires":50}));
    let p = json!({"join":"code","p": join_proof("abcd-efgh", X)});
    // An expired code admits nobody now (one who entered by it is listed by its own `join` act meanwhile).
    let g = gov(&[invite.clone()]);
    assert!(g.admits(X, &p, 100.0).is_err() && g.admits(X, &p, 10.0).is_ok());
    // A REMOVED member: back only by an invite — not by the open door.
    let removed = open_with(&[act("a", "no", 2, json!({"act":"added","did":X})), act("r", "no", 3, json!({"act":"remove","did":X}))]);
    assert!(removed.admits(X, &json!({"join":"open"}), 4.0).is_err());
    assert!(removed.ever_listed.contains(X) && removed.ever_out.contains(X) && removed.may_be_taken_out(X));
    // A listed member is never taken out by a member's commit; a stray (never listed) is.
    let listed = gov(&[act("a", "no", 2, json!({"act":"added","did":M}))]);
    assert!(!listed.may_be_taken_out(M) && listed.may_be_taken_out("did:stray"));
}

#[test]
fn one_permission_table_and_roles_over_time() {
    assert_eq!(act_need(&json!({"act":"grant"})), Some("grant"));
    assert_eq!(act_need(&json!({"act":"policy","action":"read"})), Some("grant"), "who reads: the owner's");
    assert_eq!(act_need(&json!({"act":"policy","action":"post"})), Some("apps"));
    assert_eq!(act_need(&json!({"act":"reject"})), Some("invite"));
    assert_eq!(act_need(&json!({"act":"leave"})), None, "one's own act");
    // An admin's policy on who READS: refused by the table (the owner's alone) — the replay's own arm reads it.
    let g = gov(&[
        act("g", "no", 1, json!({"act":"grant","did":A,"role":"admin"})),
        act("p", "na", 2, json!({"act":"policy","path":"","action":"read","who":"anyone"})),
        act("q", "na", 3, json!({"act":"policy","path":"","action":"post","who":"admins"})),
    ]);
    assert_eq!(g.counted.iter().filter(|a| a["act"] == "policy").count(), 1, "the read policy refused, the post one counted");
    // Who held what WHEN.
    assert_eq!(g.role_at(A, 0.5), None);
    assert_eq!(g.role_at(A, 1.0), Some("admin"));
    assert_eq!(g.role_at(O, 99.0), Some("owner"));
    let t = gov(&[act("t", "no", 5, json!({"act":"transfer","did":M})), act("m", "no", 1, json!({"act":"added","did":M}))]);
    assert_eq!((t.role_at(M, 2.0), t.role_at(M, 5.0), t.role_at(O, 5.0)), (Some("member"), Some("owner"), Some("admin")));
}

#[test]
fn who_may_take_whom_out_is_the_replays_own_rule() {
    let g = gov(&[act("g", "no", 1, json!({"act":"grant","did":A,"role":"admin"})), act("m", "no", 2, json!({"act":"added","did":M}))]);
    assert!(g.may_take_out(O, A) && g.may_take_out(A, M), "the owner an admin, an admin a member");
    assert!(!g.may_take_out(A, O) && !g.may_take_out(M, A) && !g.may_take_out(A, A), "never upward, never oneself");
    // The replay judges the act by the same rule: an admin's removal of the owner counts for nothing.
    let r = gov(&[act("g", "no", 1, json!({"act":"grant","did":A,"role":"admin"})), act("x", "na", 2, json!({"act":"remove","did":O}))]);
    assert_eq!(r.role(O, true).as_deref(), Some("owner"));
}

/// WHOSE CARDS the keys' check needs: the listed, the owner, and everyone an act moved — one put out is found too (the
/// node read only the listed and the owner, 10-19).
#[test]
fn check_dids_is_the_listed_the_owner_and_everyone_an_act_moved() {
    let acts = vec![serde_json::json!({ "act": "added", "did": "did:x" }), serde_json::json!({ "act": "remove", "did": "did:gone" }), serde_json::json!({ "act": "join", "by": "did:j" }), serde_json::json!({ "act": "role", "did": "did:r" })];
    let got = crate::check_dids(&["did:a".into()], "did:o", &acts);
    assert_eq!(got, vec!["did:a", "did:gone", "did:j", "did:o", "did:x"], "a role act moves nobody");
}

/// A COMPOSED ROLE AS IT WAS (`passes_did_at`, 10-20): an editor's edit made while they held the role stands after it is
/// taken back — judged by the role then, not now; and a role deleted is held by nobody from then.
#[test]
fn a_role_held_then_passes_then_and_not_after_it_is_taken_back() {
    let g = gov(&[
        admin_a(),
        act("am", "na", 2, json!({"act":"added","did":M})),
        act("ax", "na", 3, json!({"act":"added","did":X})),
        mods(json!(["post"])),
        act("as", "na", 11, json!({"act":"assign","did":M,"role":"mods"})),
        act("un", "na", 20, json!({"act":"assign","did":M,"role":"mods","on":false})),
        act("as2", "na", 21, json!({"act":"assign","did":X,"role":"mods"})),
        act("del", "na", 30, json!({"act":"role","role":"mods","on":false})),
    ]);
    let ts = |did: &str| [10.0, 11.0, 15.0, 20.0, 25.0, 30.0, 35.0].map(|t| g.passes_did_at("role:mods", did, t));
    assert_eq!(ts(M), [false, true, true, false, false, false, false], "M: from its assign to its taking back");
    assert_eq!(ts(X), [false, false, false, false, true, false, false], "X: from its assign to the role's deletion");
    assert!(!g.passes_did("role:mods", M, Some("member")), "now: M no longer");
}

/// A JOIN BY A CODE, SEEN FROM OUTSIDE: the invite is never public, so the join alone lists nobody; the owner's vouch does.
fn public_join() -> (Row, Row, Row) {
    let invite = act("i", "no", 1, json!({ "act": "invite", "code": "c1", "expires": 100 }));
    let join = act("j", "nx", 5, json!({ "act": "join", "join": "code", "p": join_proof("c1", X) }));
    let inside = gov(&[invite.clone(), join.clone()]);
    let v = vouch(inside.counted.last().unwrap()).expect("a join");
    assert!(!v.to_string().contains("c1") && v.get("p").is_none(), "names no code: {v}");
    (invite, join, Row { id: "v".into(), value: v.to_string(), writer: Some("no".into()) })
}

#[test]
fn an_owners_vouch_lists_a_joiner_for_a_reader_without_the_invite() {
    let (invite, join, vouched) = public_join();
    assert!(!gov(&[join.clone()]).roster.contains(X), "control: the join alone");
    let g = gov(&[join.clone(), vouched.clone()]);
    assert!(g.roster.contains(X) && g.role_at(X, 5.0) == Some("member") && g.role_at(X, 4.0).is_none());
    // The joiner's device is not known yet (a reader outside learns it from the list), or its feed is not read.
    let unknown = Row { writer: Some("??".into()), ..join.clone() };
    assert!(gov(&[unknown, vouched.clone()]).roster.contains(X) && gov(&[vouched.clone()]).roster.contains(X));
    // The owner's copy of a join that was sealed: written by the owner's device.
    assert!(gov(&[Row { writer: Some("no".into()), ..join.clone() }, vouched.clone()]).roster.contains(X));
    // A member judges the join itself: the replay is the same with the vouch and without.
    let (with, without) = (gov(&[invite.clone(), join.clone(), vouched]), gov(&[invite, join]));
    assert_eq!((&with.counted, &with.roster, &with.ever_listed), (&without.counted, &without.roster, &without.ever_listed));
}

#[test]
fn only_the_owner_vouches() {
    let (_, join, vouched) = public_join();
    for node in ["na", "nm", "nx", "??"] {
        assert!(!gov(&[join.clone(), Row { writer: Some(node.into()), ..vouched.clone() }]).roster.contains(X), "{node}");
    }
    let admin = act("g", "no", 1, json!({ "act": "grant", "did": A, "role": "admin" }));
    assert!(!gov(&[admin, join.clone(), Row { writer: Some("na".into()), ..vouched.clone() }]).roster.contains(X), "an admin's");
    // A member's own join copied with a code it does not have: no vouch, not listed.
    let forged = act("f", "nm", 6, json!({ "act": "join", "join": "code", "p": join_proof("c1", X) }));
    assert!(!gov(&[join, vouched, forged]).roster.contains(M));
}

#[test]
fn a_vouch_never_brings_back_who_was_put_out() {
    let (invite, join, vouched) = public_join();
    for out in [json!({ "act": "remove", "did": X }), json!({ "act": "ban", "did": X })] {
        // Put out after, or before, the join: out either way, wherever the vouch is.
        assert!(!gov(&[join.clone(), vouched.clone(), act("r", "no", 9, out.clone())]).roster.contains(X));
        assert!(!gov(&[join.clone(), vouched.clone(), act("r", "no", 2, out)]).roster.contains(X));
    }
    let left = act("l", "nx", 9, json!({ "act": "leave" }));
    assert!(!gov(&[join.clone(), vouched.clone(), left]).roster.contains(X));
    // The invite known here and revoked before the join: it decides, not the vouch.
    let revoked = act("k", "no", 3, json!({ "act": "revoke-invite", "code": "c1" }));
    assert!(!gov(&[invite, revoked, join, vouched]).roster.contains(X));
}

#[test]
fn a_space_handed_on_keeps_its_vouches_and_its_new_owner_vouches_for_older_joins() {
    let (_, join, vouched) = public_join();
    let handed = act("t", "no", 8, json!({ "act": "transfer", "did": A }));
    assert!(gov(&[join.clone(), vouched.clone(), handed.clone()]).roster.contains(X), "the first owner's, made while theirs");
    let by_a = Row { writer: Some("na".into()), ..vouched.clone() };
    assert!(gov(&[join.clone(), by_a.clone(), handed.clone()]).roster.contains(X), "the new owner's, for a join before");
    assert!(!gov(&[join.clone(), by_a]).roster.contains(X), "control: never handed on");
    // One who handed it on vouches for nobody after.
    let late = act("j2", "nm", 9, json!({ "act": "join", "join": "code", "p": join_proof("c2", M) }));
    let v = act("v2", "no", 9, json!({ "act": "vouched", "did": M, "join": "j2" }));
    assert!(!gov(&[handed, late, v]).roster.contains(M));
}

/// WHAT A PERSON WROTE WHILE IN STAYS after they are put out (12-25, live v472: a removed person's messages and posts
/// gone from every page, judged by the role held NOW — none): judged by the roles they held when put out, a composed one
/// too — never above them, and only for one who is out.
#[test]
fn one_put_out_is_judged_by_the_roles_they_left_with() {
    let acts = |out: &str| {
        gov(&[
            act("a", "no", 1, json!({"act":"added","did":M})),
            act("b", "no", 1, json!({"act":"added","did":X})),
            act("r", "no", 2, json!({"act":"role","role":"mods","name":"Mods","perms":["moderate"]})),
            act("s", "no", 3, json!({"act":"assign","did":M,"role":"mods","on":true})),
            act("o", "no", 9, json!({"act":out,"did":M})),
        ])
    };
    for out in ["remove", "ban"] {
        let g = acts(out);
        assert!(g.role(M, true).is_none(), "{out}: no role now");
        assert!(g.passes_did_stood("members", M) && g.passes_did_stood("role:mods", M), "{out}: as a member with the role, then");
        assert!(!g.passes_did_stood("admins", M) && !g.passes_did_stood("owner", M), "{out}: never above it");
        assert!(!g.passes_did_stood("members", X), "one who is in: judged by the role held now");
        assert!(!g.passes_did_stood("members", A), "never listed");
    }
}

/// AN ACT IS ITS WRITER'S WORD: another's row under its key is another act, judged as theirs, and takes nothing from it.
/// The same act written twice — its public copy — counts once.
#[test]
fn another_writers_row_of_a_key_is_another_act() {
    let grant = act("g", "no", 1, json!({"act":"grant","did":A,"role":"admin"}));
    let over = act("g", "nm", 2, json!({"act":"list","list":"l","people":["did:x"]}));
    for rows in [vec![grant.clone(), over.clone()], vec![over.clone(), grant.clone()]] {
        let g = gov(&rows);
        assert_eq!(g.role(A, true).as_deref(), Some("admin"), "the owner's stands");
        assert_eq!((g.counted.len(), g.written.len()), (2, 2), "the member's own list counts beside it");
        assert_eq!(g.written[0], grant.value);
    }
    // Its copy, by the owner's device: once.
    let ban = act("b", "na", 3, json!({"act":"ban","did":M}));
    let g = gov(&[grant.clone(), ban.clone(), Row { writer: Some("no".into()), ..ban.clone() }]);
    assert_eq!(g.counted.len(), 2);
    assert_eq!(g.counted[1]["by"], json!(A), "its author's");
    // The same words by one who may not: never the act.
    let g = gov(&[Row { writer: Some("nm".into()), ..grant.clone() }, grant.clone()]);
    assert_eq!((g.counted.len(), g.counted[0]["by"].clone()), (1, json!(O)));
}

/// WRITTEN AFTER A ROLE WAS TAKEN, DATED BEFORE: the act that takes the role names the person's acts that counted then
/// (`stamp`), so one that was not there is judged by what they may do since. CONTROLS: what they did while an admin stands;
/// without `stood` the given time decides, as before; what a member may do they still may.
#[test]
fn an_act_dated_before_a_role_was_taken_counts_only_if_it_stood_then() {
    let grant = act("g", "no", 1, json!({"act":"grant","did":A,"role":"admin"}));
    let ban = act("b", "na", 2, json!({"act":"ban","did":"did:y"}));
    let join = act("p", "no", 3, json!({"act":"policy","path":"","action":"join","who":"anyone"}));
    let seen = [grant.clone(), ban.clone(), join.clone()];
    let late = act("l", "na", 2, json!({"act":"ban","did":M}));
    let again = Row { value: json!({"act":"ban","did":X,"at":2}).to_string(), ..ban.clone() };
    for v in [json!({"act":"grant","did":A,"role":"member"}), json!({"act":"remove","did":A})] {
        let taken = gov(&seen).stamp(v, 10.0);
        assert_eq!(taken["stood"][A].as_array().map(Vec::len), Some(1));
        let row = |v: &Value| Row { id: "t".into(), value: v.to_string(), writer: Some("no".into()) };
        let mut rows = seen.to_vec();
        rows.push(row(&taken));
        assert!(gov(&rows).bans.contains("did:y"), "control: what stood stands");
        rows.push(late.clone());
        let g = gov(&rows);
        assert_eq!((g.bans.contains("did:y"), g.bans.contains(M)), (true, false));
        // The same key written again with other words is not the act that stood.
        assert!(!gov(&[grant.clone(), again.clone(), join.clone(), row(&taken)]).bans.contains(X));
        // Control: an act from before `stood`.
        let mut old = taken.clone();
        old.as_object_mut().unwrap().remove("stood");
        assert!(gov(&[grant.clone(), row(&old), late.clone()]).bans.contains(M));
    }
    // A member's own right, dated back: it counts, after.
    let taken = gov(&seen).stamp(json!({"act":"grant","did":A,"role":"member"}), 10.0);
    let add = act("n", "na", 2, json!({"act":"added","did":"did:n"}));
    let g = gov(&[grant, join, act("t", "no", 10, taken), add]);
    assert!(g.roster.contains("did:n"));
}

/// Who says where another's acts stood: only an act that counts and takes a role from them. And one handing the space on
/// says it of their own.
#[test]
fn stood_holds_only_from_an_act_that_took_the_role() {
    let grant = act("g", "no", 1, json!({"act":"grant","did":A,"role":"admin"}));
    let ban = act("b", "na", 2, json!({"act":"ban","did":"did:y"}));
    // A member's removal of the admin counts for nothing, nor does what it says; an admin's change of a role A does not hold.
    let by_member = act("x", "nm", 5, json!({"act":"remove","did":A,"stood":{A:[]}}));
    let by_role = act("r", "no", 5, json!({"act":"role","role":"r1","name":"R","perms":[],"stood":{A:[]}}));
    let g = gov(&[grant.clone(), ban.clone(), by_member, by_role]);
    let bans: Vec<&Value> = g.counted.iter().filter(|a| a["act"] == "ban").collect();
    assert_eq!((bans.len(), bans[0]["at"].clone()), (1, json!(2)), "where it was");
    // THE SPACE HANDED ON: the owner's acts before it stand, another dated before it does not.
    let handed = gov(&[grant.clone()]).stamp(json!({"act":"transfer","did":M}), 10.0);
    assert_eq!(handed["stood"][O].as_array().map(Vec::len), Some(1));
    let row = Row { id: "t".into(), value: handed.to_string(), writer: Some("no".into()) };
    let g = gov(&[grant, row, act("back", "no", 5, json!({"act":"transfer","did":X}))]);
    assert_eq!((g.owner.as_deref(), g.role(A, true).as_deref()), (Some(M), Some("admin")));
}

/// A role composed and taken back, or changed: whoever held it. A list read short says nothing of where acts stood.
#[test]
fn stood_is_said_of_every_holder_and_never_from_a_short_list() {
    let rows = [
        act("r", "no", 1, json!({"act":"role","role":"mod","name":"Mod","perms":["remove"]})),
        act("s", "no", 2, json!({"act":"assign","did":M,"role":"mod"})),
        act("k", "nm", 3, json!({"act":"ban","did":"did:y"})),
    ];
    let g = gov(&rows);
    for v in [json!({"act":"assign","did":M,"role":"mod","on":false}), json!({"act":"role","role":"mod","on":false}), json!({"act":"role","role":"mod","name":"Mod","perms":[]})] {
        let taken = g.stamp(v, 10.0);
        assert_eq!(taken["stood"][M].as_array().map(Vec::len), Some(1), "{taken}");
        let mut all = rows.to_vec();
        all.push(Row { id: "t".into(), value: taken.to_string(), writer: Some("no".into()) });
        all.push(act("late", "nm", 3, json!({"act":"ban","did":X})));
        let after = gov(&all);
        assert_eq!((after.bans.contains("did:y"), after.bans.contains(X)), (true, false));
    }
    let mut short = rows.to_vec();
    short.push(act("d", "no", 4, json!({"act":"app","app":"board","on":true,"deps":["nowhere"]})));
    assert!(gov(&short).stamp(json!({"act":"remove","did":M}), 10.0).get("stood").is_none());
    assert!(g.stamp(json!({"act":"policy","path":"","action":"join","who":"ask"}), 10.0).get("stood").is_none(), "takes nothing from anyone");
}
