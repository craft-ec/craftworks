//! G2c THE SIMULATION (`.claude/g2c-plan.md` §3): the REAL node — each account's identity (`identity::serve` provisions
//! it) and its delegate's entry points (`node::wakeup`, `got`, `put`, `updated`, `notified`), real `groups`/`gov`/`data` —
//! over ONE shared test network (`testnet`), driven by a SEEDED SCHEDULER that delivers each pending ask, DELAYS it,
//! DROPS it, or answers a read with an EARLIER state (a stale copy, a late answer), runs wake-ups and notifications, and
//! scripted acts. Each account has one device: its node (a page stub: in Phase 1 the page is the OLD BUILD — a v462
//! page that, while open, writes VALID key operations at random on its own picture: reconciles, enters by itself,
//! rotates). Invariants after every step:
//!
//!   I-a ONE KEY CHANGE PER REMOVAL: the nodes remove a put-out member at most once (exactly once at quiescence unless an
//!       old page did), and build at most one key change on each removal. AND ONE SALT PER REMOVAL (G2c 3e: a space's
//!       files re-key is its nodes' alone — `rekey_round`): every salt any device's `files` holds for a number `n` is
//!       the same secret, no number past the removals, and at quiescence the salt's number is the removals' count.
//!   I-b A PLACED MEMBER HOLDS EVERY KEY IT NEEDS (at quiescence): one head; every listed account's node holds the
//!       current generation and writes with it; a put-out one holds nothing of it.
//!   I-c NO MARK CLEARED BY A SHORT READ: every `write_epoch(None)` a node made was taken on a whole picture.
//!   I-d NO DECISION ON AN UN-WHOLE PICTURE: every reconcile, removal, retirement and mark a node made was taken on a
//!       whole picture (and by type: `picture::Proof`).
//!   I-e NO KEY OPERATION, HOLD OR BRIDGE ROW BY THIS BUILD's PAGE (G2c 3b): a page stub of this build asks its node
//!       (`Decide`), answers its reads and follows what it holds — the network is the same after it as before (every
//!       key operation is a node's, or an OLD-BUILD page's: `old_page`, a v465 tab still reconciling during the rollout,
//!       on a device of its own — `World::old_build`).
//!   I-o A NODE's DECIDED WRITE GOES OUT IN THE RUN THAT DECIDES IT (G2c 3c/3d.4): every account round that read its
//!       card naming no member leaves that run with the card's UPDATE in its node's outbox (or the card naming one);
//!       at rest the card of the data key the node holds names the account's member. (Account scenarios: each begins
//!       from a fresh registration's card — devices, no member.)
//!   I-n A LISTED ACCOUNT's SPACE IS NEVER SAID NOT ITS OWN (G2c 3c/3d.3): no node of an account listed (before the run,
//!       and at rest) has `not-listed` as its latest word on the space — its page forgets a space on that word alone.
//!   I-h THE MARK IS THE NODE's (G2c phase 3a): a page never moves it — an old page's `EpochWrite` (a v463/v464 page's
//!       write path, sending its own judgement) is refused and the mark stands; a page WRITES only through `Decide {
//!       why: write }`, sealing with what its identity then holds; and at rest every listed node's mark is the current
//!       generation (what a page there would seal with).
//!
//! The NEGATIVE CONTROL (`picture::SHORT_DECIDES`: a picture short only of an unread named account or by a stale state
//! judged whole — the rules `picture` replaced) must be caught within the seeds, its seed printed.

use crate::follow_tests::{blinded, person, Feed, Person, S0, SPACE};
use crate::table;
use crate::testhost::Map as Secrets;
use crate::testnet::{Net, BLOCK, DEVICES, IDLOG, PIECE, SEALED, TAIL, BAG};
use crate::upkeep::Io;
use craftworks_data as data;
use craftworks_groups as groups;
use craftworks_identity::{self as identity, hex, Host, Mandate, Request};
use ed25519_dalek::SigningKey;
use serde_json::json;
use sha2::Digest;
use std::collections::{BTreeMap, BTreeSet};

const NOW_S: u64 = 1_800_000_000;

// THE TESTS, a file per subject (`sim_tests/`). A helper several of them use is taken in here, so each sees it.
mod network;
mod pages;
mod delivery;
mod invariants;
mod scenarios;
mod account_tree;
mod account_page;
mod controls;
mod findings;
mod node_alone;
mod seeds_at_rest;
use network::{NetFaults, Node, People, Rng, Shape, World, acts_of, all_ops, dev_key, hash_of, inbox_late, inbox_named, node_copy, ops_in, push_dropped, roster, truth, world, world_shaped, write_acts, writer};
use pages::{Count, act, known_judged, page_decides, page_lands, page_looks, page_write};
use delivery::{OVER_OPS, deliver, notify, settle, wake};
pub(crate) use delivery::emit;
use invariants::{SALT0, check_step, departed_write, departures_one_record, departures_recorded, dropped_update, files_write, holds_its_history, holds_its_keys, keyops_of, letter, marks_at_rest, not_listed_said, one_key_change, one_salt, salts, versions_held};
use scenarios::{LEFT_UNRECORDED, LEFT_UNSALTED, SALTS_DIVERGED, SALT_ASKED_SEEDS, SEEDS, SEED_SALTS_DIVERGED, STEPS, Scenario, TRACING, TWO_REMOVERS, run_scenario, run_scenario_seeds, scenarios};
use account_tree::{account_act, account_check, account_settle, account_tree, channel_open, fresh_card, ops_of_channel, page_devices, run_account, run_account_seed};
use account_page::{run_account_join, run_account_page};
use controls::{CONTROL, Control, control_on, seed_range, seeds, set_control};
use findings::heads_resolved_with;
use node_alone::{LOOK_NOT_WRITE, lower_of_a_b};
use seeds_at_rest::{STALE_UNMERGED, dump};
