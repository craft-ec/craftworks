//! What the node and its delegates say, as JSON the page reads.
use super::*;

/// An identity answer, for the page.
pub fn answer_json(a: &Answer) -> Value {
    match a {
        Answer::Unlocked { public, did, data } => {
            json!({ "unlocked": { "member": hex(public), "did": hex(did), "data": data.map(|d| hex(&d)) } })
        }
        Answer::WrongPin { tries_left } => json!({ "wrongPin": { "triesLeft": tries_left } }),
        Answer::Locked => json!({ "locked": true }),
        Answer::LoggedOut => json!({ "loggedOut": true }),
        Answer::Signed { sig } => json!({ "signed": hex(sig) }),
        Answer::Handed { seed, did, data } => {
            json!({ "handed": { "seed": hex(seed), "did": hex(did), "data": data.map(|d| hex(&d)) } })
        }
        Answer::Granted { tables } => json!({ "granted": tables }),
        Answer::Grants { list } => {
            json!({ "grants": list.iter().map(|(app, t)| json!({ "app": wire::contract_id(*app).encode(), "table": t })).collect::<Vec<_>>() })
        }
        Answer::Revoked => json!({ "revoked": true }),
        Answer::Refused(why) => json!({ "refused": format!("{why:?}") }),
        Answer::TableKey { key } => json!({ "tableKey": hex(key) }),
        Answer::MlsSaved => json!({ "mlsSaved": true }),
        Answer::MlsState { state } => json!({ "mlsState": state.as_ref().map(|s| hex(s)) }),
        Answer::TableKeyAt { epoch, key } => json!({ "tableKey": hex(key), "epoch": epoch }),
        Answer::InboxKey { public } => json!({ "inboxKey": hex(public) }),
        Answer::SpaceMember {
            seed,
            public,
            credential,
        } => json!({ "spaceMember": {
            "seed": hex(seed), "public": hex(public), "credential": hex(credential),
        } }),
        Answer::DeviceMember { seed } => json!({ "deviceMember": { "seed": hex(seed) } }),
        Answer::DeviceCred { cred } => json!({ "deviceCred": cred.as_ref().map(|c| hex(c)) }),
        Answer::DataPendingIs { pending } => json!({ "dataPending": pending.map(|(d, seq)| json!({ "data": hex(&d), "seq": seq })) }),
        Answer::Trace { lines } => json!({ "trace": { "lines": lines } }),
        Answer::Accounts { dids } => json!({ "accounts": dids.iter().map(|d| account::did(d)).collect::<Vec<_>>() }),
        Answer::Parked { builds } => json!({ "parked": builds.iter().map(|(b, dids)| json!({ "prior": b, "accounts": dids.as_ref().map(|d| d.iter().map(|x| account::did(x)).collect::<Vec<_>>()) })).collect::<Vec<_>>() }),
        Answer::InUse { priors } => json!({ "inUse": priors }),
        Answer::FirstReads { wanted } => json!({ "firstReads": wanted.iter().map(|id| hex(id)).collect::<Vec<_>>() }),
        // WHAT THE NODE DECIDED (`Decide`, G2c): as of its last round — `writing`, the mark (null: none to write with);
        // `wanted`, the first reads its door waits on this page for (answered at once, then asked again).
        // `follow`: what its door holds from this page's word that can change — the page follows it for the node.
        // `members`: the member ids the group's tree places as the node last merged it (G2c 3b — the page shows them).
        // `generations`: the numbers of its tree's generations the identity holds (G2c 3d — the page shows them; it holds
        // no tree).
        // `accounts`: the accounts (DIDs) its tree places, from the node's whole picture (G2c 3e — whose keys are current).
        Answer::Decided { seq, placed, writing, why, wanted, follow, members, generations, accounts, carry } => {
            json!({ "decided": { "seq": seq, "placed": placed, "writing": writing, "why": why, "wanted": wanted.iter().map(|id| hex(id)).collect::<Vec<_>>(), "follow": follow.iter().map(|id| hex(id)).collect::<Vec<_>>(), "members": members.iter().map(|id| hex(id)).collect::<Vec<_>>(), "generations": generations, "accounts": accounts, "carry": carry } })
        }
        // A words login's escrows held by the identity (G2c 3d).
        Answer::EscrowsHeld { n } => json!({ "escrowsHeld": n }),
        // The account's channel as a rotation moves it, judged by the node (G2c 3d): its rows, or why not yet.
        Answer::ChannelCleaned { rows, why } => json!({ "channelCleaned": { "rows": rows, "why": why } }),
        // THE NODE's WRITES THIS PAGE CARRIES (interim, `Carried`): each as the node put it — PUT here as it is
        // (`frames_carry`), said done once the node acknowledged it.
        Answer::Kept { kept, all, most } => json!({ "kept": kept, "all": all, "most": most }),
        Answer::Carry { puts } => json!({ "carry": puts.iter().map(|c| json!({ "id": hex(&c.id), "kind": c.kind, "params": hex(&c.params), "state": hex(&c.state) })).collect::<Vec<_>>() }),
        Answer::HandedNames { names, old } => json!({ "handedNames": { "names": names.map(|n| hex(&n)), "old": old.iter().map(|o| hex(o)).collect::<Vec<_>>() } }),
        Answer::Upkeep {
            wakeups,
            inbox,
            inbox_len,
            now,
            codes,
            groups,
            stale,
            decided,
            round_at,
            next,
            account_tree,
            dropped,
        } => json!({ "upkeep": {
            "wakeups": wakeups, "inbox": inbox.map(|i| hex(&i)), "inboxLen": inbox_len, "now": now, "codes": codes.map(|c| hex(&c)),
            "groups": groups.iter().map(|(s, e, st)| json!({ "space": hex(s), "epoch": e, "state": hex(st) })).collect::<Vec<_>>(),
            "stale": stale.iter().map(|s| hex(s)).collect::<Vec<_>>(),
            "roundAt": round_at,
            "next": next,
            "accountTree": account_tree,
            "dropped": dropped,
            "decided": decided.iter().map(|d| json!({ "space": hex(&d.space), "did": d.did, "q": hex(&d.q), "at": d.at, "step": d.step, "why": d.why, "seq": d.seq })).collect::<Vec<_>>(),
        } }),
        Answer::HandedSpaces { spaces } => {
            json!({ "handedSpaces": spaces.iter().map(|(id, st, eps)| json!({
            "space": hex(id), "mls": st.as_ref().map(|s| hex(s)),
            "epochs": eps.iter().map(|(e, s)| json!([e, hex(s)])).collect::<Vec<_>>(),
        })).collect::<Vec<_>>() })
        }
        Answer::Opened { items } => {
            json!({ "opened": items.iter().map(|i| i.as_ref().map(|b| hex(b))).collect::<Vec<_>>() })
        }
        Answer::EpochSecrets { epochs } => json!({ "epochs": epochs.iter().map(|(e, s)| json!([e, hex(s)])).collect::<Vec<_>>() }),
        Answer::Retired1 | Answer::Retired2 | Answer::Retired3 | Answer::Retired4 => json!({}),
        Answer::HandedKeys { mls, epochs } => json!({ "handedKeys": {
            "mls": mls.as_ref().map(|s| hex(s)),
            "epochs": epochs.iter().map(|(e, s)| json!([e, hex(s)])).collect::<Vec<_>>(),
        } }),
    }
}

