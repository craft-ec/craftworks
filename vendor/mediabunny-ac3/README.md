@mediabunny/ac3 1.61.0 (npm, https://github.com/Vanilagy/mediabunny/tree/main/packages/ac3) — its
`dist/bundles/mediabunny-ac3.min.mjs`, unmodified. Licence: Mozilla Public License 2.0 (LICENSE here). Inside it, compiled
to WebAssembly, are FFmpeg's AC-3 and E-AC-3 coders (https://github.com/FFmpeg/FFmpeg), under the GNU Lesser General Public
License 2.1 or later (COPYING.LGPLv2.1); how they are built is in that package's README, and this file can be replaced by
your own build. Used by `video-studio` (the `mediabunny-ac3` bytes package), fetched only for a film whose sound is in one
of the two. Keep its version that of `vendor/mediabunny`.
