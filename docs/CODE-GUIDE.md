# A guide to the code

For someone reading Craftworks for the first time: what is where, which files to read first, how to build and test, and
what the short names in the comments mean. Why things are the way they are is in [ARCHITECTURE.md](ARCHITECTURE.md); how
every process starts, runs, ends and fails is in [FOUNDATION.md](FOUNDATION.md), which is long, with parts in `foundation/`: look things up in it.

## What runs where

There is no Craftworks server. Each person runs a [Freenet](https://freenet.org) node on their own machine, and three
kinds of our code run there or in the browser:

| Runs | What | Written in | Where |
|---|---|---|---|
| in the browser | **the page**: every app and everything under it | JavaScript, and Rust built to wasm | `packages/`, `core/`, `groups/`, `feed/`, `doc/` |
| in the person's node | **delegates**: programs that keep secrets. The *login program* holds this device's key, signs, and does upkeep while no page is open. A second, small one keeps copies of a person's own records | Rust built to wasm | `delegate/` (with `identity/`), `copies/` |
| in every node | **contracts**: rules for what may be stored at an address, and how two versions merge. They hold no secrets | Rust built to wasm | `contracts-src/`, `sdk/freenet-contracts/` |

The page talks only to the person's own node, over a WebSocket. The nodes talk to each other; that part is Freenet's.

## The folders

**The page**

| Folder | What it is |
|---|---|
| `wrapper/` | The first thing a browser loads: `index.html` and `boot.js`. It fetches the loader and hands over |
| `packages/` | The app, one JavaScript file per package. `loader.js` loads the others when something asks for them |
| `core/` | The page's Rust: the node's message format, questions to the login program, reading and writing tables |
| `river/` | Reading River's chat rooms (River is Freenet's own group chat) |
| `loader/` | Built files the loader's site carries |

**Rules shared by the page and the login program.** They have no network code: they are given what was read and say what
follows, so they are the easiest Rust here to read and to test.

| Folder | What it decides |
|---|---|
| `identity/` | What the login program does with this device's key: opening it by PIN, signing, what a page may ask |
| `account/` | The 12 recovery words, and the keys that come from them |
| `data/` | One person's table: how a row is sealed, saved and read back |
| `feed/` | How the rows several people wrote become one table |
| `gov/` | Who may do what in a space, worked out from its list of acts |
| `groups/` | A space's keys: who holds them, and changing them when someone leaves |
| `files/` | How a file is cut into sealed pieces and put together again |
| `reputation/`, `rules/` | Vouching, and rules several of the others share |
| `doc/` | Documents several people edit at once (Automerge) |

**Everything else**

| Folder | What it is |
|---|---|
| `sdk/` | The layer under all this. `freenet-prolly` is the tree a table is stored in; `freenet-contracts` the two basic contracts; `craftworks-sdk` the message format (`wire`), the write pipeline (`engine`) and its use by a page (`page`, `page-io`), which today publishes the app |
| `publish/` | The tool that puts a release on the network. The packages are listed in its `packages.rs`, the apps in its `apps.json` |
| `contracts/` | The built contracts a release uses, with their checksums |
| `tools/` | Checks, tests of the JavaScript, browser tests (`release-probes/`), a private test network (`cloud/`) |
| `vendor/` | Other people's code, copied in. Not ours to tidy |

The token code (`contracts-src/token`, `beacon`, `standing`, `allowance`, `pool`, `swap`; `wallet/`, `standing/`,
`beacon-step/`; `tools/token-*`; `docs/TOKEN.md`, `docs/REWARDS.md`) is switched off in releases and is being taken out.
Skip it.

## How a package works

Every file in `packages/` starts with a comment that says what it is and how it is used, then exports `start(ctx)`,
which returns what others may call. A package reaches another one by asking for it: `await ctx.require("items")`. It is
loaded the first time, then shared.

Two kinds, never mixed ([ARCHITECTURE.md §1](ARCHITECTURE.md)): a **capability** or **service** has the data and the
rules and draws nothing; an **app**, **page** or **component** draws and keeps no data of its own. So Board and Blog are
two ways of showing the same posts.

**A package in several files.** A package that has outgrown one file is cut into *parts*: `lifecycle.js` with
`lifecycle-machines.js` and `lifecycle-journal.js`. A part is a package only its own package asks for. What they share is
one plain object, `our`, made in the main file, which runs the parts in order:

- a part takes what was made before it at its top (`const { pending, flush } = our;`) and puts what it makes on `our` at its
  end (`Object.assign(our, { … })`), so the first and last lines of a part say what goes in and out;
- a value that is *replaced* while the page runs is never taken out, always read and set as `our.owner`;
- `our.name(…)` for anything else means: made by a part that runs later.

A new part is also listed in `publish/src/packages.rs` and, for the tests, in `tools/parts.mjs`. `tools/parts-check.mjs`
(the build runs it) names what a part takes and nobody gives.