/// The copies delegate's answer.
pub(crate) fn copies_json(m: &[u8]) -> Value {
    use craftworks_copies::Answer as A;
    let Some((id, a)) = craftworks_copies::decode_answer(m) else { return json!({ "id": null, "answer": "unreadable", "bytes": m.len() }) };
    let a = match a {
        A::Wanted { ids } => json!({ "wanted": ids.iter().map(|i| hex(i)).collect::<Vec<_>>() }),
        A::Taken { code } => json!({ "taken": true, "code": code }),
        A::Status { known, copies, bytes, full, missing, back, waiting, stale } => json!({ "known": known, "copies": copies, "bytes": bytes, "full": full, "missing": missing, "back": back, "waiting": waiting, "stale": stale }),
        A::Refused => json!({ "refused": "Refused" }),
        A::Back { had, puts, next } => json!({ "had": had, "next": next.map(|n| hex(&n)), "puts": puts.iter().map(|p| json!({ "code": hex(&p.code), "params": hex(&p.params), "state": hex(&p.state) })).collect::<Vec<_>>() }),
    };
    json!({ "id": id, "answer": a })
}

/// What one frame from the node says, for the page. `Partial` frames say nothing yet.
pub fn describe(incoming: Incoming) -> Value {
    match incoming {
        Incoming::Partial => json!({ "kind": "partial" }),
        Incoming::Ack(AckKind::Registered(k)) => json!({ "kind": "registered", "delegate": k }),
        Incoming::Ack(AckKind::Put(k)) => json!({ "kind": "put", "key": k.to_string() }),
        Incoming::Ack(a) => json!({ "kind": "ack", "what": format!("{a:?}") }),
        Incoming::DelegateMissing { key } => json!({ "kind": "delegate-missing", "delegate": key }),
        Incoming::DelegateThrottled { said } => json!({ "kind": "throttled", "said": said }),
        Incoming::EngineBytes { delegate, msgs } => {
            let answers: Vec<Value> = msgs
                .iter()
                .map(|m| match decode_answer(m) {
                    Some((id, a)) => json!({ "id": id, "answer": answer_json(&a) }),
                    None if m.starts_with(craftworks_copies::MAGIC) => copies_json(m),
                    // An answer in ANOTHER build's layout (an earlier build asked to retire: its fields differ): its id
                    // still read — answered, though not readable here.
                    None => {
                        let id = m.strip_prefix(craftworks_identity::MAGIC).and_then(|b| b.get(..4)).map(|b| u32::from_le_bytes(b.try_into().expect("4")));
                        json!({ "id": id, "answer": "unreadable", "bytes": m.len() })
                    }
                })
                .collect();
            json!({ "kind": "identity", "delegate": delegate, "answers": answers })
        }
        Incoming::Refused(r) => json!({ "kind": "refused", "said": format!("{r:?}") }),
        Incoming::Unusable(u) => json!({ "kind": "unusable", "why": format!("{u:?}") }),
        // The node about itself (its diagnostics): its peer id, its ring location (millionths) and every
        // contract it hosts, `[id hex, size]`.
        Incoming::NodeSelf { peer_id, location, hosted } => json!({
            "kind": "node-self",
            "peer": peer_id,
            "location": location,
            "hosted": hosted.iter().map(|(id, n)| json!([hex(id), n])).collect::<Vec<_>>(),
        }),
        Incoming::Peers(p) => json!({ "kind": "peers", "peers": p.iter().map(|(id, a)| json!([id, a])).collect::<Vec<_>>() }),
        other => {
            json!({ "kind": "other", "what": format!("{other:?}").chars().take(200).collect::<String>() })
        }
    }
}
