Mediabunny 1.61.0 (npm `mediabunny`, https://github.com/Vanilagy/mediabunny) — its `dist/bundles/mediabunny.min.mjs`,
unmodified. Licence: Mozilla Public License 2.0 (LICENSE here). Used by the `video-studio` package (loaded as the
`mediabunny` bytes package) to read any common video file and write each rendition as a fragmented MP4 with WebCodecs.
Before another version: `node --test tools/video-copy.test.mjs`. A film copied, not encoded, must come out in the same
bytes as with this one, or films uploaded from then on are no longer shared with those uploaded before.