Each app runs in a frame of its own and can call only what `publish/src/apps.json` lists for it (`framed`; `node tools/app-check.mjs --fix` writes it). If a new call
works in a test and fails in the app, look there first.

## Follow one post

The best first hour in this code. Read these in order, only the function named:

1. `packages/board.js` shows the page and its "Create post".
2. `packages/publisher.js`, `form`: title, text, tags, who sees it. It calls `items.submit`.
3. `packages/items.js`, `submit`: checks it, and picks where it is stored: the person's own profile, or a space.
4. `packages/content.js`, `post`: makes it a row of a table, with an id, a time and an author.
5. `packages/storage-merged.js`, `writeRows`: puts the row in this device's own feed of that table. The core seals it, and the
   login program is asked to sign the step (`auth.identity.sign`).
6. `identity/src/lib.rs`, `serve_for`: the login program answers. It alone has the key.
7. `core/src/tails.rs` and `tree.rs` (what the page calls is in `core/src/js/`): the signed step becomes the message the node takes.
8. `packages/node.js` sends it, and the node passes it on to the network.

Reading goes the other way. `storage` follows each writer's feed and merges them (`feed/`), `items` turns rows into
posts, and `cards.js` draws them. Nobody writes into anyone else's feed. That is why there are no edit conflicts, and why
almost everything is a merge.

## Words you will meet

| Word | Meaning |
|---|---|
| DID | A person's permanent id |
| space | A group of people with shared content, roles and keys. A chat between two people is one too |
| tail | One writer's signed list of the newest rows, stored in one contract |
| flush | Moving a tail's rows into its tree once there are many |
| tree, block, root | A table's older rows, in small blocks named by their hash; the root names the whole |
| feed | One device's rows of a table, a tail and its tree |
| bag | A set anyone may add to, such as an inbox. A little computing work keeps junk out |
| epoch, generation | Which version of a space's keys something is sealed with |
| upkeep, round, wake-up | What the login program does about once a minute with no page open |
| seal | Encrypt |
| carry | The page passing on what the login program wrote |

The comments also use names from the project's history. You can read past them:

- `10-28` or `12-25` is a date in 2026, and `owner` is the project's owner, who decided the thing at hand.
- `G2c`, `K5`, `R7`, `phase 3b` are steps of plans in `docs/`, and `sdk#411` an issue of the SDK's old repository.
- `k90`, `k124` are browser tests in `tools/release-probes/`. `fx`, `fy`, `fz`, `fw` are the four private test nodes.
- `F56`, `F61` are measured facts about how a Freenet node behaves.
- A **negative control** is a switch that puts an old fault back, so a test can show that it would notice.

## Build and test

You need the Rust version in `rust-toolchain.toml` (rustup installs it by itself), Node.js, `wasm-bindgen`, `wasm-opt`
and `wasm-tools`. On Linux `tools/cloud/setup.sh` installs all of them in the versions used for releases.

```sh
cargo test -p craftworks-data            # one Rust crate; start with the ones that have rules only
cargo test -p craftworks-delegate --lib account_tests    # part of the login program's tests
node --test tools/tags.test.mjs          # one JavaScript test
node tools/size-check.mjs                # nothing has become too long (below)
./build.sh                               # everything a release needs, into packages/build/
```

Run the tests of what you changed, not all of them: the login program's simulation (`sim_tests`) alone takes a long time.
The SDK is a workspace of its own, so run its tests from `sdk/craftworks-sdk`.

To see your change in a browser, start a private network of four nodes on your machine, publish to it and open the
address it prints: [tools/cloud/README.md](../tools/cloud/README.md). Nothing there touches the real network.

## Before you change something

- **A contract's address comes from its built bytes.** Any change to a contract, even moving a function, gives it a new
  address, and what is stored at the old one stays there.
- **A changed login program makes everyone enter their PIN again.** It is built from `delegate/` and all it uses:
  `identity`, `account`, `data`, `feed`, `gov`, `groups`, `files`, `rules`, and `engine`, `tail` and `freenet-prolly` in
  the SDK. Such changes are saved up for a release that changes it anyway. Tests are not part of what is built.
- `core/` and `packages/` can change in any release.
- `contracts/signer.wasm` never changes.
- **Look for the existing way first.** Most jobs have exactly one place that does them, named in the comment at the top
  of its file, and `build.sh` refuses a second one for several (the `tools/*-check.mjs` files say which).

## How long things may be

One subject a file, one job a function. The goals are functions under 50 lines and files around 500.
`tools/size-check.mjs` refuses new functions over 100 lines and new files over 1,000. Many older ones are longer. They are
listed in `tools/size-list.json`, and that list only gets shorter: `node tools/size-check.mjs --shrink` after you split
one. When you split something, move the code first and change nothing else in that commit.
