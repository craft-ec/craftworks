# River's code in Craftworks

This package (`craftworks_river_bg.wasm`) contains `river-core` 0.7.0 from River, © the Freenet Project, used unchanged
under the GNU Lesser General Public License, version 3 only: https://github.com/freenet/river. `src/atlas.rs` is River's
reader of Atlas's list of public rooms and `src/activity.rs` of how active they are, from the same place and under the same licence, and `src/names.rs` its comparison of names. The licence texts are
`LGPL-3.0.txt` and `GPL-3.0.txt`, in this directory and in the app (Chat, River rooms, "About River's code").

To run a changed version: change `river-core` in `Cargo.toml` (a path or a git address), run `./build.sh` at the top of
this repository and publish the result. The rest of Craftworks calls it only through the functions in `src/lib.rs`.

River's room program (a contract) is not in this repository or the app. The page fetches it from the network, checks it
against the version River signed, and runs it as it is.
