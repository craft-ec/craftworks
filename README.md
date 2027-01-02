# Craftworks

Chat, mail, documents, spreadsheets, notes, videos, music, books, forums and blogs, on the [Freenet](https://freenet.org)
network itself: no server in between, and no company holding your data.

## Open it

1. Install and start [Freenet](https://freenet.org) on your computer.
2. Open this address in your browser:

   <http://127.0.0.1:7509/v1/contract/web/B8Y3M8Z3eDzXoxKDmJnU72ysWGzQ9xjpYWGkbkMaUiZr/>

You can look around without an account. You need one only to post, upload or keep something of your own.

Before you trust it with anything important, read [Privacy and reliability](docs/PRIVACY-AND-RELIABILITY.md): who can
read what, and what can be lost.

Something wrong? Open the apps menu at the bottom of the app and choose "Report a problem", or
[open an issue](https://github.com/craft-ec/craftworks/issues) here.

## Support Craftworks

Craftworks is free, and made by onlyabrak. If you want to help pay for the work on it, you can send a donation. It unlocks
nothing: everyone gets the same app.

| Network | Address |
|---|---|
| Bitcoin | `bc1qsptxhanlx87tyawy0u5f9hlmtd5j6nc7v7qmd4` |
| Ethereum | `0x16d9EABa25b2FA66dD8D851dc73DAfb06C8aB4fB` |
| Solana | `3UUSUUyCfjvF7DRrbRRwRddRWrAVhvT79wwmGhqiDuNK` |

Send only on the network named beside the address, and compare the address after you paste it. A payment cannot be taken
back, and anyone can see it on that network.

## How it is built

An app on Freenet that is a wrapper, a loader and packages:

- `wrapper/`: `index.html` and `boot.js`, the only fixed code in the app's site. It fetches the loader from the loader's
  own site and hands over.
- `packages/loader.js` (and `trace.js`, the trace): the loader's site. It reads the app's `manifest.json`, makes the
  header, body and footer, and loads each package the first time something asks for it, checked by its sha256.
- `packages/*.js`: the app's own components and services.
- `core/`, `groups/`, `doc/`, `feed/`: compiled packages (Rust to WebAssembly). `delegate/` and `copies/`: what runs on a
  person's own node.
- `river/`: River's code, for River rooms in Chat, in a package of its own.
- `contracts/`: the released contract code and the frozen signer this app publishes with, pinned by `SHA256SUMS`.
- `publish/`: the publish tool. Packages go up as immutable containers, the loader and app sites through a node's signer.

```
./build.sh      build and check the compiled packages
./publish.sh    build, then publish
```

New to the code? Start with [the code guide](docs/CODE-GUIDE.md).

Live: app site `B8Y3M8Z3eDzXoxKDmJnU72ysWGzQ9xjpYWGkbkMaUiZr`, loader site `CnTxCjneT3RfY4TBmdR3N4RsmGFBtebW32Mf75aEbomA`,
on any node at `/v1/contract/web/<site>/`.

## Built with

Craftworks stands on the work of other open source projects. Thank you to the people behind them.

| Project | What it does here | Licence |
|---|---|---|
| [Freenet](https://github.com/freenet/freenet-core) | The network everything is kept on and sent over | AGPL-3.0; its library, `freenet-stdlib`, LGPL-3.0 |
| [River](https://github.com/freenet/river) | River rooms in Chat | LGPL-3.0 |
| [Keyhive and BeeKEM](https://github.com/inkandswitch/keyhive) | How a space's members share its keys | Apache-2.0 |
| [Automerge](https://github.com/automerge/automerge) | Writing the same document together | MIT |
| [PDF.js](https://github.com/mozilla/pdf.js) | Reading PDF books | Apache-2.0 |
| [mp4box.js](https://github.com/gpac/mp4box.js) | Playing a video while it arrives | BSD-3-Clause |
| [Mediabunny](https://github.com/Vanilagy/mediabunny) | Preparing a video for upload | MPL-2.0 |
| [FFmpeg](https://github.com/FFmpeg/FFmpeg), in `@mediabunny/ac3` | Reading Dolby Digital sound in a video | LGPL-2.1 |

Every library, with its licence in full: [THIRD-PARTY-LICENSES.txt](THIRD-PARTY-LICENSES.txt).

## Licence

Craftworks' own code is under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your choice.

Two folders are not: `river/` is under [LGPL-3.0-only](river/LGPL-3.0.txt), because it contains River's code
([river/NOTICE.md](river/NOTICE.md)), and each folder in `vendor/` keeps the licence of the project it comes from.

The built app also contains Freenet's own library, `freenet-stdlib`, under LGPL-3.0. You may change that library and build
Craftworks with your version.
